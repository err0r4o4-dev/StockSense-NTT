# StockSense architecture and execution plan

StockSense / Code End: inventory intelligence, not POS. Locked stack: React SPA, Go modular monolith, PostgreSQL, separate Python AI worker; AWS CDK preparation only. Engineering decisions follow the explicit autonomous directive; no ordinary development approval pause.

Browser calls same-origin Go API. Go owns transactional PostgreSQL access. Python consumes bounded data and returns forecasts, never mutates operational stock. Composite tenant FKs, transaction context, row locks, immutable ledger and outbox protect integrity. Go BFF brokers Cognito code/PKCE; refresh tokens remain server-side; browser session cookie is HttpOnly. PostgreSQL owns role/branch authority.

## Shared HTTP contract
Prefix `/api/v1`. Lists `{ "items": [...] }`; resources plain objects. Errors `{ "error": { "code": "...", "message": "..." } }`. Tenant `X-Organization-ID`; mutations `Idempotency-Key`. Verified Bearer access token or BFF session. Public `/healthz`, DB `/readyz`, `/auth/login`, `/auth/callback`, `/auth/logout`. `/api/v1/me` returns subject/memberships.

Endpoints: organizations, branches, locations, products, suppliers, supplier-products, inventory, inventory/adjustments, inventory/movements, sales/import, forecasts, risks, recommendations, simulations, purchase-orders, purchase-orders/{id}/submit|approve|reject|release|receive, transfers, transfers/{id}/submit|approve|reject|cancel|dispatch|receive, dashboard, audit, approval-policies, memberships. Transfer policy snapshots and final-approval reservations are described in `docs/workflows/transfers.md`; the OpenAPI contract is authoritative for complete routes and schemas.

Integer `quantity_milli` (1000 = unit), integer `unit_cost_minor`, UUID IDs, YYYY-MM-DD dates, UTC RFC3339 timestamps. Branch `{name,code}`, location `{branch_id,name,kind}` (shelf/backroom/warehouse), product `{sku,name,unit,safety_stock_milli}`, supplier `{name,lead_time_days}`, supplier-product `{supplier_id,product_id,unit_cost_minor,moq_milli,pack_milli}`. Adjustment `{location_id,product_id,quantity_milli,reason}` is signed delta, not additive snapshot.

## Early vertical slice
Identity -> organization -> branch/location -> product/supplier -> stock -> sales import -> forecast -> risk -> simulation -> purchasing/transfer -> approval -> receipt -> ledger/dashboard. Empty/insufficient data stays explicit, no fabricated metrics.

## Parallel ownership
Main: schema, Go business modules, integration and verification. Auth specialist: services/api/internal/platform/auth. Forecast specialist: services/ai-worker, data/synthetic. Frontend specialist: apps/web, packages/design-tokens. Infrastructure specialist: infra, Compose, CI, Makefile, deployment docs. No further delegation or overlapping writes.

TODO.md defines acceptance. Test first, then focused checks, typechecks/builds, PostgreSQL integration, browser E2E and cross-service verification. Unimplemented scope remains visible. File existence is not completion. Do not seed production or deploy AWS.

The SPA entrypoint delegates route composition to `apps/web/src/routes.tsx`. Operational feature modules load on navigation; SessionGate and Shell remain mounted outside lazy-route loading/error boundaries. Dashboard charts are separately optional and load only for nonempty server history. Feature code remains responsible for organization-keyed queries, current roles and mutation safeguards. Production graph regression checks run through `node --test scripts/test_web_bundle.mjs`; browser presentation evidence does not replace signed-session/PostgreSQL acceptance.
