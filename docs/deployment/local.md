# Local runtime

For source-backed variable tables, private file preparation, native dotenv loading,
isolated test PostgreSQL and missing Cognito/AWS values, start with [Environment setup](environment.md).

## Bounded browser verification

Use `scripts/verify_local.py` for the opt-in local browser fixture. It first
refuses occupied fixture ports (8092, 8080, 9091, and 4175), compiles a fresh
harness, waits for the worker and API health endpoints, runs the bounded live
worker Go integration test, builds the web app, and supervises Vite directly
before running one Playwright worker. It always terminates the worker, fixture,
and Vite process trees. It writes
ignored logs and `evidence.json` to a unique `.local/verify/<run>/` directory.
Provide explicit owner and restricted runtime URLs for the same local, migrated
fixture database. Provision `stocksense_runtime` with `infra/local/runtime-role.sql`
after migrations. Both URLs require explicit usernames/passwords; roles and passwords
must differ. Host spelling, effective port and database name must match. Startup
still verifies actual PostgreSQL privileges; distinct usernames alone do not prove
that a role is restricted. The runner never provisions or modifies a shared database.

Prefer private process environment inputs `STOCKSENSE_TEST_DATABASE_URL` (owner)
and `STOCKSENSE_E2E_RUNTIME_DATABASE_URL` (restricted), loaded by your existing
approved secret mechanism. Do not put real secrets in shell history or evidence.
The compatible `--database-url` owner option remains, with no runtime fallback.
The owner URL reaches only the live-worker Go fixture; the BFF harness receives only
the restricted URL. Worker/Vite/Playwright/build subprocesses receive no database URLs;
Vite/Playwright/build also receive no worker token. Inherited database URLs and libpq
`PG*` overrides are removed. Logs redact both URLs, encoded/decoded passwords and
the generated worker token. These offline runner guarantees do not establish actual
API role/RLS or Go execution acceptance.

The test-only identity provider accepts only the default `browser-e2e-user`,
`browser-e2e-viewer` and `browser-e2e-operator` identities. Browser tests create
their real memberships through the administrator API and complete separate
PKCE/signed-token/BFF sessions for each actor. The subject is bound to the
single-use authorization code; arbitrary identity hints are rejected. This code
is compiled only into the opt-in Go test harness, never the production API.
Business API responses, stock and forecast results are not intercepted.

```powershell
# Only after approved Go execution is available and both private variables are loaded:
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_local.py browser
```

For any finite local check, use the generic mode. The command's stdout, stderr,
exit code, duration, and readiness result are captured in the same run layout.

```powershell
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_local.py command --timeout 60 -- python -m unittest scripts/test_verify_local.py
```

## Presentation-only browser verification

When Go fixture execution is blocked, independently verify UI parsing, interaction and responsive presentation without claiming backend acceptance:

```powershell
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_local.py web-ui --spec sales-import.spec.ts --timeout 45 --build-timeout 45 --ready-timeout 15
```

This mode builds the web app, directly supervises loopback Vite on port 4175, waits for readiness, and invokes only reviewed allowlisted presentation specs (`login.spec.ts`, `sales-import.spec.ts`, `dashboard-bundle.spec.ts`, `account-settings.spec.ts`) through Playwright. Repeat `--spec` to combine them. It strips fixture/database variables, forces `REAL_E2E=0`, overrides the API proxy to the unreachable loopback port 0 (including inherited/environment-file targets), disables Playwright's nested web-server management and always closes its owned process trees. It refuses occupied ports and records a failure if teardown fails. Results and screenshots are retained under a unique `.local/verify/` directory with scope `presentation_only_no_backend_acceptance`. Each spec must intercept the API responses it needs; real-only files are rejected and the mixed CSV spec's real test stays skipped. It does not execute Go, start PostgreSQL/the Python worker, or bypass Windows Application Control. Use the separate full `browser` mode only when the real fixture and database execution are approved and available.

The reviewed read-only `audit-trail.spec.ts` is also allowlisted. It verifies desktop/mobile server paging and denied-data concealment with intercepted events, not real audit authorization/persistence. See `docs/deployment/audit-trail-2026-10-20.md`.

The reviewed `catalog-create.spec.ts`, `catalog-edit.spec.ts` and `catalog-directory.spec.ts` are also allowlisted. To reproduce all eight desktop/mobile Catalog presentation/recovery cases without starting Go or a database:

```powershell
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_local.py web-ui --spec catalog-directory.spec.ts --spec catalog-create.spec.ts --spec catalog-edit.spec.ts --timeout 60 --build-timeout 60 --ready-timeout 15
```

This includes malformed-list recovery; it does not accept database grants, signed provider identities, same-key persistence or transactional audit/outbox behavior.

The reviewed read-only `inventory-ledger.spec.ts` is also allowlisted for exact signed quantities, saved provenance, server paging and denied-state concealment. Its intercepted events do not establish stock persistence or real branch/RLS acceptance. See `docs/deployment/inventory-ledger-2026-10-20.md`.

That same presentation spec now covers explicit balance columns, server-available quantities, balance paging and forbidden-data concealment. The new source-wiring checks (`node --test scripts/test_inventory_read_contract.mjs`) are not PostgreSQL acceptance; `TestInventoryBalancePagesPreserveBranchScopeAndUniqueOrdering` still requires the approved real database/Go execution environment. See `docs/deployment/inventory-balances-2026-10-20.md`.

The spec also intercepts an operator adjustment503 followed by a same-key/body retry and validates frontend reconciliation; it still cannot establish actual stock mutation, database idempotency or signed-session branch authorization. See `docs/deployment/inventory-adjustments-2026-10-21.md`.

