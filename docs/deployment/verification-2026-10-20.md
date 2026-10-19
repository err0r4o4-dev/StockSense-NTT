# Local verification checkpoint — 2026-10-20

This checkpoint records a local development slice, not full delivery or production readiness. No AWS resources were created, no real Cognito login was attempted, and no synthetic fixture data was loaded into production.

## Observed evidence

- `npm test --workspace @stocksense/web`: 16 tests in 8 files pass. Tenant-context remount regression failed before implementation; successful logout clears tenant selection and cached operational data; rejected logout retains them. Storage-denied fallback is tested. Session-expiry/auth-gate invalidation clears the persisted tenant and cached data before another subject can enter protected pages.
- `npm run typecheck --workspace @stocksense/web`, `npm run lint --workspace @stocksense/web`, `npm run build --workspace @stocksense/web`: pass after removing an unsupported testing-library option. Build warns about an approximately 805 kB minified chunk (234 kB gzip); this warning remains visible.
- `REAL_E2E=1 PLAYWRIGHT_SKIP_WEBSERVER=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:4175 npm run test:e2e --workspace @stocksense/web -- --workers=1 e2e/real-operational-workflow.spec.ts`: 1 passed, clean exit in 4.1 seconds. Real BFF session/PKCE/JWKS code, Go API, PostgreSQL and Python worker were used. Only external Cognito was replaced by an isolated test provider. Browser exercises purchasing approval/release/receipt, replenishment, transfer, sales import, forecast, risk and simulation, and verifies final balances/reservations against movement-ledger sums. Reload preserves selected tenant; mobile navigation closes; logout is an actual POST returning 204 and reveals sign-in.
- Real PostgreSQL focused `go test` cases for ordered approvals, authority/expiry revalidation, recorded revision reasons, versioned server repricing, product metadata and restricted runtime operations pass. Runtime-role regression executes the grant section of the actual script, proves previously granted UPDATE/DELETE is revoked for ledger/approval/audit/outbox, proves future tables have no implicit privileges, and runs purchase approval/release.
- `go test ./internal/platform/database ./internal/application -run 'Test(MigrationsDownUpWithinRollback|ApprovalRollbackRefusesLossOfWorkflowEvidence|RuntimeRoleCompletesOperationalWorkflow)' -count=1 -v` with the explicit development database passes. Seven refusal variants failed before the downgrade guard; empty-schema up/down/up still passes. Tests use rollback/disposable schemas, not a destructive downgrade of the development database.
- `go test ./internal/platform/auth -count=1`: pass, including deletion-failure 503, no cleared cookie, retained server session, then successful retry revocation. Trusted-origin CSRF enforcement is unchanged.
- `go test ./internal/... -count=1` with explicit development PostgreSQL and live worker, `go vet ./...` and `go build ./...` under `services/api`: pass on the final rerun. The E2E package's default temporary test executable was blocked by Windows Application Control, including outside the sandbox. Compiling the test fixture into project-local `.local/e2e-harness.exe` and running it works; no OS policy was changed. An intermediate worker-integrated rerun encountered an expired local worker (503); restarting the isolated loopback worker resolved it before the final passing run.
- `uv run --frozen pytest -q` with workspace-local cache/temp paths: worker 24 passed, synthetic 3 passed. One worker run failed with Windows loopback connection abort; the outside-sandbox rerun passed, with a remaining non-fatal pytest cache permission warning.
- `npm test --workspace @stocksense/infra`: 13 tests pass, including 5 static Docker input/workspace-manifest checks. The two web packaging defects failed first, then passed after fixing repository-root Compose context and the missing workspace manifest. `npm run build --workspace @stocksense/infra` passes.
- `npm run synth --workspace @stocksense/infra`: pass outside the sandbox after a sandbox user-info lookup failure (`uv_os_get_passwd`). Synthesis only; feature-flag notice remains. The stack was not deployed.
- `node scripts/generate-contracts.mjs --check`: pass; `sqlc -f services/api/sqlc.yaml diff` passes with installed sqlc 1.31.1 after regeneration. The old project-local 1.29 executable cannot load on this host (0xC0000135); the previous newer-tool drift was only generator version headers.

## Review and validation boundaries

