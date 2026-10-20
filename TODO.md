# StockSense delivery roadmap

Scope: supplied StockSense specification, 2026-10-19. Preserve user-owned deleted readme.md. Every phase requires working critical actions, tests, PostgreSQL integration where relevant, UI states, contracts and documentation before COMPLETED_LOCAL. No AWS deployment without approval.

| Phase | Scope | Status | Acceptance |
|---|---|---|---|
| 0 | Foundation, architecture, tokens | IN_PROGRESS | Service builds work; Docker/Compose runtime is unverified |
| 1 | Cognito PKCE/BFF, JWT, RBAC | EXTERNAL_VERIFICATION_PENDING | Real PostgreSQL sessions and isolated provider tests pass; live Cognito pending |
| 2 | Organizations, branches, memberships | IN_PROGRESS | Tenant-safe API/UI creation works; richer settings/onboarding pending |
| 3 | Products, suppliers, catalog | IN_PROGRESS | Category/barcode/unit metadata, supplier terms and guarded supplier/product detail maintenance verified; complete product/supplier lifecycle pending |
| 4 | Balances, ledger, adjustments/counts | IN_PROGRESS | Concurrent ledger/reservations and browser draft/apply/cancel/stale reconciliation verified; signed-session role, branch, revocation and tenant-switch count safeguards verified; remaining inventory scope pending |
| 5 | CSV/Excel import and reconciliation | IN_PROGRESS | Deduplicated sales and absolute snapshot API verified; Excel/mapping/quality wizard pending |
| 6 | Synthetic generator, forecasting | IN_PROGRESS | Real worker integration and chronological evaluation verified; richer fixture scenarios/model operations pending |
| 7 | Risk intelligence | IN_PROGRESS | Time-indexed reservations, POs, dated in-transit remainder verified; shelf/overstock/lead alerts pending |
| 8 | Optimization and simulation | IN_PROGRESS | Ranked timed alternatives, source-safe/lead-time simulation and released-incoming deduplication verified through real worker/browser flows; full constrained what-if pending |
| 9 | Purchasing intelligence | IN_PROGRESS | Server-priced MOQ/pack/exact-cost lifecycle and partial receipts verified; requests/consolidation/confirmation pending |
| 10 | Configurable approvals | COMPLETED_LOCAL | Ordered steps, expiry, authority revalidation, mandatory version/step guards, paginated inbox/history, policy creation, versioned edit/deactivate/reactivate lifecycle, paginated branch selection, category conditions, and risk conditions verified |
| 11 | Transfers, replenishment, receiving | IN_PROGRESS | Policy-matched ordered transfer approval, final-approval reservations, version/branch/authority guards and real browser lifecycle verified; picking/packing and remaining operational surfaces pending |
| 12 | Dashboard and analytics | IN_PROGRESS | Actual inventory/PO/movement aggregates; full historical/effectiveness reports pending |
| 13 | POS connector and SaaS hardening | IN_PROGRESS | FORCE RLS, branch/RBAC and scope-bound idempotency verified; signed connector/outbox delivery pending |
| 14 | AWS IaC and operations | IN_PROGRESS | CDK assertions/build/synth pass; no deployed worker, network/Cognito operations unverified |
| 15 | Security, integration, reliability/E2E | IN_PROGRESS | Real BFF/API/PostgreSQL/worker browser flow, local security regressions and Windows/PostgreSQL race suite pass; production recovery/load and external gates pending |
| 16 | Readiness and release review | IN_PROGRESS | Evidence/gap register maintained; not production ready and no deployment performed |