## Project-local Windows race verification

The approved portable compiler is WinLibs GCC 14.3.0 / MinGW-w64 12.0.0,
x64 UCRT/POSIX/SEH, at `.local/tools/winlibs-gcc-14.3.0/mingw64/`.
The original archive, published checksum and official release metadata remain
alongside it. Archive SHA-256:
`d6e83bf3cfff02ddcb4ccb485a8a162e3852bf09976d0cb9d521f3d0d6855ea3`.
It was verified against both the release checksum sidecar and GitHub's asset
digest before extraction. See `verification-2026-10-20.md` for source and results.
Do not substitute an unverified download or add this compiler to global PATH.

With the existing isolated test database running on loopback, run this from the
repository root. `pwsh` starts a separate process, so compiler settings do not
persist in the caller's environment. The runner owns and cleans up test children;
it does not start or stop PostgreSQL in generic command mode.

```powershell
pwsh -NoProfile -Command {
  $env:CC = (Resolve-Path '.local/tools/winlibs-gcc-14.3.0/mingw64/bin/gcc.exe').Path
  $env:CGO_ENABLED = '1'
  $env:PATH = "$(Split-Path $env:CC);$env:PATH"
  $env:GOCACHE = Join-Path (Get-Location) '.local/go-build'
  $env:STOCKSENSE_TEST_DATABASE_URL = 'postgres://stocksense@127.0.0.1:55432/stocksense_recovery_20261020?sslmode=disable&connect_timeout=5'
  & services/ai-worker/.venv/Scripts/python.exe scripts/verify_local.py command --name go-race-postgresql --timeout 600 -- go -C services/api test -race ./... -count=1 -timeout=240s -v
  exit $LASTEXITCODE
}
```

This ordinary suite intentionally skips the long-lived browser fixture and the
separately configured live-worker integration. For a managed browser/worker run,
set `GOFLAGS=-race` inside the same disposable process and use the browser mode
with explicit bounds. Neither repeated non-race concurrency tests nor fixture
termination substitutes for a passing finite race-enabled test command.

Prepare `.env` with `scripts/environment.py prepare`, supply real Cognito values, then run `docker compose up --build` only against the intended local development database.
The file must contain a real Cognito issuer, client ID, domain and session secret. Callback/sign-out URIs are derived from `APP_ORIGIN` and registered at the provider, not separate environment variables. StockSense has no local authentication bypass.

Compose waits for PostgreSQL 16 health, runs the API migration command once, and starts the API only after that command succeeds. It never seeds data. The `migrate` service expects the API image to expose the `cmd/migrate` binary as `./migrate`; the API Dockerfile owner must preserve that entrypoint contract. The local nginx gateway is the sole browser-facing endpoint at `APP_ORIGIN` (default `http://localhost:5173`), proxying `/api`, BFF auth endpoints, and health endpoints to the API while retaining same-origin session cookies.

`MIGRATION_DATABASE_URL` is the required Compose migration input and becomes that command's `DATABASE_URL`. The API requires a separate explicit restricted `DATABASE_URL` in every environment; there is no localhost owner exception or owner fallback. Startup rejects privileged/owner roles, schema CREATE and privileged role membership, including privileged session logins concealed by SET ROLE. Apply migrations, provision `stocksense_runtime` using `infra/local/runtime-role.sql`, then start the API. See [Environment setup](environment.md) for credential handling and the migration-15 forward-only receipt-grants repair. Isolated SQL checks do not establish shared-runtime rollout, Go orchestration, branch RBAC or deployed AWS acceptance.

The API receives `PORT=8080`, `DATABASE_URL`, `AI_WORKER_URL=http://ai-worker:8090`, `AI_WORKER_TOKEN`, `APP_ORIGIN`, `COGNITO_ISSUER`, `COGNITO_CLIENT_ID`, `COGNITO_DOMAIN`, and `SESSION_SECRET`. Authentication callback and logout behavior are defined by the auth module's configuration contract. The worker receives `PORT=8090` and `AI_WORKER_TOKEN`. The web image must expose Vite on port 5173.

The API, worker, and web Dockerfiles are owned by their respective workstreams. Compose relies on their documented executable and port contracts. The gateway, PostgreSQL, and worker are published only on `127.0.0.1`; use the gateway at `APP_ORIGIN` for browser access.

## API image packaging contract

The API and migration Compose services build from the repository root using `services/api/Dockerfile`. Its dedicated npm `ci` asset stage packages generated `docs/swagger.json` and `docs/swagger.yaml`, `packages/contracts/swagger-ui.html` and `swagger-init.js`, plus only `swagger-ui.css`, `swagger-ui-bundle.js`, `swagger-ui-standalone-preset.js`, and `oauth2-redirect.html` from `swagger-ui-dist`. The final non-root image has no CDN dependency and does not copy all of `node_modules`.

The API receives `STOCKSENSE_DOCS_DIR=/app/docs`, `STOCKSENSE_CONTRACTS_DIR=/app/contracts`, and `SWAGGER_UI_DIR=/app/swagger-ui` from Compose. Those match the packaged asset directories and override the source-tree defaults (`../../docs`, `../../packages/contracts`, and `../../node_modules/swagger-ui-dist`).

For AWS, the Dockerfile's `lambda-artifact` target produces `bootstrap.zip` containing the Linux arm64 `bootstrap` executable built from `go build ./cmd/lambda`. Run `powershell -File scripts/package-lambda.ps1` to write it to `dist/lambda`; this is local packaging only, and the CDK stack consumes an externally uploaded artifact without building or uploading it.