### Approval management checkpoint

- `npm test --workspace @stocksense/web`: 25 tests in 9 files pass after adding nine component/API-boundary approval regressions. Tests cover server-filtered pages and tenant headers, version/step-bound reasons, conflict retention, order-filtered history, ordered policy payloads, viewer restrictions, full-line draft replacement without costs, recall, tenant reset and no automatic supplier release. Initial run failed on missing components; the next run exposed error text changing the control's accessible name. Shared `Field` now wires explicit labels, `aria-describedby` and `aria-invalid`; all existing component tests still pass.
- `npm run typecheck --workspace @stocksense/web`, `npm run lint --workspace @stocksense/web`, and `npm run build --workspace @stocksense/web`: pass. Approval-inclusive production bundle is approximately 829.80 kB minified / 240.60 kB gzip; chunk-size warning remains unsuppressed.
- `go test ./internal/... -count=1`, `go vet ./...`, `go build ./...` pass with explicit migrated PostgreSQL and live worker. New database regressions check status-before-pagination, honest next offsets, filtered decision history, invalid filter rejection, tenant/branch isolation and stale/missing decision guards. Independent review found that optional guards still allowed older clients to approve an unseen later step; both guards are now mandatory and the omitted-field regression failed before remediation.
- `REAL_E2E=1 PLAYWRIGHT_SKIP_WEBSERVER=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:4175 npm run test:e2e --workspace @stocksense/web -- --workers=1 e2e/approval-management.spec.ts e2e/real-operational-workflow.spec.ts`: 2 passed in 6.5 seconds against the rebuilt strict-guard API fixture. The added workflow creates a real branch-specific two-step policy, revises and server-reprices a saved draft, requests changes with recorded reason, approves both ordered steps under an explicitly repeated-approver policy, recalls and rejects. No inventory is created by those approval/revision operations. The existing receipt/transfer/forecast workflow now approves through the dedicated inbox and still reconciles balances and ledger.
- Desktop/mobile approval review and desktop policy screenshots were inspected. Mobile workflow at 390px completed without document-level horizontal overflow. The browser fixtures replace only the external identity provider and remain explicitly opt-in. No live Cognito, deployment, or production data was used.

An independent scoped security review found three concrete issues: ignored logout-revocation errors, excessive append-only table privileges, and destructive multistep-approval downgrade behavior. Those findings now have targeted regressions and fixes. A second independent post-remediation review found tenant context persisted after session expiry; a real-browser expiry/re-login regression failed first, then passed after moving cleanup into the auth gate. The browser explicitly verifies a new login starts without tenant selection, and a component regression switches authenticated subjects without retaining tenant/cache data. Red/green and adversarial variant tests were executed locally. The formal pinned baseline-versus-patch `post_patch_validation.py` runner was not executed: this greenfield tree is primarily untracked and has no meaningful committed vulnerable implementation baseline. Do not represent this as a completed formal validation report or a production security audit.

### Catalog metadata checkpoint

