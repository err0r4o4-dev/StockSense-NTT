# StockSense delivery roadmap

Scope: supplied StockSense specification (2026-10-19). **Production NOT READY; no deployment performed.** Preserve the user-owned absent root readme.md and all existing evidence.

Statuses: [ ] pending; [/] in progress; [x] verified within the stated scope; [?] blocked with a stated resume condition. Phase statuses are unchanged; historical local verification does not satisfy newer runtime gates. Before COMPLETED_LOCAL, every phase requires working critical actions, tests, relevant PostgreSQL integration, UI states, contracts and documentation.

## Open delivery work

### Session B — P0 database security checkpoint
- [x] Implement source fixes for A-001 runtime credential fallback/role enforcement and A-002 receipt-item grants; local SQL/build scope only, not shared-runtime acceptance. FORCE RLS retained; all database checks isolated from Session A.
- [x] Verify fresh/populated-14 upgrade SQL grants, restricted-login receipt reads/inserts, tenant denial, append-only ledger and rollback: 72 checks each; final pinned baseline/patched assessment complete (8 checks), human review required. Python 40/infra 17/receipt source 3 and Go build/vet pass. Evidence: docs/deployment/session-b-database-security-2026-10-22.md.
- [?] Verify Go startup/application receiving, branch restrictions, idempotency/concurrency/race and authenticated runtime rollout. Go execution remains blocked by Smart App Control; designated identities and coordinated runtime replacement are required. Do not declare P0 resolved or start new Phase 3 features before acceptance.

### Session B — Phase 3 edit lifecycle recovery
- [x] Preserve product/supplier edit payloads, expected snapshots and idempotency keys through uncertain outcomes/remounts; lock replacement/discard/reload, recheck current catalog access, validate confirmations and preserve definitive conflict reload. Local evidence: 42 new regressions, 744 web tests, typecheck/lint/build, Go build/vet, 16 contract/bundle checks and 6 isolated intercepted browser checks pass.
- [x] Record lifecycle operation coverage and milestone evidence; keep Phase 3 IN_PROGRESS. See docs/workflows/catalog-lifecycle.md and docs/deployment/session-b-catalog-edit-2026-10-22.md. Archive/restore remain absent; do not implement browser-only archive flags.
- [?] Accept edit recovery against real signed identities and isolated PostgreSQL/race, including original same-key replay, one audit/outbox event, later remote changes, changed authority and existing stock/order snapshots. Requires approved Go execution, Session B-owned database and designated identities; preserve Session A environment/evidence/fixtures.
- [ ] Complete catalog-directory pagination using existing stable list API after the newer P0 security acceptance gate; supplier server search/category/status filtering and archive/restore require backend contracts and their relevant acceptance gates.

### Session B — catalog creation recovery
- [x] Replace generic product/supplier creation with current-role-gated, tenant-scoped immutable same-key retry; prevent duplicate submits, retain uncertain outcomes across route remounts, validate saved responses and preserve exact integer inputs. Local evidence: 23 new regressions, 702 web tests, typecheck/lint/build, Go build/vet, 16 contract/bundle checks and 2 intercepted desktop/mobile browser checks pass; existing API owns persistence, authorization and atomic audit/outbox.
- [x] Review the diff and record Session B evidence and roadmap classifications without changing Session A evidence/runtime/fixtures. Evidence: docs/deployment/session-b-catalog-creation-2026-10-22.md. Phase 3 remains IN_PROGRESS; recovery is session-memory only.
- [?] Accept new catalog creation recovery against real signed sessions and isolated PostgreSQL/race: same-key resource/audit/outbox replay, tenant/role/changed-authority denials and persistence. Requires an approved Go execution path, Session B-owned database and designated real identities; do not substitute intercepted browser evidence or use Session A fixtures.

### Thai/English internationalization
- [x] Implement locale detection/persistence, instant switching, dictionaries, validation and locale formatters without changing operational contracts.
- [x] Verify translated screens, form preservation and safe errors with unit/regression and desktop/mobile browser checks; review diff and document limitations. Evidence: docs/workflows/i18n.md (679 unit tests, 20 browser checks; 5 real-session checks skipped).