## Current work
- [x] Read specification; inspect repository/Git; identify stack and acceptance.
- [x] Verify authenticated tenant-safe initial operational API against PostgreSQL.
- [x] Verify forecasting worker and synthetic generator; Go-to-Python-to-PostgreSQL forecast/risk/simulation.
- [x] Verify initial API-backed SPA unit tests/typecheck/lint/build (not all 46 screens complete).
- [x] Verify CDK assertions/build/synth (not deployment or Compose runtime).
- [x] Verify physical count/snapshot stale-state, reservations, ledger and scope-bound replay regressions.
- [x] Verify ranked timed transfer alternatives and incoming PO deduplication.
- [x] Verify dated dispatched/partial transfer projection quantities.
- [x] Verify replenishment reserve/confirm/cancel/replay and restricted-runtime execution.
- [x] Verify category/barcode/unit APIs and actual production-router registration.
- [x] Verify ordered expiring approvals, reasons, recall, server-priced versioned draft edits and release revalidation.
- [x] Verify tenant selection after reload and trusted-origin POST logout through real BFF.
- [x] Verify failed session revocation fails closed, append-only runtime grants, and evidence-preserving downgrade refusal.
- [x] Obtain clean real browser command exit (2026-10-20, 1 passed in 4.1s).
- [x] Verify Compose COPY inputs and npm workspace manifests; actual Docker builds remain unrun.
- [ ] Finish richer constrained simulations and remaining operational scope.
- [x] Verify approval inbox/history, ordered policy creation and versioned revision/recall UI against real APIs; preserve separate supplier release.
- [x] Verify catalog metadata UI creation/rename/assignment, leading-zero barcodes, descriptive units, pagination and tenant/product reset against real APIs.
- [x] Verify versioned approval policy lifecycle (edit/deactivate/reactivate, optimistic version guards, snapshot preservation) and paginated branch reference select against real API/PostgreSQL.
- [x] Verify approval category and risk conditions (Migration 11, category/risk policy matching, order risk severity integration, downgrade guards, frontend controls and card badges).
- [x] Verify goods receiving with damaged and rejected stock accounting (Migration 12, goods_receipt_items with RLS, accepted vs rejected quantities, required rejection reasons, sellable balance protections, GET /receipts history, and UI inputs/history display).
- [ ] Reconcile screens, contracts and phase statuses with evidence.

## Recovery checkpoint — 2026-10-20
- [x] Preserve earlier logs; confirm previous fixtures completed their deliberate 900-second lifetime; no surviving worker/harness was terminated.
- [x] Add and verify bounded local process ownership, PID/log evidence, readiness, timeout and cleanup; manage Vite directly to avoid Playwright nested-server teardown blocking.
- [x] Reverify transfer approvals on isolated PostgreSQL through migration 14; add direct branch/category/destination-risk matching and concurrent final-approval decision/reservation tests.
- [x] Run real BFF/PostgreSQL/worker browser coverage: four real specs pass with clean command exit; the no-session spec is intentionally skipped in real-provider-fixture mode.
- [x] Verify the separate no-session browser spec (1 passed), 17 lifecycle regressions, cleanup-failure propagation and per-stage evidence; gracefully stop the run-owned PostgreSQL server without deleting fixture data.
- [x] Continue the next browser checkpoint: create and apply a physical count through UI controls, verify absolute stock and final ledger reconciliation, and preserve per-run screenshots.
- [x] Resolve the race-detector tooling gate with checksum-verified portable WinLibs GCC 14.3.0 / MinGW-w64 12.0.0 under `.local/tools/winlibs-gcc-14.3.0/mingw64`; process-local compiler variables only. Full PostgreSQL `go test -race ./... -count=1 -timeout=240s -v` passes (95 top-level passes, two intentional opt-in skips), plus 12 race-enabled concurrent final-approval repetitions and a separate live-worker race integration pass. Evidence: `.local/verify/20261020T161938-1476cebf/`, `20261020T162048-50dc9239/`, `20261020T162353-7d54c2ec/`.
- [x] Continue count browser acceptance: real draft cancellation and stale-apply rejection preserve server balances and immutable ledger; stale drafts remain cancellable. Five real browser specs pass, one intentional no-session skip; 62 web unit tests, lint/typecheck/build, Go vet/build and 17 lifecycle regressions pass. Count permission/browser role switching remains open. PostgreSQL ends at migration 14 clean and is gracefully stopped; fixture data and old evidence remain intact.
- [ ] External gates remain: Docker runtime, live Cognito credentials, real GitHub CI, AWS operations and production recovery/load evidence. No phase is newly marked COMPLETED_LOCAL.
- [x] Verify count permission UX and independently signed administrator/viewer/operator sessions: read-only roles, forbidden branch mutations, role revocation, terminal actions and tenant-switch form reset. Stock/ledger/audit stay unchanged on denials. Unit red/green evidence is preserved; 69 web tests pass.
- [x] Continue transfer planning browser acceptance using actual historical sales, Python forecasts and existing planning/approval services: timed route ranks above a late supplier; constrained source projections/costs render; early arrival is flagged; excessive transfer returns 409; scenarios do not change balances/ledger. Draft/approved POs do not count as incoming; released incoming prevents duplicate recommendations in API and UI.
- [x] Verify this checkpoint: full PostgreSQL race suite (96 top-level passes, two opt-in skips), separate live-worker race integration, seven real browser specs (one intentional no-session skip), web lint/typecheck/build, Go vet/build, 24 worker tests, three generator tests, 17 lifecycle tests, 13 CDK tests/build/local synth and contracts/sqlc drift. Final browser evidence: `.local/verify/20261020T181350-8867b4a9/`; race evidence: `.local/verify/20261020T180719-51a1794f/`. Both isolated databases remain migration 14 clean; run-owned services are stopped without deleting data. No additional phase is completed.