- `npm test --workspace @stocksense/web`: 46 tests in 11 files passed at 01:50 local time, including 15 metadata regressions and six new policy-lifecycle component tests. The policy-lifecycle backend/browser integration was still in progress at this checkpoint; passing component tests alone do not verify those endpoints. `npm run typecheck --workspace @stocksense/web`, `npm run lint --workspace @stocksense/web`, and `npm run build --workspace @stocksense/web` passed. The main bundle is 843.08 kB minified / 243.50 kB gzip; the chunk warning remains unsuppressed.
- Metadata review found missing category pending controls and a separate product-query key that did not respond to shared product-prefix invalidation. Added regressions failed before fixes, then all 15 metadata tests passed. The 21st barcode test now verifies the actual next page and previous-page restoration, not only the request offset. Shared catalog invalidation now refreshes metadata choices. Existing product creation already invalidates all queries; no claim is made that it was previously broken.
- `REAL_E2E=1 PLAYWRIGHT_SKIP_WEBSERVER=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:4175 npm run test:e2e --workspace @stocksense/web -- --workers=1 e2e/approval-management.spec.ts e2e/product-metadata.spec.ts e2e/real-operational-workflow.spec.ts`: 3 passed in 8.0 seconds. Metadata coverage includes creating a product through the UI without reload, category creation/rename/clearing, persisted leading-zero barcode, descriptive unit, duplicate conflict, tenant/product reset, unchanged base unit and empty stock/movement ledgers. Desktop and 390px mobile screenshots were inspected; no document-level mobile overflow. The status message no longer occupies a detail-grid column.
- Intermediate browser failures were test setup/selector errors: category text included its rename button; the new product test initially omitted the required unit. A 15-minute test fixture also expired mid-run. Corrected the test inputs/selector and restarted the explicit fixture before the clean three-spec run; no business route or authentication guard was bypassed.
- `go test ./internal/... -count=1` passed against migrated PostgreSQL and the live local worker before policy-lifecycle changes. Worker `.venv/Scripts/python.exe -m pytest -q`: 24 passed with a pytest-cache permission warning. The synthetic suite initially had three setup errors because sandbox access to pytest's temporary directory was denied; the approved rerun passed all three tests.
- `npm test --workspace @stocksense/infra`: 13 tests in 2 files passed; infrastructure build passed. Sandbox CDK synth failed at Node `uv_os_get_passwd` with ENOMEM; the approved local-only rerun of `npm run synth --workspace @stocksense/infra` passed. This is template synthesis, not deployment.

### Approval policy lifecycle and reference select checkpoint

- Database migration 10 ( 00010_approval_policy_lifecycle) applied to stocksense_migrations and stocksense_e2e. Up/down/up round-trip verified in disposable test schemas. Downgrade safety guard enforces ACCESS EXCLUSIVE lock and raises SQLSTATE 55000 if any policy has ersion <> 1 or NOT active.
- go test ./internal/... -count=1: all internal packages pass (application 5.9s, database 2.1s, inventory 0.2s, purchasing 0.2s, auth 1.1s, lambdahttp 0.3s, server 1.3s). go vet ./... and go build ./... clean.
- sqlc -f services/api/sqlc.yaml diff: passes clean. 
ode scripts/generate-contracts.mjs --check: OpenAPI generated artifacts current.
- 
pm test --workspace @stocksense/web: 53 tests in 12 files pass. Covers paginated ReferenceSelect (5/5 tests: default unpaginated compatibility, 20-record display with 21st-item sentinel paging across 101 branches, option value preservation across pagination, later-page failure retry, and cross-tenant selection reset) and policy lifecycle UI (6/6 tests: optimistic version checks, draft retention on 409 conflict, deactivation/reactivation confirmation modals).
- 
pm run lint --workspace @stocksense/web, 
pm run typecheck --workspace @stocksense/web, 
pm run build --workspace @stocksense/web: 0 errors, 0 warnings.
- Python AI worker: 24 tests passed in services/ai-worker. Synthetic generator: 3 tests passed in data/synthetic.
- CDK infra: 13 tests passed in infra/aws.

### Approval policy category and risk conditions checkpoint

- Database migration 11 (`000011_approval_conditions`) applied to `stocksense_migrations` and `stocksense_e2e`. Adds `category_id` (foreign key to `product_categories` with `ON DELETE SET NULL`) and `risk_level` check constraint (`healthy`, `warning`, `critical`).
- Downgrade refusal guard verified in `TestApprovalConditionsDowngradeGuard`: takes an `ACCESS EXCLUSIVE` lock and aborts with SQLSTATE 55000 if any policy retains a configured category or risk condition.
- Backend policy evaluation verified in `TestApprovalPolicyCategoryConditions` and `TestApprovalPolicyRiskConditions`:
  - Validates organization ownership of categories (foreign/non-existent category returns 422).
  - Validates risk condition values (422 on invalid level).
  - Matches submitted orders against product categories and evaluated risk severity from forecast runs.
  - Category- and risk-specific policies win equal-threshold ties over generic policies.
