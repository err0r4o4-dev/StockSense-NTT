# StockSense developer guide

Transfer dispatch recovery: `docs/deployment/transfer-dispatch-2026-10-21.md` (frontend reliability/presentation evidence; real dispatch acceptance pending).

Purchase release recovery: `docs/deployment/purchase-release-recovery-2026-10-21.md` (frontend reliability/presentation evidence; real approval and idempotency acceptance pending).

Workflow cancellation recovery: `docs/deployment/workflow-cancel-recovery-2026-10-21.md` (frontend reliability/presentation evidence; real cancellation acceptance pending).

Workflow submission recovery: `docs/deployment/workflow-submit-recovery-2026-10-21.md` (frontend reliability/presentation evidence; real submission acceptance pending).

Receiving attempt recovery: `docs/deployment/receipt-recovery-2026-10-21.md` (frontend reliability/presentation evidence; real receiving acceptance pending).

Saved receipt history: `docs/deployment/receipt-history-2026-10-21.md` (frontend/presentation checks; real receipt acceptance pending).

Receipt contract regeneration: `docs/deployment/receipt-contract-2026-10-21.md` (source/generated checks only; real receipt acceptance pending).

Receipt branch authority remediation: `docs/deployment/receipt-authority-2026-10-21.md` (source/build evidence only; runtime security acceptance blocked).

Raw catalog maintenance input: `docs/deployment/maintenance-text-2026-10-21.md` (frontend/presentation only; real catalog reacceptance pending).

Exact approval policy inputs: `docs/deployment/policy-precision-2026-10-21.md` (frontend/presentation only; real policy reacceptance pending).

Exact descriptive unit conversion: `docs/deployment/unit-conversion-2026-10-21.md` (frontend/presentation only; real backend reacceptance pending).

Historical catalog input verification: `docs/deployment/planning-quantities-2026-10-21.md` (frontend/presentation only; real backend/worker reacceptance pending).

Exact versioned purchase revision quantities: `docs/deployment/revision-quantities-2026-10-21.md` (frontend/presentation only; real repricing/version reacceptance pending).

Exact purchasing/transfer/replenishment/receipt quantity input: `docs/deployment/workflow-quantities-2026-10-21.md` (frontend/presentation only; real backend reacceptance pending).

Adjustment recovery follow-up: `docs/deployment/adjustment-recovery-2026-10-21.md` (memory-only; real backend reacceptance pending).

Count mutation recovery: `docs/workflows/inventory-count-recovery.md`; verification: `docs/deployment/count-recovery-2026-10-21.md` (memory-only; real backend reacceptance pending).

Saved-count history: `docs/workflows/inventory-count-history.md`; verification: `docs/deployment/count-history-2026-10-21.md` (frontend/presentation only; real backend reacceptance pending).

Latest count-input checkpoint: `docs/deployment/count-exact-input-2026-10-21.md` (exact absolute quantities; frontend/presentation evidence only, backend reacceptance pending).

Count membership follow-up: `docs/deployment/count-permissions-2026-10-21.md` (validated idle membership snapshots and current-cache pre-request guards; server authorization unchanged).

StockSense is a React inventory-intelligence SPA, a Go modular-monolith API backed by PostgreSQL, and a separate Python forecasting worker. It is not a POS. The current application is a working local operational slice, not the full specification or a production-ready release. See `TODO.md` for phase acceptance and remaining scope.

## Start locally

Requirements: Node 24/npm, Go matching `services/api/go.mod`, Python 3.12 with uv, PostgreSQL 16, and a configured Cognito public app client using authorization code + PKCE. Docker Compose is the documented convenience path but was not executable in this environment.

1. Run `npm ci` from the repository root.
2. Follow [Environment setup](deployment/environment.md): `python scripts/environment.py prepare` creates only missing ignored local files, generates local secrets without printing them and prepares a separate test configuration. Supply actual Cognito values privately. Never commit `.env` files. Configure Cognito callback as `APP_ORIGIN/auth/callback` and allowed sign-out URI as `APP_ORIGIN/`.
3. Run `docker compose up --build`. The gateway is the only browser endpoint, normally `http://localhost:5173`; database and worker ports bind to loopback. Migrations run before the API. There is no automatic synthetic-data seed or auth bypass.
4. Sign in, create/select an organization, configure branches/locations, products/suppliers/terms, then initialize stock and sales through the operational forms/APIs. Forecasting needs sufficiently long contiguous history through yesterday; insufficient data is explicit, never invented.

For native development use separate terminals and the explicit `uv run --env-file .env.local` commands in the environment guide; API and worker need different `PORT` values. Root `.env` is consumed by Compose, not automatically by Go or Python. Vite reads `apps/web/.env.development.local`. See `docs/deployment/local.md` for role separation and Swagger packaging. The documented host restriction on Go executables must be resolved before native API/migration/test execution.