## Supplier catalog checkpoint — 2026-10-20
- [x] Reuse the existing supplier/product model and purchasing service for real catalog price, MOQ and pack management; no new migration or duplicate procurement implementation.
- [x] Verify exact required integers, explicit zero prices, tenant-owned references, administrator/purchasing-manager writes, forbidden roles, scoped idempotency, audit/outbox atomicity and existing purchase price snapshots in PostgreSQL.
- [x] Verify persisted terms and real PO pricing, changed MOQ/pack enforcement, signed viewer/manager sessions, tenant/supplier draft isolation, pending-save locks and mobile containment. Eight real browser specs pass; one intentional no-session skip. Evidence: `.local/verify/20261020T184738-98af8559/`.
- [x] Verify 99 top-level Go/PostgreSQL race tests (two intentional opt-in skips; live-worker test passes separately), 80 frontend tests, three contract-generator regressions, lint/typecheck/build, Go vet/build and sqlc/contracts drift. Race evidence: `.local/verify/20261020T184655-97d31ffa/`. Both isolated databases remain migration 14 clean; run-owned services are stopped without deleting data.
- [ ] Complete remaining product/supplier lifecycle and downstream import/procurement acceptance; phases 3, 5 and 9 remain IN_PROGRESS. Existing transfer approvals and phase 10 are not restarted.

## Supplier maintenance checkpoint — 2026-10-20
- [x] Add tenant-scoped supplier detail reads and name/lead-time updates using existing catalog permissions, RLS, idempotency and atomic audit/outbox. Require explicit expected name/lead time, serialize competing edits and reject stale snapshots with 409; no migration or duplicate supplier model.
- [x] Verify administrator/purchasing-manager writes, forbidden roles and foreign tenants, exact bounded lead times including zero, idempotent replay, stale/competing edits, unchanged saved PO supplier snapshots and updated new purchase drafts.
- [x] Verify real browser edit/reload persistence, stale-draft retention and explicit latest-detail reload, signed viewer denial, unchanged inventory and the open editor at 390px. Final browser evidence: `.local/verify/20261020T190659-ef3b898c/` (eight passed, one intentional skip; separate live-worker race integration passed).
- [x] Verify full PostgreSQL race suite (102 top-level passes, two intentional opt-in skips), 85 web tests in 16 files, four contract regressions, web lint/typecheck/build, Go vet/build, contracts/sqlc drift. Race evidence: `.local/verify/20261020T190511-9f75d407/`. Both isolated databases remain migration 14 clean; run-owned PostgreSQL/services stopped and fixture data preserved.
- [ ] Continue remaining product/supplier lifecycle before dependent import/procurement/reporting scope. Expected-value supplier guards do not provide a monotonic version or detect an intervening change that restores identical values. No phase is newly completed.

## Product maintenance checkpoint — 2026-10-20
- [x] Reuse existing products/catalog permissions for tenant-scoped detail reads and guarded SKU/name/safety-stock edits. Preserve UUID, immutable base unit, metadata, inventory/history, supplier terms and saved purchase values; no migration.
- [x] Verify explicit bounded integer safety stock, Unicode input limits, tenant/read/write roles, replay/audit/outbox, stale/competing edits and current planning's use of updated safety stock. Full PostgreSQL race suite: 106 top-level passes, two intentional opt-in skips (`.local/verify/20261020T193521-af8e9721/`).
- [x] Verify actual product search, edit/reload persistence, retained conflict drafts, explicit reload, selection outside renamed search results, tenant reset and open-editor 390px layout through eight real browser specs plus separate live-worker race integration (`.local/verify/20261020T193413-31eb0207/`); one intentional no-session skip.
- [x] Verify 93 frontend tests in 17 files, five contract regressions, lint/typecheck/build, Go vet/build and contracts/sqlc drift. Both isolated databases remain migration 14 clean; run-owned services stopped, data/evidence and absent root readme preserved.
- [ ] Continue remaining catalog lifecycle and dependent import/procurement scope. Product expected-value guards are not monotonic versions and cannot detect intervening edits that restore identical values. Phase 3 remains IN_PROGRESS; phase 10 is not restarted.
- [ ] Execute the integrated CSV backend regressions in an approved environment, then resume column-mapping/quality UI work. Earlier generated race-test executables were blocked by host Application Control (`.local/verify/20261020T194359-1c29b5f5/`, `.local/verify/20261020T194440-2ab4b2f7/`). Both original drafts remain preserved under the latter directory's `pending/`; expanded real-PostgreSQL tests now reside in `services/api/internal/application/sales_import_test.go`. Source-reviewed quantity-presence handling rejects missing/null quantities while preserving explicit zero. Go/race/PostgreSQL red-green and regression execution remain PENDING; no phase completion or host-security change. See `docs/deployment/csv-import-regressions-2026-10-20.md`.