### Post-login runtime audit
- [x] Repair dashboard loading without an organization; reproduce RED, verify GREEN and confirm the corrected source is served by the running web container.
- [x] Repair worker image OpenMP runtime; rebuild worker/web, refresh gateway DNS, verify worker health and real API-to-worker forecasts.
- [x] Verify existing encrypted Cognito access token against real AWS JWKS, API rejection controls, migration 14 clean state and PostgreSQL session persistence. Live browser cookie reload/refresh/logout remain separate gates.
- [x] Exercise APIs supporting all 12 routes and core workflows in a separate tagged test organization using the existing real Cognito access token; reconcile balances, ledger, audit and outbox. Evidence: docs/deployment/post-login-runtime-2026-10-22.md.
- [x] Connect a separate real Chrome context and verify 20 prelogin checks against localhost/Cognito without interception: all 12 protected routes, language reload, OAuth code/PKCE initiation and callback-scoped HttpOnly state cookie.
- [?] Complete fresh Cognito sign-in, authenticated browser workflows, cookie persistence/refresh/expiry/logout and post-logout denial; the real Cognito username-first form is reachable but no designated test account/manual sign-in is available. Non-admin/branch-restricted acceptance needs a second suitable real identity. Evidence: docs/deployment/local-runtime-acceptance-2026-10-22.md.
- [?] Run Go regression/race tests only after an administrator-approved execution path is available; preserve the documented Smart App Control restriction. Go build/vet passed; do not treat these as executed Go tests.
- [x] Reaccept the stabilized frontend: 679 passed / 0 failed across 46 files; all six historical locale/text/format failures are corrected in current source without removing business assertions. Typecheck/lint/build and 3 bundle checks pass.
- [x] Reverify the real Cognito bearer/API core workflow (99 checks) and independent security continuation (25 checks), including tenant-scoped 404/422 denials, unchanged database state and self-membership protection; these are HTTP/API results, not authenticated browser acceptance.

### Environment setup (separate from roadmap implementation)
- [x] Inspect actual environment consumers, templates, Compose/CDK/CI contracts and local execution restrictions.
- [x] Prepare source-backed templates and ignored local configuration; preserve existing values and generate local secrets without output. Ten setup/security regressions pass; secret-bearing files have protected Windows ACLs.
- [x] Run available build/configuration/startup checks, document external values and manual actions, and review the diff. Live Cognito/AWS, Docker runtime and Go executable acceptance remain separate gates.

### Catalog, import and procurement (phases 3, 5, 9)
- [ ] Complete remaining product/supplier lifecycle before dependent import/procurement/reporting; reuse existing models and preserve saved purchase snapshots. Supplier terms use explicit replacement; supplier/product expected-value guards are not monotonic versions and cannot detect edits that restore identical values.
- [ ] Implement native Excel parsing through the existing review/UUID contract. Bound ZIP expansion/worksheet dimensions; define cancellation/deadline, exact number/string/date handling, cached-formula policy and sheet selection. Verify registry versions/advisories and obtain required download approval before installing a parser.
- [ ] Complete server import-job lifecycle and downstream reconciliation; SKU/barcode resolution and saved history have local frontend evidence, not backend acceptance.
- [ ] Complete purchasing requests, consolidation and supplier confirmation.

### Remaining product scope (phases 2, 4, 6–8, 11–13)
- [ ] Complete richer organization settings/onboarding, settings administration and remaining inventory/operational surfaces; the initial SPA is not all 46 screens.
- [ ] Complete richer constrained what-if simulations without changing operational stock.
- [ ] Complete shelf, overstock and lead-time risk alerts.
- [ ] Complete picking/packing and remaining transfer/replenishment/receiving surfaces; preserve branch-manager/purchasing-manager/administrator contracts without inventing a supervisor role.
- [ ] Complete historical/effectiveness reports and real historical analytics.
- [ ] Evaluate forecasts on real observed data and complete model operations/registry/scheduling; offline synthetic/provenance-labeled reports do not prove real-world accuracy or savings.
- [ ] Implement signed POS connector and real outbox consumers/scheduled worker execution before enabling infrastructure schedules.

### Readiness (phases 0, 14–16)
- [ ] Reconcile screens, contracts and phase statuses with evidence; preserve phase 10 COMPLETED_LOCAL rather than restarting verified multistep approvals.
- [ ] Run final Go tests/vet/build, Python tests, web checks/E2E, CDK checks, sqlc/contracts drift and diff/security review in an approved environment; retain exact failures, skips and external limitations.
- [ ] Complete production recovery/load and release review after external gates pass; no AWS deployment, push, paid service or source transfer without approval.