Production requires HTTPS, persistent encrypted BFF sessions, a separate migration owner and restricted non-owner `NOBYPASSRLS` runtime role, actual Cognito configuration, and resolved AWS egress/worker dependencies. Do not deploy the current stack as-is.

## Verification commands

| Scope | Commands |
| --- | --- |
| Web | `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` |
| API | Under `services/api`: `go test ./...`, `go vet ./...`, `go build ./...` |
| Database integration | Set `STOCKSENSE_TEST_DATABASE_URL` to a disposable migrated test database before API tests; tests must not target production. |
| Worker integration | Also set `STOCKSENSE_TEST_WORKER_URL` and `AI_WORKER_TOKEN` to a running local worker. |
| Python | Under `services/ai-worker`: `uv run --frozen pytest -q` |
| Contracts | `node scripts/generate-contracts.mjs --check` |
| Production bundle graph | `node --test scripts/test_web_bundle.mjs` (in-memory Vite build, no service startup) |
| sqlc | With sqlc 1.31.1: `sqlc -f services/api/sqlc.yaml diff` |
| Infrastructure | `npm test --workspace @stocksense/infra`, `npm run build --workspace @stocksense/infra`, `npm run synth --workspace @stocksense/infra` |

Real-browser E2E additionally needs the explicitly opt-in `TestBrowserFixture` in `services/api/tests/e2e/harness_test.go`, a separate migrated E2E database, live Python worker, Vite proxy and installed Playwright Chromium. It mocks only the external identity provider, not business APIs. Run `REAL_E2E=1`, `PLAYWRIGHT_SKIP_WEBSERVER=1`, `PLAYWRIGHT_BASE_URL=http://127.0.0.1:4175` with `npm run test:e2e --workspace @stocksense/web -- --workers=1 e2e/real-operational-workflow.spec.ts`. This is not live Cognito verification. Keep the fixture off in ordinary API test runs.

## References

- Full real retail import progress and reconciliation: [retail-full-import-2026-10-25.md](data/retail-full-import-2026-10-25.md).
- Architecture and boundaries: `docs/architecture/system.md`.
- Authentication and tenant authority: `docs/authentication/README.md`.
- Read-only account/current membership and local acceptance limits: `docs/workflows/account-settings.md`, `docs/deployment/account-settings-2026-10-20.md`.
- Database constraints, migration recovery and grants: `docs/database/README.md`.
- API, generated OpenAPI and Swagger UI: `docs/api/README.md`.
- Operational transitions and approvals: `docs/workflows/inventory-and-procurement.md`.
- Paginated read-only audit event browsing: `docs/workflows/audit-trail.md`, `docs/deployment/audit-trail-2026-10-20.md`.
- Explicit paginated saved movement provenance: `docs/workflows/inventory-ledger.md`, `docs/deployment/inventory-ledger-2026-10-20.md`.
- Explicit paginated persisted balance quantities: `docs/workflows/inventory-balances.md`, `docs/deployment/inventory-balances-2026-10-20.md`.
- Current-permission exact adjustments and logical-key reconciliation: `docs/workflows/inventory-adjustments.md`, `docs/deployment/inventory-adjustments-2026-10-21.md`.
- Product metadata: `docs/workflows/product-metadata.md`.
- Supplier prices and order constraints: `docs/workflows/supplier-catalog.md`.
- Reviewed CSV ingestion and acceptance boundaries: `docs/workflows/sales-import.md`.
- Current SKU/barcode import verification: `docs/deployment/import-references-2026-10-20.md`.
- Strict UTF-8 byte integrity and browser recovery: `docs/deployment/csv-encoding-2026-10-20.md`.
- Saved import history and read-authority boundaries: `docs/deployment/import-history-2026-10-20.md`.
- Forecast fixtures and worker validation evidence: `docs/deployment/forecast-fixtures-2026-10-20.md`.
- Worker calendar/auth request boundaries: `docs/deployment/worker-boundaries-2026-10-20.md`.
- Offline forecast report behavior and verification: `docs/deployment/offline-evaluation-2026-10-20.md`.
- Implemented and missing UI: `docs/ux/screen-registry.md`.
- Local verification evidence and unresolved release gates: `docs/deployment/verification-2026-10-20.md`.
- AWS preparation and deployment blockers: `docs/deployment/aws.md`.
- AWS pricing estimate and calculator inputs: `docs/deployment/aws-pricing-calculator.md`.
- Dual-track local/AWS status and real AI integration boundary: `docs/deployment/dual-track-real-ai-2026-10-23.md`.
