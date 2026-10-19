FROM node:24-alpine AS dependencies
WORKDIR /workspace
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
COPY infra/aws/package.json infra/aws/package.json
COPY packages/design-tokens/package.json packages/design-tokens/package.json
RUN npm ci

FROM dependencies AS development
COPY apps/web apps/web
COPY packages/design-tokens packages/design-tokens
WORKDIR /workspace/apps/web
ENV API_PROXY_TARGET=http://api:8080
EXPOSE 5173
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]