## Pending runtime acceptance

Generated Go test executables remain blocked by host Smart App Control. Resume dependent acceptance only after administrator review or explicit approval of a suitable execution environment. Do not retry blocked executables, weaken security or silently switch environments. Historical Windows race passes do not satisfy newer Ubuntu/CSV/runtime gates.

### Workflow mutations and receipts
- [ ] Reaccept transfer dispatch against PostgreSQL/race: same-key replay, branch/role authority and concurrent outcomes; preserve intentional purchase replacement accounting.
- [ ] Reaccept purchase release against PostgreSQL/race: approval version, expiry, branch authority and idempotency. The release payload has no expected-version field; do not claim revision-level replay guarantees.
- [ ] Reaccept purchase/transfer cancellation against PostgreSQL/race: cancelled state, idempotency and branch/role authority.
- [ ] Reaccept purchase/transfer submission against PostgreSQL/race: state, policy, branch authority and idempotency; local generic recovery is not backend acceptance.
- [ ] Reaccept purchase/transfer receiving against PostgreSQL/race: receiving invariants, same-key replay, role and branch authority.
- [ ] Reaccept saved receipt history and regenerated response contracts against signed sessions/PostgreSQL without broadening branch access.
- [ ] Execute full-handler receipt role/filter/populated-result regressions, runtime branch-denial security tests and formal isolated post-patch validation; source/build remediation alone is insufficient.

### Exact inputs and inventory
- [ ] Reaccept catalog maintenance raw-text bounds and original-snapshot contracts against signed sessions/PostgreSQL.
- [ ] Reaccept exact approval threshold/expiry inputs and versioned policy edits against signed sessions/PostgreSQL.
- [ ] Reaccept exact descriptive-unit conversion against signed sessions/PostgreSQL.
- [ ] Reaccept catalog and simulation quantity/day inputs against signed sessions/PostgreSQL/worker.
- [ ] Reaccept purchase draft revision quantities, server repricing and version conflicts against signed sessions/PostgreSQL.
- [ ] Reaccept exact purchasing/transfer/replenishment/receipt quantities against signed sessions/PostgreSQL; broader permissions, recovery and history remain separate scopes.
- [ ] Reaccept adjustment logical-key replay, changed authority and concurrent/remounted outcomes against signed sessions/PostgreSQL; memory-only recovery is not durable delivery.
- [ ] Reaccept count create/apply/cancel same-key recovery against signed sessions/PostgreSQL; recovery remains memory-only.
- [ ] Reaccept count history and ID-based real-browser selectors against signed sessions/PostgreSQL.
- [ ] Reaccept exact absolute-count input and current permission snapshots against signed sessions/PostgreSQL; earlier role/branch/revocation/tenant-switch evidence does not accept later UI changes.
- [ ] Reaccept balance pagination/branch/tenant/availability, ledger RLS/append-only persistence and audit browsing against signed sessions/PostgreSQL; added Go regressions remain unexecuted and maximum-offset guards are source-reviewed only.

### Import, account and external gates
- [ ] Execute backend CSV Go/PostgreSQL/race regressions and real-browser CSV reconciliation, including SKU/barcode replay and persisted history; intercepted presentation is not backend, tenant-isolation or persistence acceptance.
- [ ] Reaccept read-only account settings/session transitions against real provider/persistence and complete outstanding formal security validation; profile/permission mutations remain out of scope.
- [ ] Obtain approved Ubuntu/CI execution if selected: owner approval for source transfer/push/Actions/service containers/costs and administrator provisioning of STOCKSENSE_CI_POSTGRES_PASSWORD. Prepared manual workflow: .github/workflows/ubuntu-race-postgres.yml; execution remains pending.
- [ ] Resolve host execution-policy review without weakening security; WSL/Ubuntu are candidates, not approved environments, and the administrator request remains unsent.
- [ ] Reaccept Docker/Compose runtime with revision provenance and restricted API role after coordinated replacement. Earlier Docker-unavailable blocker is stale: Session A and Session B ran isolated PostgreSQL 16 checks; this does not verify the new API image, Go migration runner or shared runtime role.
- [?] Verify live Cognito and AWS network/worker operations with approved credentials and actual GitHub CI; Hosted UI/domain and app-client redirect are reachable, but the configured issuer JWKS returns HTTP 404, AWS CLI has no credentials, and no authenticated test-user flow was completed. Resume after correcting the issuer/pool mapping and providing an approved test user.