## Verified environment and recovery
Ubuntu recovery preparation (2026-10-20): `.github/workflows/ubuntu-race-postgres.yml` and `docs/deployment/ubuntu-race-postgres.md` define a manual-only race/PostgreSQL gate; **execution and acceptance remain PENDING**. Owner approval for source transfer, runner/service-container execution and any Actions costs, plus administrator provisioning of `STOCKSENSE_CI_POSTGRES_PASSWORD`, are required before use. No push/dispatch or alternate environment launch is authorized. Both required CSV backend test names now exist in active source and are discovered statically; no passing execution is claimed. Browser/live-worker and full CSV UI gates remain separate. Preserve the migration-14 checkpoint; phases 3/5 remain IN_PROGRESS and phase 10 remains COMPLETED_LOCAL. Historical Windows race passes do not satisfy the pending Ubuntu/CSV gates.

Windows race execution diagnosis: Smart App Control inbox policy `VerifiedAndReputableDesktop` / `{0283ac0f-fff1-49ae-ada1-8a933130cad6}` is confirmed by CodeIntegrity 3077/3033 and activation 3099. AppLocker has no correlated project events in the failure window. Existing WSL distributions and Ubuntu CI are candidates only, not verified approved environments. See `docs/deployment/windows-application-control-review-2026-10-20.md` for exact paths, hashes, access limits and the unsent administrator review request. No blocked test retry or security change was performed during diagnosis; CSV/race-dependent acceptance remains pending.

Go 1.27.2, Node 24.21.0, npm 11.19.0 and uv are available. Portable PostgreSQL 16 listens only on 127.0.0.1:55432 under ignored `.local`; migration and E2E databases are isolated development fixtures, never production. Python 3.12 is managed by uv. Installed sqlc 1.31.1 now generates the database package; `sqlc diff` passes. The older project-local 1.29 binary cannot load on this Windows host (0xC0000135), including outside the sandbox. Docker is unavailable. Cognito/AWS credentials are not provided. No production verification or deployment.

Use project-local `GOCACHE=.local/go-build`. PostgreSQL integration requires explicit `STOCKSENSE_TEST_DATABASE_URL`. Live worker integration additionally requires `STOCKSENSE_TEST_WORKER_URL` and `AI_WORKER_TOKEN`. Do not run the opt-in long-lived browser fixture during ordinary `go test`.

Current source migrations: 1 core, 2 encrypted sessions, 3 forced RLS/bootstrap idempotency, 4 inventory counts, 5 replenishment, 6 transport planning, 7 dated transfers, 8 product metadata, 9 multistep approvals, 10 approval policy lifecycle, 11 approval conditions, 12 goods receipt items, 13 transfer approvals, 14 final-approval reservations. Fresh isolated `stocksense_recovery_20261020` and `stocksense_recovery_browser_20261020` databases were migrated through 14, clean; earlier fixture databases and evidence were preserved. Empty-schema up/down/up runs in a disposable schema inside rollback; workflow-evidence downgrade guards remain enforced. Never force past these guards on live data.

Dependency update: root `npm install --ignore-scripts` completed on 2026-10-19; npm registry audit reported zero known findings across 361 packages at that point. This is not a complete supply-chain safety guarantee.

## Next authorized work
1. Transfer approval integration is historically locally verified, including existing branch-manager/purchasing-manager/administrator role contracts; no speculative new supervisor role was added. Earlier Windows/PostgreSQL race runs passed, but newly generated test executables are now blocked by Smart App Control. Ubuntu/CSV verification, production recovery/load and external reliability gates remain open.
2. Count permission/role-switching, timed transfer-planning, supplier price/MOQ/pack and supplier name/lead-time maintenance acceptance now pass. Continue missing product/supplier lifecycle before dependent import/procurement/reporting work; reuse existing models and keep contracts/schema documentation current. Supplier terms use explicit replacement; supplier detail edits use expected-value guards, not monotonic versions. Saved purchase snapshots remain unchanged.
3. Preserve the local evidence and limitations in `docs/deployment/verification-2026-10-20.md`.
4. Continue missing product/import, supplier confirmations, picking/packing, reports and signed connector features; existing multistep approvals are already locally verified. Do not call the current vertical slice the full product.
5. Implement real outbox consumers/scheduled worker execution before enabling infrastructure schedules.
6. Run final Go tests/vet/build, Python tests, web checks/E2E, CDK checks, sqlc/contracts drift, diff/security review; preserve precise failures and external limitations.
