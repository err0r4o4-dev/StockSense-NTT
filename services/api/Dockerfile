# Build from the repository root: docker build -f services/api/Dockerfile .
FROM node:24-alpine AS swagger-assets
WORKDIR /workspace
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
COPY infra/aws/package.json infra/aws/package.json
RUN npm ci --ignore-scripts --include=dev
COPY docs/swagger.json docs/swagger.yaml /assets/docs/
# Keep custom Swagger bootstrapping files together.
COPY packages/contracts/ /assets/contracts/
RUN mkdir -p /assets/swagger-ui && \
    cp node_modules/swagger-ui-dist/swagger-ui.css /assets/swagger-ui/ && \
    cp node_modules/swagger-ui-dist/swagger-ui-bundle.js /assets/swagger-ui/ && \
    cp node_modules/swagger-ui-dist/swagger-ui-standalone-preset.js /assets/swagger-ui/ && \
    cp node_modules/swagger-ui-dist/oauth2-redirect.html /assets/swagger-ui/

FROM golang:1.27-alpine AS go-build
WORKDIR /src/services/api
COPY services/api/go.mod services/api/go.sum ./
RUN go mod download
COPY services/api/ ./
RUN CGO_ENABLED=0 go build -trimpath -o /out/api ./cmd/api && \
    CGO_ENABLED=0 go build -trimpath -o /out/migrate ./cmd/migrate && \
    CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -o /out/bootstrap ./cmd/lambda

FROM alpine:3.22 AS lambda-artifact
RUN apk add --no-cache zip
COPY --from=go-build /out/bootstrap /bootstrap
RUN zip -j /out/bootstrap.zip /bootstrap

FROM alpine:3.22 AS runtime
RUN apk add --no-cache ca-certificates && addgroup -S stocksense && adduser -S stocksense -G stocksense
WORKDIR /app
COPY --from=go-build /out/api /out/migrate ./
COPY --from=go-build /src/services/api/migrations ./migrations
COPY --from=swagger-assets /assets/docs ./docs
COPY --from=swagger-assets /assets/contracts ./contracts
COPY --from=swagger-assets /assets/swagger-ui ./swagger-ui
ENV STOCKSENSE_DOCS_DIR=/app/docs \
    STOCKSENSE_CONTRACTS_DIR=/app/contracts \
    SWAGGER_UI_DIR=/app/swagger-ui
USER stocksense
EXPOSE 8080
CMD ["./api"]