Use isolated disposable database fixtures and explicit STOCKSENSE_TEST_DATABASE_URL; live-worker tests also require STOCKSENSE_TEST_WORKER_URL and AI_WORKER_TOKEN. Keep GOCACHE project-local (.local/go-build); keep the opt-in long-lived browser fixture off during ordinary Go tests. Preserve clean migration-14 checkpoints, fixture data and downgrade guards; never force a guarded downgrade on live data.

## Phase acceptance

| Phase | Scope | Status | Acceptance |
|---|---|---|---|
| 0 | Foundation, architecture, tokens | IN_PROGRESS | Service builds work; Docker/Compose runtime is unverified |
| 1 | Cognito PKCE/BFF, JWT, RBAC | EXTERNAL_VERIFICATION_PENDING | Real PostgreSQL sessions and isolated provider tests pass; live Cognito pending |
| 2 | Organizations, branches, memberships | IN_PROGRESS | Tenant-safe API/UI creation works; richer settings/onboarding pending |
| 3 | Products, suppliers, catalog | IN_PROGRESS | Category/barcode/unit metadata, supplier terms and guarded supplier/product detail maintenance verified; complete product/supplier lifecycle pending |
| 4 | Balances, ledger, adjustments/counts | IN_PROGRESS | Concurrent ledger/reservations and browser draft/apply/cancel/stale reconciliation verified; signed-session role, branch, revocation and tenant-switch count safeguards verified; remaining inventory scope pending |
| 5 | CSV/Excel import and reconciliation | IN_PROGRESS | Strict UTF-8 CSV review, bounded exact saved SKU/barcode resolution and tenant-safe recent history pass frontend/API-wiring tests; real CSV/backend acceptance pending host gate; native Excel/full import lifecycle pending |
| 6 | Synthetic generator, forecasting | IN_PROGRESS | Real worker/chronological evaluation, opt-in scenarios and offline provenance-labeled evaluation reports locally verified; real-data evaluation and model operations pending |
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

## Verified local scope

These completed items retain their prior bounded status; they are not checks run during this document cleanup. Detailed counts, failures, environment versions and timestamps remain in the evidence documents. Frontend/intercepted-browser and source/build results do not replace pending backend or formal security acceptance.

### Workflow recovery
- [x] Validate approved-transfer paging and preserve immutable same-key dispatch recovery with tenant/pending/late-completion guards, current permission checks and denial quarantine. Evidence: `docs/deployment/transfer-dispatch-2026-10-21.md`.
- [x] Replace generic release submission with purchase-role-gated, organization-scoped immutable same-key recovery, first-definitive-error handling, response validation, pending/remount guards and denial quarantine. Evidence: `docs/deployment/purchase-release-recovery-2026-10-21.md`.
- [x] Replace purchase and transfer generic cancel forms with role-scoped immutable same-key recovery, live permission checks, validated cancelled responses and uncertainty-safe retries. Evidence: `docs/deployment/workflow-cancel-recovery-2026-10-21.md`.
- [x] Replace generic purchase and transfer submit forms with role-scoped immutable same-key recovery, live permission checks, validated pending-approval responses and uncertainty-safe retries. Evidence: `docs/deployment/workflow-submit-recovery-2026-10-21.md`.

### Receipts and contracts
- [x] Preserve immutable same-key purchase/transfer receiving retries, tenant/noun session recovery, pending/remount guards, current-role checks,403 quarantine and validated response handling. Evidence: `docs/deployment/receipt-recovery-2026-10-21.md`.
- [x] Replace incomplete receipt display with validated tenant-keyed pagination, complete saved IDs/lines, exact accepted/rejected quantities, explicit403/loading/empty/retry and responsive keyboard inspection. Evidence: `docs/deployment/receipt-history-2026-10-21.md`.
- [x] Reproduce2 generated contract failures; preserve authoritative paged Receipt/GoodsReceiptItem definitions and document branch denial. Evidence: `docs/deployment/receipt-contract-2026-10-21.md`.
- [x] Source-validate duplicate receipt GET overriding the prior branch denial; restore first-step fail-closed denial in sole route. Evidence: `docs/deployment/receipt-authority-2026-10-21.md`.

