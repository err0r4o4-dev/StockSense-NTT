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

# AWS RDS roots are separate from the system web PKI. Pin the public bundle
# retrieved from the official truststore; refresh this hash deliberately on rotation.
FROM alpine:3.22 AS rds-trust
RUN apk add --no-cache ca-certificates wget && \
    wget -q https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem -O /rds-ca-bundle.pem && \
    echo '90a6f1a7978a1b1b096dca6c57511ca48d3b8cf052f8e704baf358f34ea2f21b  /rds-ca-bundle.pem' | sha256sum -c -

FROM alpine:3.22 AS lambda-zip
RUN apk add --no-cache zip
COPY --from=go-build /out/bootstrap /bootstrap
COPY --from=rds-trust /rds-ca-bundle.pem /rds-ca-bundle.pem
RUN mkdir -p /out && zip -j /out/bootstrap.zip /bootstrap /rds-ca-bundle.pem

FROM scratch AS lambda-artifact
COPY --from=lambda-zip /out/bootstrap.zip /bootstrap.zip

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

# Build this target for the separate, operator-run staging bootstrap task.
FROM runtime AS staging-migration
USER root
RUN apk add --no-cache postgresql16-client
COPY --from=rds-trust /rds-ca-bundle.pem /app/rds-ca-bundle.pem
COPY infra/local/runtime-role.sql /app/runtime-role.sql
USER stocksense
ENTRYPOINT ["/bin/sh", "-ec"]
CMD ["./migrate && psql -X --quiet --set ON_ERROR_STOP=1 --file /app/runtime-role.sql \"$DATABASE_URL\""]

# Preserve the existing API image as the default build target.
FROM runtime AS final
