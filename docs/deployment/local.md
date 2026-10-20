# Local runtime

## Bounded browser verification

Use `scripts/verify_local.py` for the opt-in local browser fixture. It first
refuses occupied fixture ports (8092, 8080, 9091, and 4175), compiles a fresh
harness, waits for the worker and API health endpoints, runs the bounded live
worker Go integration test, builds the web app, and supervises Vite directly
before running one Playwright worker. It always terminates the worker, fixture,
and Vite process trees. It writes
ignored logs and `evidence.json` to a unique `.local/verify/<run>/` directory.
Provide only an explicit local, migrated E2E fixture database URL; the runner
generates the worker token and redacts that token and URL from its own logs.

```powershell
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_local.py browser --database-url '<local-e2e-fixture-url>'
```

For any finite local check, use the generic mode. The command's stdout, stderr,
exit code, duration, and readiness result are captured in the same run layout.

```powershell
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_local.py command --timeout 60 -- python -m unittest scripts/test_verify_local.py
```

Copy `.env.example` to `.env`, replace every placeholder, then run `docker compose up --build`.
The file must contain a real Cognito issuer, client ID, domain, callback/logout URI, and session secret. StockSense has no local authentication bypass.

Compose waits for PostgreSQL 16 health, runs the API migration command once, and starts the API only after that command succeeds. It never seeds data. The `migrate` service expects the API image to expose the `cmd/migrate` binary as `./migrate`; the API Dockerfile owner must preserve that entrypoint contract. The local nginx gateway is the sole browser-facing endpoint at `APP_ORIGIN` (default `http://localhost:5173`), proxying `/api`, BFF auth endpoints, and health endpoints to the API while retaining same-origin session cookies.

`MIGRATION_DATABASE_URL` is the Compose input for the migration container and becomes that command's `DATABASE_URL`. `DATABASE_URL` is reserved for the running API. For localhost, both may use the same developer-owned PostgreSQL user. This exception is local-only: production must bootstrap with a separate migration/owner URL, then start the API with the provisioned restricted non-owner, `NOBYPASSRLS` runtime role. Production startup rejects superuser and `BYPASSRLS` roles. `infra/local/runtime-role.sql` and FORCE RLS are implemented and exercised against local PostgreSQL, including explicit append-only and future-table privilege restrictions. This is not evidence of provisioning or authorization in a deployed AWS database.

The API receives `PORT=8080`, `DATABASE_URL`, `AI_WORKER_URL=http://ai-worker:8090`, `AI_WORKER_TOKEN`, `APP_ORIGIN`, `COGNITO_ISSUER`, `COGNITO_CLIENT_ID`, `COGNITO_DOMAIN`, and `SESSION_SECRET`. Authentication callback and logout behavior are defined by the auth module's configuration contract. The worker receives `PORT=8090` and `AI_WORKER_TOKEN`. The web image must expose Vite on port 5173.

The API, worker, and web Dockerfiles are owned by their respective workstreams. Compose relies on their documented executable and port contracts. The gateway, PostgreSQL, and worker are published only on `127.0.0.1`; use the gateway at `APP_ORIGIN` for browser access.

## API image packaging contract

The API and migration Compose services build from the repository root using `services/api/Dockerfile`. Its dedicated npm `ci` asset stage packages generated `docs/swagger.json` and `docs/swagger.yaml`, `packages/contracts/swagger-ui.html` and `swagger-init.js`, plus only `swagger-ui.css`, `swagger-ui-bundle.js`, `swagger-ui-standalone-preset.js`, and `oauth2-redirect.html` from `swagger-ui-dist`. The final non-root image has no CDN dependency and does not copy all of `node_modules`.

The API receives `STOCKSENSE_DOCS_DIR=/app/docs`, `STOCKSENSE_CONTRACTS_DIR=/app/contracts`, and `SWAGGER_UI_DIR=/app/swagger-ui` from Compose. Those match the packaged asset directories and override the source-tree defaults (`../../docs`, `../../packages/contracts`, and `../../node_modules/swagger-ui-dist`).

For AWS, the Dockerfile's `lambda-artifact` target produces `bootstrap.zip` containing the Linux arm64 `bootstrap` executable built from `go build ./cmd/lambda`. Run `powershell -File scripts/package-lambda.ps1` to write it to `dist/lambda`; this is local packaging only, and the CDK stack consumes an externally uploaded artifact without building or uploading it.