### Exact inputs and inventory recovery
- [x] Preserve raw text and bound32digits for safety stock, supplier lead and cost/MOQ/pack; retain existing numeric payload/original-snapshot contracts. Evidence: `docs/deployment/maintenance-text-2026-10-21.md`.
- [x] Reproduce6 policy coercion failures; validate raw threshold0..9e15/expiry1..720 and preserve exact versioned edit contracts. Evidence: `docs/deployment/policy-precision-2026-10-21.md`.
- [x] Reproduce3 coercion failures and preserve raw conversion text before exact integer1..1e12 serialization; reset blank stays invalid. Evidence: `docs/deployment/unit-conversion-2026-10-21.md`.
- [x] Reproduce20 raw-input rounding/bounds/blank coercion failures; preserve safety stock, supplier lead and simulation quantity/day text before numeric conversion using existing server bounds. Evidence: `docs/deployment/planning-quantities-2026-10-21.md`.
- [x] Reproduce4 draft quantity coercion/bounds failures; preserve raw saved/added line text before conversion and exact version/no-client-price PATCH contracts. Evidence: `docs/deployment/revision-quantities-2026-10-21.md`.
- [x] Reproduce21 early-coercion/bounds failures across purchasing, transfers, replenishments and receipts; validate raw integer text before conversion and retain receipt defaults/total/reason guards. Evidence: `docs/deployment/workflow-quantities-2026-10-21.md`.
- [x] Reproduce remount/uncertainty/late-denial/late-acceptance defects and preserve the same logical adjustment across navigation. Evidence: `docs/deployment/adjustment-recovery-2026-10-21.md`.
- [x] Freeze exact create/apply/cancel attempts and keys, validate returned resources, retain uncertainty, prevent remounted overlap, propagate late denial and synchronize definitive rejection. Evidence: `docs/deployment/count-recovery-2026-10-21.md`.
- [x] Validate complete server count pages and every product line; add tenant/offset paging, cancellation, safe cached-data concealment, retry/latest refresh and native keyboard disclosures. Evidence: `docs/deployment/count-history-2026-10-21.md`.
- [x] Follow up count permission snapshots: RED6, focused GREEN61, final web312/30files, presentation17/1real CSV skipped, TypeScript/ESLint/build exit0; independent source review no blockers. Evidence: `docs/deployment/count-permissions-2026-10-21.md`.
- [x] Reproduce and repair raw absolute-count precision/empty/bounds/reset behavior; preserve zero and numeric non-additive API payloads. Evidence: `docs/deployment/count-exact-input-2026-10-21.md`.

### Foundation and initial integration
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
- [x] Verify approval inbox/history, ordered policy creation and versioned revision/recall UI against real APIs; preserve separate supplier release.
- [x] Verify catalog metadata UI creation/rename/assignment, leading-zero barcodes, descriptive units, pagination and tenant/product reset against real APIs.
- [x] Verify versioned approval policy lifecycle (edit/deactivate/reactivate, optimistic version guards, snapshot preservation) and paginated branch reference select against real API/PostgreSQL.
- [x] Verify approval category and risk conditions (Migration 11, category/risk policy matching, order risk severity integration, downgrade guards, frontend controls and card badges).
- [x] Verify goods receiving with damaged and rejected stock accounting (Migration 12, goods_receipt_items with RLS, accepted vs rejected quantities, required rejection reasons, sellable balance protections, GET /receipts history, and UI inputs/history display).

