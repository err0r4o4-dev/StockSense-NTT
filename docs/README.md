# StockSense developer guide

StockSense is a React inventory-intelligence SPA, a Go modular-monolith API backed by PostgreSQL, and a separate Python forecasting worker. It is not a POS. The current application is a working local operational slice, not the full specification or a production-ready release. See `TODO.md` for phase acceptance and remaining scope.

## Start locally

Requirements: Node 24/npm, Go matching `services/api/go.mod`, Python 3.12 with uv, PostgreSQL 16, and a configured Cognito public app client using authorization code + PKCE. Docker Compose is the documented convenience path but was not executable in this environment.

1. Run `npm ci` from the repository root.
2. Copy `.env.example` to `.env` and replace placeholders with local credentials. Never commit `.env`. Configure Cognito callback as `APP_ORIGIN/auth/callback`; its logout redirect must use the same approved origin. Set a random `SESSION_SECRET` of at least 32 characters and a private `AI_WORKER_TOKEN`.
3. Run `docker compose up --build`. The gateway is the only browser endpoint, normally `http://localhost:5173`; database and worker ports bind to loopback. Migrations run before the API. There is no automatic synthetic-data seed or auth bypass.
4. Sign in, create/select an organization, configure branches/locations, products/suppliers/terms, then initialize stock and sales through the operational forms/APIs. Forecasting needs sufficiently long contiguous history through yesterday; insufficient data is explicit, never invented.

For native development use separate terminals: `uv sync --frozen` then `uv run python -m ai_worker.server` under `services/ai-worker`; `go run ./cmd/migrate` then `go run ./cmd/api` under `services/api`; `npm run dev --workspace @stocksense/web` from root. Supply the same environment contract as `.env.example` and set `API_PROXY_TARGET` to the API origin. `.env` is consumed by Compose, not automatically by Go or Python. See `docs/deployment/local.md` for role separation and Swagger packaging.

Production requires HTTPS, persistent encrypted BFF sessions, a separate migration owner and restricted non-owner `NOBYPASSRLS` runtime role, actual Cognito configuration, and resolved AWS egress/worker dependencies. Do not deploy the current stack as-is.

## Verification commands

| Scope | Commands |
| --- | --- |
| Web | `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` |
| API | Under `services/api`: `go test ./...`, `go vet ./...`, `go build ./...` |
| Database integration | Set `STOCKSENSE_TEST_DATABASE_URL` to a disposable migrated test database before API tests; tests must not target production. |
| Worker integration | Also set `STOCKSENSE_TEST_WORKER_URL` and `AI_WORKER_TOKEN` to a running local worker. |
| Python | Under each of `services/ai-worker` and `data/synthetic`: `uv run --frozen pytest -q` |
| Contracts | `node scripts/generate-contracts.mjs --check` |
| sqlc | With sqlc 1.31.1: `sqlc -f services/api/sqlc.yaml diff` |
| Infrastructure | `npm test --workspace @stocksense/infra`, `npm run build --workspace @stocksense/infra`, `npm run synth --workspace @stocksense/infra` |

Real-browser E2E additionally needs the explicitly opt-in `TestBrowserFixture` in `services/api/tests/e2e/harness_test.go`, a separate migrated E2E database, live Python worker, Vite proxy and installed Playwright Chromium. It mocks only the external identity provider, not business APIs. Run `REAL_E2E=1`, `PLAYWRIGHT_SKIP_WEBSERVER=1`, `PLAYWRIGHT_BASE_URL=http://127.0.0.1:4175` with `npm run test:e2e --workspace @stocksense/web -- --workers=1 e2e/real-operational-workflow.spec.ts`. This is not live Cognito verification. Keep the fixture off in ordinary API test runs.

## References

- Architecture and boundaries: `docs/architecture/system.md`.
- Authentication and tenant authority: `docs/authentication/README.md`.
- Database constraints, migration recovery and grants: `docs/database/README.md`.
- API, generated OpenAPI and Swagger UI: `docs/api/README.md`.
- Operational transitions and approvals: `docs/workflows/inventory-and-procurement.md`.
- Product metadata: `docs/workflows/product-metadata.md`.
- Supplier prices and order constraints: `docs/workflows/supplier-catalog.md`.
- Implemented and missing UI: `docs/ux/screen-registry.md`.
- Local verification evidence and unresolved release gates: `docs/deployment/verification-2026-10-20.md`.
- AWS preparation and deployment blockers: `docs/deployment/aws.md`.