- `go test ./internal/... -count=1`: all internal packages pass (application 6.5s, database 2.3s, inventory 0.2s, purchasing 0.2s, auth 0.9s, lambdahttp 0.2s, server 1.3s). `go vet ./...` and `go build ./...` clean.
- `npm test --workspace @stocksense/web`: 55 tests in 13 files pass, including `approval-conditions.test.tsx` (verifying condition card display, category and risk inputs on create, and prepopulation/updates on edit).
- `npm run lint --workspace @stocksense/web`, `npm run typecheck --workspace @stocksense/web`, `npm run build --workspace @stocksense/web`: 0 errors, 0 warnings (848.31 kB min / 244.92 kB gzip).
- Python AI worker (24 tests) and synthetic data (3 tests) pass clean. CDK infra (13 tests) passes clean.

### Goods receiving and damaged stock accounting checkpoint

- Database migration 12 (`000012_goods_receipt_items`) applied to `stocksense_migrations` and `stocksense_e2e`. Creates `goods_receipt_items` with tenant RLS, composite unique constraint on `goods_receipts(organization_id, id)`, backfill from historical `goods_receipts.items`, and downgrade refusal with SQLSTATE 55000 when records exist.
- Verified in `TestGoodsReceiptItemsDowngradeGuard` (0.28s) and `TestMigrationsDownUpWithinRollback` (0.53s).
- Backend receiving behavior verified in `receiving_test.go` (5 tests):
  - `TestDamagedPurchaseReceiptOnlyAcceptedIncreasesStock`: Proves only accepted quantities increase inventory balances and movement ledgers; rejected units never enter sellable stock and remain outstanding on the order.
  - `TestDamagedPurchaseReceiptValidation`: Rejection reason is required (422) when rejected quantity > 0; total quantity must be positive (422); deliveries exceeding outstanding balance return 409.
  - `TestAllRejectedPurchaseReceiptDoesNotChangeStock`: 100% rejected shipment creates goods receipt audit record but zero inventory balance/movement mutations.
  - `TestDamagedTransferReceiptOnlyAcceptedIncreasesDestinationStock`: Destination stock increases only by accepted items; in-transit tracking accounts for transit damage so transfers complete when all dispatched items are accounted for.
  - `TestReceiptsListEndpoint`: Proves `GET /receipts` lists receipts with aggregated lines from `goods_receipt_items`, filterable by `document_id` and `document_type`.
- Go test suite: all internal packages pass (application 8.3s, database 2.0s, inventory 0.2s, purchasing 0.2s, auth 1.1s, lambdahttp 0.3s, server 0.6s). `go vet` and `go build` clean.
- Web UI & Components (`apps/web`):
  - `workflows.tsx`: ActionForm supports accepted quantity, damaged/rejected quantity, and damage reason inputs.
  - `GoodsReceiptsHistory`: Renders receipts history with document badges, timestamps, line items, accepted/damaged counts, and reasons on `/purchase-orders` and `/transfers`.
  - `workflows.test.tsx`: Tests added for empty and populated goods receipt history display. 57 tests passing in 13 files.
  - `npm run lint`, `npm run typecheck`, and `npm run build`: 0 errors, 0 warnings (851.03 kB min / 245.62 kB gzip).
- Python AI worker (24 tests) and synthetic data (3 tests) pass clean. CDK infra (13 tests) passes clean.
- `sqlc diff` and `node scripts/generate-contracts.mjs --check`: clean.
## Open delivery and release gates

- Live Cognito, real provider rotation and account configuration; Docker image/Compose runtime execution; deployed AWS networking, private worker hosting, backup restore, monitoring and secret rotation.
- Signed external POS connector, transactional outbox publishing/consumer recovery and scheduled forecast execution. Schedules remain disabled until a real consumer exists.
- Supplier confirmations, purchase requests/consolidation, and transfer approvals. Goods receiving with damaged/rejected item accounting is locally verified. Configurable approval policy lifecycle (versioned editing, deactivation, reactivation, paginated branch selection, category conditions, and risk conditions) is locally verified.
- Excel/column-mapping/data-quality wizard and fuller CRUD/reporting; all 46 required screens are not complete. Catalog metadata-management UI is locally verified as described above.
- Race/load/soak/recovery gates and real CI execution on GitHub. Workflow files are prepared, not externally verified.
- Client bundle splitting and a trustworthy real-data forecast/impact evaluation. Synthetic results cannot establish real savings.

Resume from `TODO.md`; preserve the user's deleted root `readme.md`. Setup guidance is intentionally in `docs/README.md`.