### Local harness, counts and transfer integration
- [x] Preserve earlier logs; confirm previous fixtures completed their deliberate 900-second lifetime; no surviving worker/harness was terminated.
- [x] Add and verify bounded local process ownership, PID/log evidence, readiness, timeout and cleanup; manage Vite directly to avoid Playwright nested-server teardown blocking.
- [x] Reverify transfer approvals on isolated PostgreSQL through migration 14; add direct branch/category/destination-risk matching and concurrent final-approval decision/reservation tests.
- [x] Run real BFF/PostgreSQL/worker browser coverage: four real specs pass with clean command exit; the no-session spec is intentionally skipped in real-provider-fixture mode.
- [x] Verify the separate no-session browser spec (1 passed), 17 lifecycle regressions, cleanup-failure propagation and per-stage evidence; gracefully stop the run-owned PostgreSQL server without deleting fixture data.
- [x] Continue the next browser checkpoint: create and apply a physical count through UI controls, verify absolute stock and final ledger reconciliation, and preserve per-run screenshots.
- [x] Resolve the race-detector tooling gate with checksum-verified portable WinLibs GCC 14.3.0 / MinGW-w64 12.0.0 under `.local/tools/winlibs-gcc-14.3.0/mingw64`; process-local compiler variables only. Evidence: `.local/tools/winlibs-gcc-14.3.0/mingw64`, `.local/verify/20261020T161938-1476cebf/`, `20261020T162048-50dc9239/`, `20261020T162353-7d54c2ec/`.
- [x] Continue count browser acceptance: real draft cancellation and stale-apply rejection preserve server balances and immutable ledger; stale drafts remain cancellable.
- [x] Verify count permission UX and independently signed administrator/viewer/operator sessions: read-only roles, forbidden branch mutations, role revocation, terminal actions and tenant-switch form reset.
- [x] Continue transfer planning browser acceptance using actual historical sales, Python forecasts and existing planning/approval services: timed route ranks above a late supplier; constrained source projections/costs render; early arrival is flagged; excessive transfer returns 409; scenarios do not change balances/ledger.
- [x] Verify this checkpoint: full PostgreSQL race suite (96 top-level passes, two opt-in skips), separate live-worker race integration, seven real browser specs (one intentional no-session skip), web lint/typecheck/build, Go vet/build, 24 worker tests, three generator tests, 17 lifecycle tests, 13 CDK tests/build/local synth and contracts/sqlc drift. Evidence: `.local/verify/20261020T181350-8867b4a9/`, `.local/verify/20261020T180719-51a1794f/`.

### Supplier catalog and maintenance
- [x] Reuse the existing supplier/product model and purchasing service for real catalog price, MOQ and pack management; no new migration or duplicate procurement implementation.
- [x] Verify exact required integers, explicit zero prices, tenant-owned references, administrator/purchasing-manager writes, forbidden roles, scoped idempotency, audit/outbox atomicity and existing purchase price snapshots in PostgreSQL.
- [x] Verify persisted terms and real PO pricing, changed MOQ/pack enforcement, signed viewer/manager sessions, tenant/supplier draft isolation, pending-save locks and mobile containment. Evidence: `.local/verify/20261020T184738-98af8559/`.
- [x] Verify 99 top-level Go/PostgreSQL race tests (two intentional opt-in skips; live-worker test passes separately), 80 frontend tests, three contract-generator regressions, lint/typecheck/build, Go vet/build and sqlc/contracts drift. Evidence: `.local/verify/20261020T184655-97d31ffa/`.
- [x] Add tenant-scoped supplier detail reads and name/lead-time updates using existing catalog permissions, RLS, idempotency and atomic audit/outbox.
- [x] Verify administrator/purchasing-manager writes, forbidden roles and foreign tenants, exact bounded lead times including zero, idempotent replay, stale/competing edits, unchanged saved PO supplier snapshots and updated new purchase drafts.
- [x] Verify real browser edit/reload persistence, stale-draft retention and explicit latest-detail reload, signed viewer denial, unchanged inventory and the open editor at 390px. Evidence: `.local/verify/20261020T190659-ef3b898c/`.
- [x] Verify full PostgreSQL race suite (102 top-level passes, two intentional opt-in skips), 85 web tests in 16 files, four contract regressions, web lint/typecheck/build, Go vet/build, contracts/sqlc drift. Evidence: `.local/verify/20261020T190511-9f75d407/`.

### Product maintenance
- [x] Reuse existing products/catalog permissions for tenant-scoped detail reads and guarded SKU/name/safety-stock edits.
- [x] Verify explicit bounded integer safety stock, Unicode input limits, tenant/read/write roles, replay/audit/outbox, stale/competing edits and current planning's use of updated safety stock. Evidence: `.local/verify/20261020T193521-af8e9721/`.
- [x] Verify actual product search, edit/reload persistence, retained conflict drafts, explicit reload, selection outside renamed search results, tenant reset and open-editor 390px layout through eight real browser specs plus separate live-worker race integration (`.local/verify/20261020T193413-31eb0207/`); one intentional no-session skip. Evidence: `.local/verify/20261020T193413-31eb0207/`.
- [x] Verify 93 frontend tests in 17 files, five contract regressions, lint/typecheck/build, Go vet/build and contracts/sqlc drift.

