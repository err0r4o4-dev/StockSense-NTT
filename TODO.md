# StockSense delivery roadmap

Scope: supplied StockSense specification, 2026-10-19. Preserve user-owned deleted readme.md. Every phase requires working critical actions, tests, PostgreSQL integration where relevant, UI states, contracts and documentation before COMPLETED_LOCAL. No AWS deployment without approval.

| Phase | Scope | Status | Acceptance |
|---|---|---|---|
| 0 | Foundation, architecture, tokens | IN_PROGRESS | Service builds work; Docker/Compose runtime is unverified |
| 1 | Cognito PKCE/BFF, JWT, RBAC | EXTERNAL_VERIFICATION_PENDING | Real PostgreSQL sessions and isolated provider tests pass; live Cognito pending |
| 2 | Organizations, branches, memberships | IN_PROGRESS | Tenant-safe API/UI creation works; richer settings/onboarding pending |
| 3 | Products, suppliers, catalog | IN_PROGRESS | Category/barcode/unit APIs and metadata UI verified; complete product/supplier lifecycle pending |
| 4 | Balances, ledger, adjustments/counts | IN_PROGRESS | Concurrent ledger/reservations and browser draft/apply reconciliation verified; broader count cancellation/stale/permission browser coverage pending |
| 5 | CSV/Excel import and reconciliation | IN_PROGRESS | Deduplicated sales and absolute snapshot API verified; Excel/mapping/quality wizard pending |
| 6 | Synthetic generator, forecasting | IN_PROGRESS | Real worker integration and chronological evaluation verified; richer fixture scenarios/model operations pending |
| 7 | Risk intelligence | IN_PROGRESS | Time-indexed reservations, POs, dated in-transit remainder verified; shelf/overstock/lead alerts pending |
| 8 | Optimization and simulation | IN_PROGRESS | Ranked timed supplier/transfer/combined candidates and non-mutating simulation work; full constrained what-if pending |
| 9 | Purchasing intelligence | IN_PROGRESS | Server-priced MOQ/pack/exact-cost lifecycle and partial receipts verified; requests/consolidation/confirmation pending |
| 10 | Configurable approvals | COMPLETED_LOCAL | Ordered steps, expiry, authority revalidation, mandatory version/step guards, paginated inbox/history, policy creation, versioned edit/deactivate/reactivate lifecycle, paginated branch selection, category conditions, and risk conditions verified |
| 11 | Transfers, replenishment, receiving | IN_PROGRESS | Policy-matched ordered transfer approval, final-approval reservations, version/branch/authority guards and real browser lifecycle verified; picking/packing and remaining operational surfaces pending |
| 12 | Dashboard and analytics | IN_PROGRESS | Actual inventory/PO/movement aggregates; full historical/effectiveness reports pending |
| 13 | POS connector and SaaS hardening | IN_PROGRESS | FORCE RLS, branch/RBAC and scope-bound idempotency verified; signed connector/outbox delivery pending |
| 14 | AWS IaC and operations | IN_PROGRESS | CDK assertions/build/synth pass; no deployed worker, network/Cognito operations unverified |
| 15 | Security, integration, reliability/E2E | IN_PROGRESS | Real BFF/API/PostgreSQL/worker browser flow passes; local security regressions pass; race/recovery/load and external gates pending |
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
- [ ] Go race-detector verification: attempted, blocked by missing local C compiler (`gcc`); repeated concurrent PostgreSQL assertions pass but do not replace the race detector.
- [ ] External gates remain: Docker runtime, live Cognito credentials, real GitHub CI, AWS operations and production recovery/load evidence. No phase is newly marked COMPLETED_LOCAL.

## Verified environment and recovery
Go 1.27.2, Node 24.21.0, npm 11.19.0 and uv are available. Portable PostgreSQL 16 listens only on 127.0.0.1:55432 under ignored `.local`; migration and E2E databases are isolated development fixtures, never production. Python 3.12 is managed by uv. Installed sqlc 1.31.1 now generates the database package; `sqlc diff` passes. The older project-local 1.29 binary cannot load on this Windows host (0xC0000135), including outside the sandbox. Docker is unavailable. Cognito/AWS credentials are not provided. No production verification or deployment.

Use project-local `GOCACHE=.local/go-build`. PostgreSQL integration requires explicit `STOCKSENSE_TEST_DATABASE_URL`. Live worker integration additionally requires `STOCKSENSE_TEST_WORKER_URL` and `AI_WORKER_TOKEN`. Do not run the opt-in long-lived browser fixture during ordinary `go test`.

Current source migrations: 1 core, 2 encrypted sessions, 3 forced RLS/bootstrap idempotency, 4 inventory counts, 5 replenishment, 6 transport planning, 7 dated transfers, 8 product metadata, 9 multistep approvals, 10 approval policy lifecycle, 11 approval conditions, 12 goods receipt items, 13 transfer approvals, 14 final-approval reservations. Fresh isolated `stocksense_recovery_20261020` and `stocksense_recovery_browser_20261020` databases were migrated through 14, clean; earlier fixture databases and evidence were preserved. Empty-schema up/down/up runs in a disposable schema inside rollback; workflow-evidence downgrade guards remain enforced. Never force past these guards on live data.

Dependency update: root `npm install --ignore-scripts` completed on 2026-10-19; npm registry audit reported zero known findings across 361 packages at that point. This is not a complete supply-chain safety guarantee.

## Next authorized work
1. Transfer approval integration is locally verified, including existing branch-manager/purchasing-manager/administrator role contracts; no speculative new supervisor role was added. Resolve the race-detector tooling gate before calling reliability verification complete.
2. Extend browser count cancellation/stale/permission and transfer-planning coverage; keep contracts and schema documentation current. Metadata, ordered approvals, transfer approval and count save/apply browser flows pass.
3. Preserve the local evidence and limitations in `docs/deployment/verification-2026-10-20.md`.
4. Continue missing product/import, multistep approvals, supplier confirmations, reports and signed connector features; do not call the current vertical slice the full product.
5. Implement real outbox consumers/scheduled worker execution before enabling infrastructure schedules.
6. Run final Go tests/vet/build, Python tests, web checks/E2E, CDK checks, sqlc/contracts drift, diff/security review; preserve precise failures and external limitations.