### CSV review and bounded UI verification
- [x] Reuse the existing `/sales/import` endpoint: strict opt-in local CSV parsing, four distinct mapped columns, exact integer quantities including explicit zero, real UTC dates, duplicate source detection, bounded row/column/byte validation and row-specific quality reporting.
- [x] Implement role-gated, tenant-reset import workspace, paginated review of all valid rows, stale file-read isolation, serialized JSON-size checks, pending/error/result states and server-reported reconciliation counts.
- [x] Independently review and fix oversized JSON payload and inaccessible review-tail findings using red/green regression tests.
- [x] Verify desktop/mobile presentation through actual Chromium with intercepted API responses; final UI-only command runs login and CSV specs, with the real signed-session/PostgreSQL CSV test explicitly skipped. Evidence: `docs/deployment/csv-import-ui-2026-10-20.md`.
- [x] Recheck Go vet/build, sqlc and contract drift without running newly blocked Go executables.

### Other recorded local evidence

| Scope | Recorded status / limit | Evidence |
| --- | --- | --- |
| Exact adjustments | Local implementation; live permissions, frozen key/body and uncertain same-key retries, not real stock/branch/replay acceptance. | `docs/deployment/inventory-adjustments-2026-10-21.md` |
| Balance display | Local implementation; saved identities, server quantities and corrected paging/availability; added real backend regressions remain unexecuted. | `docs/deployment/inventory-balances-2026-10-20.md` |
| Movement ledger | Local implementation; saved provenance/exact signed quantities; no inferred documents, balance calculation, export or new mutation. | `docs/deployment/inventory-ledger-2026-10-20.md` |
| Audit browsing | Local implementation; saved actor/action/path/time/ID and tenant paging; no new writer, export or inferred before/after values. | `docs/deployment/audit-trail-2026-10-20.md` |
| Read-only account settings | Local implementation; selected persisted membership only; prior-subject cache leak fixed without profile/permission mutations; formal security gates remain pending. | `docs/deployment/account-settings-2026-10-20.md` |
| Saved import history | Local implementation; tenant/ownership validation, local paging and invalidation; restricted branches remain 403; no invented lifecycle/duplicate counts. | `docs/deployment/import-history-2026-10-20.md` |
| Offline forecast tool | COMPLETED_LOCAL for tool only, not phase 6; strict validation, original-byte hash, declared/unverified provenance and real model output; exclusive publication preserves files; no DB/network access or real-world accuracy claim. | `docs/deployment/offline-evaluation-2026-10-20.md`; `.local/verify/20261020T225259-20702d8a/` |
| CSV encoding | Locally verified bounded bytes/fatal UTF-8, BOM/Thai identifiers and malformed-file recovery; native Excel and backend acceptance remain open. | `docs/deployment/csv-encoding-2026-10-20.md` |
| Worker boundaries | Locally verified calendar-horizon validation and safe 401 for non-ASCII authorization rather than a disconnect. | `docs/deployment/worker-boundaries-2026-10-20.md` |
| Chart delivery | Locally verified optional Recharts loading only for supplied history with disclosure/module-failure fallback; real historical analytics remain open. | `docs/deployment/chart-bundle-2026-10-20.md` |
| Route delivery | Locally verified lazy routes preserve SessionGate/Shell/navigation/sign-out and stale-resolution recovery; no runtime performance claim. | `docs/deployment/route-bundle-2026-10-20.md` |
| Forecast fixtures | Opt-in generator v1.2 intermittent-weekly/final-28-day promotion scenarios, unchanged baseline/reference CSVs, canonical dates and real model integration locally verified; no operational DB import. | `docs/deployment/forecast-fixtures-2026-10-20.md` |
| SKU/barcode references | Locally verified complete bounded tenant indexes, exact matching, original-code/UUID review and stale-read isolation; real CSV replay remains unexecuted. | `docs/deployment/import-references-2026-10-20.md` |
| Cross-service baseline | Historical evidence only; preserve failures, skips and unresolved gates. The 2026-10-19 npm audit is historical, not a current supply-chain safety guarantee. | `docs/deployment/verification-2026-10-20.md` |
| CSV backend regressions | Pending execution in an approved environment, not accepted by frontend presentation checks. | `docs/deployment/csv-import-regressions-2026-10-20.md` |
| Ubuntu execution preparation | Manual-only workflow prepared; approvals and CI secret provisioning remain pending. | `docs/deployment/ubuntu-race-postgres.md` |
| Host execution diagnosis | Smart App Control identified; administrator review request remains unsent; no bypass or alternate environment authorized. | `docs/deployment/windows-application-control-review-2026-10-20.md` |
