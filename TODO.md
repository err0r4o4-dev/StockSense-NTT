# StockSense delivery roadmap

- [x] Suppress the routine reconnecting banner while preserving automatic live-data recovery and access-recovery controls; regression failed before the fix, realtime tests 27/27 and full web tests 1,554/1,554 pass, typecheck/lint and scoped diff check pass. No browser or deployed verification.

Scope: supplied StockSense specification (2026-10-19). **Production NOT READY; staging Foundation/Bootstrap/Application and frontend deployed. Public API/auth-denial, static delivery and private-worker boundary checks pass; signed-session business acceptance remains open.** Preserve the user-owned absent root readme.md and all existing evidence.

Statuses: [ ] pending; [/] in progress; [x] verified within the stated scope; [?] blocked with a stated resume condition. Phase statuses are unchanged; historical local verification does not satisfy newer runtime gates. Before COMPLETED_LOCAL, every phase requires working critical actions, tests, relevant PostgreSQL integration, UI states, contracts and documentation.

## Open delivery work

### Forecast product filter
- [x] Add an immediate product filter to forecast history with server pagination, clear/reset and tenant/branch scope preserved. RED→GREEN web/API regressions, focused web 7/7, full web 1,555/1,555, PostgreSQL 2/2, Chromium EN/TH desktop/mobile 4/4, typecheck/lint/build/contracts and task diff pass. Evidence: `.local/verify/forecast-product-filter/verification.md`. Browser APIs intercepted; no deployment or live signed-session acceptance. Initial managed Playwright server teardown timed out after all cases passed; task-owned server rerun exits successfully.

### Forecast request 422 diagnosis
- [x] Expose the three approved forecast data-validation reasons in EN/TH while concealing arbitrary server diagnostics. RED reproduced 3 failures; `npm run test --workspace @stocksense/web -- src/i18n/messages.test.tsx src/features/action-workspaces.test.tsx src/features/forecast-history.test.tsx` passes 26/26; `npm run typecheck`, `npm run lint`, `npm run build` and scoped `git diff --check` pass (existing bundle-size warning). No deployment or live forecast acceptance.
- [?] Identify the reported live request's exact cause and verify successful forecasting: requires its Network response JSON (`error.code` and `error.message`) and submitted branch/product IDs; no active authenticated browser is available. Preserve freshness/completeness checks and do not fabricate sales.

### Requested latest staging deployment
- [x] Prepare frontend/API artifacts from committed source `4ba0ca93faf5de44bd43b80a32511b93ae3219f9`; web 1,546/1,546, Chromium 8/8, lint/typecheck/build/contracts, publisher/bundle checks, Go vet and full PostgreSQL race suite pass. Existing snapshot and prior API artifact are identified; migrations are unchanged from the prior release. Evidence: `.local/deploy-latest-20261025/`.
- [x] Publish latest frontend/API `e2087fb` to existing AWS staging account `163362228763`, region `ap-southeast-1`. API change set changed only Lambda code/integration, initial package failure was recovered by adding the existing RDS CA bundle, readiness and auth smoke pass 13/13, and frontend publisher verifies 38 objects, SPA deep link and anonymous API/S3 denial. CloudFront source header matches `e2087fb`; worker remains healthy revision 3. Signed-user business acceptance remains open; no retail imports or operational-data changes were performed. Evidence: `.local/deploy-latest-20261025/`.

### Synthetic video demonstration pack
- [x] Expand the demo organization with 10 products, five categories and 1,080 sales observations; live readback verifies 13 products and 1,404 total observations, zero duplicates, unchanged stock and draft documents. Evidence: `docs/demo/expansion-2026-10-25.md`.
- [x] Implement and locally verify server-owned dashboard product rankings, branch sales and category shares; PostgreSQL scope/zero/top-ten tests, isolated release web suite 1,547/1,547, Chromium 8/8, lint/typecheck/build/contracts and Go vet pass. Prepare isolated frontend/API artifacts and source hashes; preserve unrelated concurrent edits. Evidence: `docs/demo/expansion-2026-10-25.md`.
- [?] Publish the prepared dashboard frontend/API artifacts to existing AWS staging and verify signed-user aggregate rendering; requires deployment approval per `AGENTS.md`. Exact source, artifact hashes and destination: `docs/demo/expansion-2026-10-25.md`.
- [x] Import the authorized synthetic pack into a separate `StockSense Video Demo THB` organization through normal signed application routes; reconcile saved catalog, baseline stock, 324 observations and available forecasts after reload. Do not modify observed retailer organizations or auto-approve operational documents. Evidence: `docs/demo/live-import-2026-10-25.md`, `.local/demo-web-import-20261025/verification.json`.
- [x] Prepare isolated synthetic video master data, 324 sales rows (six 54-day series), baseline stock and purchase/transfer/replenishment/count scenarios in `docs/demo/stocksense-demo-pack`; existing observed retail data and application source preserved.
- [x] Run the actual local worker on all six series; validate both 162-row files through the actual web parser, reconcile scenario arithmetic and package the Thai setup/workflow/video guides. ZIP: 34 files, all manifest hashes and ZIP CRC verified. Commands, initial draft corrections and unrun Cognito/API/database/AWS acceptance: `docs/demo/stocksense-demo-pack/verification.th.md`. No live imports or business mutations.

### Table column alignment
- [x] Center table headers and cells from column two onward across the workspace, preserving first-column alignment and dialog text. Chromium intercepted EN/TH desktop/mobile route checks pass 128/128 (60 tables, 552 non-first-column cells); `npm run build` and task whitespace review pass. Evidence: `.local/verify/table-alignment/after.json`. Full web unit suite and live integrations were not run; the existing bundle-size warning remains.

### Stock notification message cards
- [x] Simplify the bell panel to text notifications in red critical / amber warning boxes; scoped reads, evaluation recovery, exact risk links and access concealment pass focused regressions (29/29 with shell coverage).
- [x] Verify EN/TH desktop/mobile Chromium presentation (2/2), lint/typecheck/build and final task diff. Intercepted APIs only; full web suite and live Cognito/PostgreSQL acceptance not run. Evidence: `.local/verify/stock-alert-message-cards/verification.md`. Existing bundle warning and design-detector advisories retained; initial managed-server teardown timed out after both browser cases passed, then a task-owned server run completed successfully.

### Shared pagination standard
- [x] Standardize all collection pagers with previous/next actions, a centered localized page number and consistent desktop/mobile layout; preserve paging bounds, drafts and recovery.
- [x] Verify RED→GREEN localization, focused 141/141, full web 1,545/1,545, Chromium EN/TH at 320/768/1440px 6/6, lint/typecheck/build and task diff. Evidence: `.local/verify/shared-pagination/verification.md`. Intercepted browser presentation only; no deployment or live Cognito/PostgreSQL checks. Existing bundle-size warning remains.

### Approved AWS integration activation
- [x] Prepare rollback evidence and enable Bedrock on the existing private ECS worker with scoped IAM, verified image/model/pricing and bounded live inference; preserve auth, database isolation and the image security gate. Exact image `sha256:906da0f507f03ed49a4e4ea72219e920b752b53ebc921fd1ba64dd838aa86793` passed ECR scan (COMPLETE, no findings), `pip check`, and worker 80/80 tests; task revision 3 is HEALTHY and Bedrock live explanation passed with observed historical input. Evidence: `.local/aws-activation-20261025/verification.json`.
- [x] Connect CloudWatch alarms to a private SNS topic with account/source alarm restrictions; all three alarms have ALARM/OK actions and are OK. No subscription was created because no recipient was designated; topic ARN is in the verification evidence.
- [?] Verify deployed connectivity and available signed-user workflows; direct API/Lambda/RDS/worker readiness, anonymous auth boundaries and private observed-data forecast → Bedrock explanation passed without database writes. Resume signed sales/import/tenant acceptance only with a current Cognito session, designated organization and authorized operational data; local development remains pointed at loopback services because RDS is private and must not be exposed.

### Coordinated release preparation
- [x] Verify an isolated snapshot of the current web/API/worker/contracts through migration 19; web 1,540/1,540, worker 80/80, scripts 98/98, Go race suite PASS, infra 38/38 + synth PASS, fresh/upgrade SQL PASS, and rollback evidence regression PASS. Evidence: `docs/deployment/release-readiness-2026-10-25-v2.md` and `.local/release-readiness-20261025-v1/`.
- [ ] Prepare the staging release/recovery checklist from measured results; preserve the deployed worker while its image gate is unresolved. No automatic operational import.
- [?] Live staging release needs a reviewed committed source on develop, verified recovery point and authorized migration/runtime execution. AWS session and designated signed-user organization/identities remain unresolved; finish all independent local checks first.

### Sales import quantity units
- [x] Reproduce the internal-unit UX defect; accept exact product-unit quantities, preserve legacy thousandths files and show product units in review without changing the API contract. Focused import regressions pass 128/128 after RED.
- [x] Verify exact bounds, review invalidation and retained requests; Chromium EN/TH desktop/mobile quantity/recovery checks pass 6/6, lint/typecheck/build and task diff review pass. Evidence: `.local/verify/sales-import-quantity-units/verification.md`. No live Cognito/PostgreSQL acceptance.
- [?] Workspace-wide acceptance remains open: latest full web run passes 1,528 with one transfer-card test failure; four older import/history browser cases encounter the unsaved-navigation dialog after successful import. Resume after those concurrent approval/dialog changes are resolved; exact failures and logs are in the evidence above.

### Dashboard reference design
- [x] Match the supplied mint dashboard composition with five summary cards, sales/category panels and three lower panels; preserve server metrics, organization isolation and explicit unavailable data. EN/TH desktop/mobile presentation verified.
- [x] Verify focused regressions 16/16, Chromium presentation 9/9, bundle graph 3/3, scoped TypeScript/ESLint and final task diff. CSV export preserves supplied integers; chart code remains optional. Evidence: `.local/verify/dashboard-reference/verification.md` and screenshots in that directory; intercepted fixtures only.
- [x] Connect dashboard sales totals and daily series to tenant-scoped persisted `sales_records`; remove the public demo route and keep unavailable metrics explicit. Focused web/API unit checks and OpenAPI generation pass; live PostgreSQL/deployment checks remain pending.
- [?] Workspace-wide acceptance: latest `npm test` has 31 failures across seven non-dashboard files; root lint/typecheck/build also fail in concurrent approval/import/forecast work. Resume after those changes stabilize and their checks pass; exact files and logs are recorded in the evidence above. No live Cognito/PostgreSQL acceptance was run.

### Live search phase one
- [x] Apply 350 ms text search and immediate committed filters to products, suppliers, supplier terms, storage locations, movements and count history; preserve draft/tenant/pagination behavior. Plan: `docs/superpowers/plans/2026-10-25-live-search-phase-one.md`.
- [x] Verify full web suite 1,454/1,454, EN/TH desktop/mobile Chromium 24/24, lint/typecheck/build and task diff. Intercepted APIs only; real Cognito/PostgreSQL/load checks were not run. Evidence: `docs/workflows/live-search.md` and `.local/verify/live-search-phase-one/`.

### Organization dialog positioning
- [x] Remove three legacy organization popover CSS rules after reproducing the off-screen modal; `organization-dialog.spec.ts` Chromium EN/TH desktop/mobile 4/4 verifies centered layout, visible footer, initial focus, Escape and focus restoration. `npm run lint`, `npm run typecheck`, `npm run build` and task diff check pass; build retains the large-chunk warning. Intercepted presentation only; no deployment or real organization creation.
- [x] Resolve concurrent web test failures recorded during organization-dialog work: live-search phase one now passes `npm test` 1,454/1,454, including history/location/catalog/supplier-search cases; the earlier approvals option expectation was corrected outside this task. Evidence: `.local/verify/live-search-phase-one/unit.log`.

### Inventory live search
- [x] Add 350 ms debounced stock search, immediate branch/location/sort filters, Enter-to-search and clear/reset cancellation; preserve validation, tenant isolation and server pagination. Focused regressions pass 34/34 after verified RED.
- [x] Verify full web regressions 1,430/1,430, EN/TH Chromium desktop/mobile 10/10, lint/typecheck/build and task diff. Initial 12 location-creation failures also reproduced without live search; concurrent reference-cache fixes are present in the passing recorded run. Task whitespace check passes; workspace-wide check reports unrelated trailing whitespace. Intercepted APIs only; real Cognito/PostgreSQL/load testing was not run. Evidence: `docs/workflows/inventory-balances.md` and `.local/verify/inventory-live-search/`.

### Workspace layout and action standards
- [x] Add shared page-action placement and semantic buttons; preserve mounted drafts, current permissions and uncertain-request recovery.
- [x] Apply consistent page actions across all task routes, compact supported search/filter tools and remove repeated catalog lookup through selected-record details.
- [/] Verify affected/full web tests, EN/TH desktop/mobile browser coverage, build/lint/typecheck, bundle/contracts and independent review; record scope and skipped integrations in `docs/ux/workspace-standards.md`.

### System-wide live data
- [x] Audit every navigation route and its action dialogs in EN/TH desktop/mobile; verify revision-driven reads, populated states and absence of routine refresh controls while preserving explicit recovery. Chromium route matrix: 128/128 (32 routes × EN/TH × 1440/390), with no routine refresh controls, no unexpected writes or page errors. Evidence: `.local/realtime-all-routes-final.log` and `apps/web/e2e/realtime-routes.spec.ts`.
- [x] Remove remaining routine category, dispatch, purchase-order and import-reference refresh controls, including before organization selection. RED→GREEN provider/browser regressions verify the actual controls and automatic category updates. Web 1,400/1,400; focused 148/148; Chromium 8/8; typecheck/lint/build pass. Explicit error/permission/conflict recovery remains available. Evidence: `docs/workflows/realtime.md` and `.local/realtime-controls-*`.
- [x] Add transactional audience revisions, authenticated SSE and explicit JSON fallback for buffered Lambda delivery. Disposable PostgreSQL application suite: 107 passed, one opt-in worker skip; commit/rollback/replay and tenant/branch/scope regressions pass.
- [x] Connect workspace server reads to batched updates, reconnect/resume, stable paging and protected drafts/attempts; reduce routine refresh controls. Native dialog state survives temporary scope concealment through a suspended boundary.
- [x] Verify web tests 1,399/1,399, lint/typecheck/build, five EN/TH desktop/mobile Chromium fixtures, contract drift, bundle 3/3, Go vet/build, available Go package regressions and independent review. Latest auth/e2e executables remain blocked by Windows Application Control; worker, race and deployed signed-session acceptance remain open. Evidence/limits: `docs/workflows/realtime.md`. No deployment or operational migration.

### System-wide readable data tables
- [x] Add shared compact dates, readable identities/references and read-only detail dialogs with full-value copy; preserve exact quantities and accessible table semantics. RED→GREEN coverage verifies no network request or mutation when details open.
- [x] Apply the table pattern to movement/audit/import history, catalog/locations/terms, counts/receipts/document lines and intelligence tables; preserve permissions, filters and paging.
- [x] Verify web tests 1,369/1,369 across 85 files, focused table/history tests 83/83, lint, typecheck, build, bundle 3/3, contract drift and diff checks. Action-dialog Chromium 80/80 remains green. The existing operational UX browser matrix is 9/10 because one stale test attempts to click the shell account menu behind a native modal; see `docs/ux/data-tables.md`. No deployment or database changes.

### System-wide action dialogs
- [x] Build the shared centered native dialog, dirty/pending/uncertain protection, sticky actions and dropdown integration; migrate organization and catalog/location creation launchers. Keyboard/focus, discard, async validation and immutable retry regressions pass.
- [x] Migrate catalog, workflow/inventory, approvals/policies, import and forecast action forms; retain page tables/search/filtering, direct URLs, permissions and original mutation recovery, including after refreshed record versions.
- [x] Verify full web tests 1,364/1,364 across 84 files, lint, typecheck, build, bundle 3/3, contract drift and diff checks; EN/TH Chromium 80/80 and independent source review pass. Browser uses intercepted APIs; signed-session/PostgreSQL acceptance was not run. Existing bundle-size and test-harness warnings remain. Evidence: `docs/ux/action-dialogs.md`; plan: `docs/superpowers/plans/2026-10-25-system-action-dialogs.md`. No deployment or database changes.

### Real retail dataset preparation
- [x] Import real historical Favorita into the signed StockSense web app: create isolated Favorita Historical/Store 1/3 exact source SKUs, validate all 4,366 source observations and submit through the actual reviewed UI. HTTP 200 inserted 4,366/duplicates 0; persisted committed counts and all 3 products remain visible after reload; stock/movements stay 0. Preflight regressions 21/21 PASS. Evidence: `docs/data/retail-live-import-2026-10-25.md` and `.local/datasets/live-import-20261025-v1/`.
- [/] Execute and reconcile the full 185,148,900-observation retail import. Recovery snapshot is available; RDS is `db.m7g.large` / 150 GiB. Private task `87b4dc44fbd64fa684d83f051e65686f` (definition revision 7, reviewed digest `d7c429aeefdd44506c1f0e93034b41f1bf6baf97a567e8a11914c227374b7421`, ECR scan COMPLETE/no findings) is importing Favorita, then M5 and UCI. PostgreSQL regression covers restricted provisioning/replay and atomic COPY/RLS/conflict/rollback. Finish all source checkpoints, exact persisted row/catalog/branch/date reconciliation and stock/movement verification. Evidence: `.local/retail-bulk/active-task.txt`, CloudWatch stream `retail-import/retail-import/87b4dc44fbd64fa684d83f051e65686f`.
- [x] Prepare deterministic offline import preflight for all three real sources: reconcile 46,318 sales files / 185,148,900 manifest observations and all local artifact sizes; validate 12,000 real sample rows and deterministic reruns. Focused 21/21 and full scripts 98/98 PASS; no network/API/database writes by the CLI. Guide: `docs/data/retail-import-preflight.md`; outputs/evidence: `.local/datasets/import-preflight-v1/`.
- [x] Refresh read-only S3 verification after AWS session renewal. Default AWS credentials resolve to account `163362228763`; all three prepared prefixes and manifest hashes match the local immutable manifests (46,338 objects / 38,678,895,539 bytes in the prior full verification).
- [/] Reconcile source-separated saved references: Favorita catalog/branches are provisioned in the existing authorized organization; M5 and UCI provisioning follows within the active private task. Preserve source organization/currency separation and the original Favorita branch/product identities.
- [x] Fix the silent sales Review presentation: focus and reveal validation/review headings inside the scrolling dialog. RED→GREEN focus regressions, focused import/parser/recovery 94/94 and EN/TH desktop/mobile Chromium 4/4 with 4,000 SKU rows PASS; no import requests. Build/lint PASS. Latest full web run: 1,528 PASS / 1 FAIL (`transfer-approvals.test.tsx`, Central Warehouse display); full import-history browser scenario also has an unrelated stale full-UUID expectation. Evidence: `.local/verify/sales-review-focus/verification.md`. No deployment or operational API/database writes.
- [x] Make the offline Favorita preview show 12 actual CSV rows immediately and keep all 4,366 observations expanded; preserve the immutable v1 report. Static HTML checks verify no collapsed/hidden sections, all source IDs retained, local links and zero scripts/API requests. Output `.local/datasets/favorita-offline-preview-visible-v2/preview.html`; evidence `visibility-verification.json`. This is a report visibility fix, not a StockSense database import.
- [x] Resolve real Favorita original-store-1 and products 105574/105575/105857 using the actual signed Cognito session and saved API IDs. Generate an exact-hash preview, then import the 4,366 observations under the user's subsequent real-data request. The normal Playwright UI path, committed history and catalog visibility are verified; see `docs/data/retail-live-import-2026-10-25.md`.
- [x] Produce a no-browser Favorita offline preview from the immutable S3-readback CSVs: actual web parser, hashes, source-ID recomputation and independent Python reconciliation PASS for all 4,366 observations / 3 SKUs / 30,672.000 source units. SKU/monthly totals, gaps/contiguous coverage, all-row HTML, evidence hashes, deterministic rerun and documentation links/diff checks PASS. Output `.local/datasets/favorita-offline-preview-v1/`; evidence `verification.json`; guide `docs/data/favorita-offline-preview.md`. No API requests, saved UUIDs, import or new model run; prior AI predictions reconciled only.
- [x] Download official UCI archive and source/license metadata; preserve raw SHA-256/CRC evidence outside Git. Process all 1,067,371 rows into 531,048 daily observations, 4,877 SKUs and 133 bounded CSVs. Final: `.local/datasets/uci/prepared-v3/`.
- [x] Implement source-isolated streaming M5/Favorita/UCI adapters and local worker evaluation; fixture regressions cover Decimal precision, returns, duplicates, price joins, gaps, file bounds and immutable reuse. Full scripts suite 73/73 and worker 80/80 pass.
- [x] Validate all UCI files with the actual web CSV parser; exact SKU and global source-ID checks pass, estimated request maximum 934,611 bytes. Actual fallback outer holdouts and explicitly synthetic planning scenarios: `.local/datasets/uci/evaluation-v2/`.
- [x] Document source terms, measured profiles, field mappings, safe local-only preview and runnable authenticated commands: `docs/data/retail-datasets.md` and `docs/data/retail-datasets-validation.json`. No operational import or database mutation.
- [x] Verify the user's Kaggle login with official CLI 2.2.5: authenticated file lists succeed for M5 (5 files) and Favorita (8 files); preserve metadata/hash evidence in `.local/datasets/kaggle-access-20261024T205608Z/`. No credentials displayed or copied.
- [x] Download, extract, profile and validate real M5: official archive and member hashes/CRC, 59,181,090 observations, 3,049 SKUs, 10 stores, 14,800 bounded CSVs and no inferred dates. Output: `.local/datasets/m5/prepared-v1/`.
- [x] Validate all M5 generated files with the actual web CSV parser using a disk-backed source-ID index; 14,800/14,800 files and 59,181,090/59,181,090 observations pass. Evidence: `.local/datasets/m5/parser-validation.json`.
- [x] Download/extract and profile all Favorita training rows: 125,497,040 rows, 4,036 observed products, 54 source stores; archive/member hashes, full source-ID/daily-key checks and 7,795 separated returns PASS. Prepare explicit store-1 subset: 18,259 observations, 18 products, five actual-parser-validated CSVs. Evidence `.local/datasets/favorita/preparation-provenance-v1.json`.
- [x] Export and validate full Favorita: 125,497,040 input rows reconcile to 125,436,762 observations, 7,795 separated returns and 52,483 exact-precision exclusions; 4,036 products/54 stores/31,385 CSVs. Actual parser, exact global IDs, raw rehash and all return row references PASS; 20 focused regressions PASS. Output `.local/datasets/favorita/prepared-full-v1/`; provenance `full-completion-v1.json`. No operational import.
- [x] Measure actual worker LightGBM versus seasonal-naive on three complete M5 series with a separate seven-day chronological holdout. Results: `.local/datasets/m5/evaluation-v1/report.json`.
- [x] Measure actual worker on three eligible real Favorita subset series, with 279/138/54 training days and separate seven-day holdouts; selected models LightGBM/seasonal-naive/seasonal-naive. Evidence `.local/datasets/favorita/evaluation-subset-v1/report.json`. UCI LightGBM remains SKIP due insufficient contiguous history; no dates filled or shifted.
- [x] Prepare and verify private S3 dataset delivery for the five-object Favorita demo. Local dry-run PASS (`scripts/retail-datasets-s3.ps1 -Dataset demo`, 5 files, 452,469 bytes); dedicated bucket `stocksense-retail-datasets-163362228763-ap-southeast-1` has Block Public Access, BucketOwnerEnforced, SSE-S3, Versioning and one-day multipart-abort lifecycle; all five objects pass byte/SHA-256/SSE checks and anonymous access returns 403. Evidence `.local/datasets/s3-demo-verification-20261025.json`.
- [x] Upload prepared Favorita full output to the same private bucket with four resumable store workers plus a root metadata worker. Local and S3 inventory match at 31,394 files / 23,811,176,641 bytes; representative catalog checksum and source manifest evidence are recorded in `.local/datasets/s3-prepared-verification-20261025.json`. Two abandoned multipart attempts are covered by the one-day abort lifecycle. Raw archives and StockSense operational imports remain excluded.
- [x] Upload prepared UCI and M5 outputs to isolated prefixes and compare final inventories. UCI matches 137 files / 169,916,601 bytes; M5 matches 14,807 files / 14,697,802,297 bytes. No raw archive was uploaded.
- [x] Verify all 46,338 S3 prepared objects against immutable local artifact hashes, bytes, saved versions and encryption, including five multipart composite SHA-256 values. Evidence `.local/datasets/s3-artifacts-verified-20261025.json` is also stored immutably under the private provenance prefix. Read-back demo passes the actual web parser (4,366 rows); three actual Favorita worker replays reproduce prior errors. Retail 12/12 and S3 integrity 4/4 regressions pass; demo rerun verifies five objects with zero uploads. Examples, commands and current $0.90/month prepared-storage estimate: `docs/data/retail-s3-demo.md`. No operational import.

### Submission readiness: deployed AI and signed workflow
- [x] Verify committed source `c49a0eb` independently of in-progress workspace edits: web 1,372/1,372, AI 80/80, lint/typecheck/build and bundle 3/3 pass. Archive-only CRLF contract failure was traced to checkout line endings; regenerated artifacts match committed bytes and check passes. Evidence: `docs/deployment/submission-readiness-2026-10-25.md`.
- [x] Verify the live staging frontend/API/login boundary and deployed worker/version: anonymous smoke 13/13; frontend `d4bc7a3`, Lambda Active, worker 1/1 HEALTHY. User completed interactive sign-in in ephemeral Playwright session `stocksense-submit-20261025`; authenticated `/me` and `/organizations` return 200, but the account has 0 memberships/organizations. No signed forecast or business transaction is claimed.
- [?] Complete sales → forecast → risks/recommendations acceptance using authorized current history. The user's later request now has Favorita Historical/Store 1/3 SKUs and 4,366 committed observations, verified after signed page reload (`docs/data/retail-live-import-2026-10-25.md`). Historical 2013–2017 dates do not satisfy the current forecast freshness gate; needs genuine contiguous current history or a separately designed historical-evaluation path. Token refresh/logout and restricted-identity tests remain open.
- [?] Coordinate latest frontend/API rollout and upgraded worker activation: newer inventory filters need the matching API, schema compatibility must be reviewed, and worker replacement must pass the existing vulnerability gate. Preserve current deployment and uncommitted work.

### Remove plan simulations and generated demonstration data
- [x] Remove simulation navigation, UI, API and published contracts; legacy bookmarks redirect to the dashboard and the retired API returns 404. Forecasts, risks and recommendations remain available. Chromium presentation checks pass 5/5 across EN/TH and 320/390/1440px with intercepted APIs, including exact catalog inputs at 390/1280px.
- [x] Remove the standalone data generator and its CI/runtime-test dependencies; retain forecast scenario coverage with test-local inputs. Worker `pytest -q --tb=short` passes 80/80 using workspace-local cache/temp directories; source scans find no remaining generator dependencies.
- [x] Update current operational documentation and review the final diff; preserve existing database records and historical verification reports. Web `npm test` 1,341/1,341, `npm run lint`, `npm run typecheck`, `npm run build`; API `go test ./...` 62 passed/114 skipped and `go vet ./...`; `node scripts/generate-contracts.mjs --check`, contract source tests, verifier unittest 38/38, bundle tests 3/3 and `git diff --check` pass. PostgreSQL/real-worker/signed-session acceptance was not run; existing bundle-size and design-detector advisories remain. Local changes only, no deployment or database changes.

### StockSense dropdowns
- [x] Build the shared native-form-compatible dropdown; verify preview/commit/cancel, search of loaded choices, disabled/re-enabled options, controlled validation, refs, RHF reset and unsaved-change detection.
- [x] Migrate all 22 production select sites across 16 files; translate organization roles separately and preserve reference permissions/paging. Independent source review found no defects.
- [x] Verify full web regressions including dropdown draft protection: `npm test` 1,372/1,372 across 82 files; `npm run typecheck`, `npm run lint`, `npm run build`, `git diff --check` pass. Chromium presentation/search 12/12 passes at 320–1920px in EN/TH, including synthesized touch and reduced motion. Browser fixtures only; existing bundle-size/design advisories remain. Evidence: `docs/ux/dropdowns.md`.

### Workspace search overlap
- [x] Fix the desktop header stacking boundary so the sidebar cannot cover search results. Verified RED before the CSS fix; `node .local/verify/search-stacking/run.cjs` passes 7 Chromium tests across 320–1920px in EN/TH, including pointer coverage, keyboard navigation and mobile drawer behavior (intercepted API fixtures only). `npm test` 1,358/1,358, `npm run lint`, `npm run build` and `git diff --check` pass; existing bundle-size/design advisories remain.

### Forecast model upgrade and Nova 2 Lite
- [x] Add chronological rolling-origin model selection with explicit data provenance and no future leakage. The worker now compares seasonal-naive and LightGBM across up to three recent seven-day origins before refitting the winner.
- [x] Prepare metadata-verified Nova 2 Lite configuration while preserving grounded facts, disabled defaults, pricing and regional-policy gates.
- [x] Verify the worker regression suite in an isolated network-disabled container; local Chronos-2 inference was not run because model weights/runtime are not installed. Evidence: `docs/deployment/forecast-model-upgrade-2026-10-24.md`.
- [?] Run a Chronos-2 versus LightGBM benchmark and consider activation; requires an approved model-weight/runtime path plus authorized representative product-location sales history.

### Professional operational UX
- [x] Apply the approved EN/TH copy, semantic action/status colors, readable responsive tables and document progress; preserve existing operational safeguards. Long field-help copy now uses concise purpose text with expandable operational details. Full web suite 1,357/1,357, lint, typecheck, build and browser presentation checks pass.
- [x] Add server-wide inventory search/filter/sort with exact display units and persisted names; verify tenant/branch scope, pagination, stale responses and contracts. Inventory regressions and contract source checks pass; authenticated Go/PostgreSQL runtime remains under the existing host Application Control limitation.
- [x] Verify focused/full web checks, available API checks, EN/TH desktop/mobile browser behavior and independent review. `node .local/verify/operational-ux/browser.cjs` 10/10, `node --test scripts/test_inventory_read_contract.mjs` 4/4, `node scripts/generate-contracts.mjs --check`, `git diff --check`; plan: `docs/superpowers/plans/2026-10-24-operational-ux.md`.

### Remember submenu choices
- [x] Open every submenu by default and persist each group's latest explicit choice in versioned browser storage, including closed active groups after navigation/reload. Verified RED first; `npm test` 1,340/1,340, `npm run lint`, `npm run build` and diff review pass. `node .local/verify/submenu-memory/run.cjs` passes 3 Chromium reload/keyboard/EN-TH checks at 1440/390/320px with intercepted identity/API fixtures. Two existing search tests initially had ambiguous links with expanded navigation; scoped them to search results without weakening assertions. Existing bundle-size warning remains; real authentication/database acceptance was not run for this browser-only preference.

### Consistent creation actions
- [x] Replace product/supplier/branch/location creation disclosures with emerald plus buttons beside page headings and retained inline forms. Verified RED first, focused 105/105, full web 1,330/1,330, lint/build and bundle 3/3; Chromium checks pass for 32 EN/TH route/viewport combinations (1440/768/390/320px), keyboard/focus, retained drafts and no accidental writes. Full-suite 20s invocation timed out; 180s rerun passed in 39s. Existing bundle/design warnings remain; browser identity/API fixtures only, no real authentication/database-write acceptance. Browser command: `node .local/verify/task-creation/verify.cjs`.

### AWS staging backend artifact delivery
- [x] Add and install a manual, exact-source GitHub preparation workflow for API/worker/migration artifacts; isolated OIDC publisher cannot deploy runtime or execute migrations. Publisher 8/8, infra 38/38, typecheck, strict synth/diff and independent review pass; IAM-only stack CREATE_COMPLETE and actual trust/policy verified. Worker run 40108136485 passes 79 tests, then correctly records REJECTED on HIGH=3; GitHub/S3 result bytes match. Existing 4 stacks unchanged; public deployed-source check 19/19. Evidence: `docs/deployment/github-staging-backend-2026-10-24.md`.
- [x] Verify actual API/migration artifact preparation from source69, preserving runtime/schema16. API run40108752458 and migration run40108487838 SUCCEEDED after fixing container Git ownership and selecting native ARM for API; Go vet/build/PostgreSQL/race pass, API S3-version/hash/ARM64 ZIP verified independently, migration ECR basic scan completed with no findings, and GitHub/S3 report bytes match. Final ignored-action-input cleanup/additive CI regression step passes local checks and independent review; cited runs precede that warning-only cleanup. No remote migrations or local-UI deployment. Operator and remaining-setup guides: `docs/deployment/github-staging-backend.md`, `docs/deployment/aws-remaining-setup.md`.
- [?] Replace the deployed worker only after fixed packages are available and a reviewed replacement passes scans/regressions. Fresh ECR basic scan on 2026-10-24 still reports HIGH=3; current Debian trixie repositories offer no newer libc6/libc-bin/zlib1g candidates. Preserve the deployed digest and rollback artifacts.

### Local Cognito callback failure
- [x] Distinguish invalid authorization codes from token-endpoint failures; add sanitized diagnostics and regression tests without logging codes, state, cookies or tokens. RED reproduced missing recovery/logging; Linux auth tests 12 passed/1 PostgreSQL skip, full Go suite and vet exited 0 (DB/browser fixtures disabled). Local API rebuilt/recreated and gateway reloaded; real Cognito invalid-code callback returned 400/login_expired, cleared state and issued no session; web/health/readiness 200, anonymous me 401. Evidence: `docs/authentication/README.md`.
- [?] Verify the original failure with a fresh signed user login at `http://localhost:5173/auth/login`; requires user interaction/designated identity. Original callback's 79-byte 502 matches token_exchange_failed, but its upstream cause was not logged. The rebuilt API now records sanitized reasons; no original user code/cookie/session was replayed.

### Reference workspace theme
- [x] Keep hamburger icon in both navigation states; add shadow only while open. Verified failing regression then shell/submenu 54/54, 12 EN/TH browser combinations with computed shadow checks, lint/build and diff review. Existing bundle warning remains. Evidence: `docs/ux/workspace-theme.md`.
- [x] Balance sidebar spacing: stop navigation stretching, tighten main rows and add space between nested links; retain 44px mobile targets. Verified exact row/gap geometry in 12 EN/TH browser combinations, desktop/mobile drawer screenshots, build and layout detector. CSS-only change; unit tests/lint not rerun. Evidence: `docs/ux/workspace-theme.md`.
- [x] Give header controls more space with bounded search/organization widths and wider group gaps, preserving responsive mobile controls. Verified 12 EN/TH browser viewport combinations, desktop/mobile screenshots, build and layout detector; CSS-only change, unit tests/lint not rerun. Evidence: `docs/ux/workspace-theme.md`.
- [x] Show open/close icon, mint state and pressed feedback on the navigation toggle; remove duplicate sidebar account/sign-out actions. Verified shell/submenu 54/54, full web 1,325/1,325, lint/typecheck/build and 12 EN/TH browser combinations with desktop collapse and mobile focus trapping. Evidence/fixture limits: `docs/ux/workspace-theme.md`.
- [x] Swap header language/account positions and add an accessible profile/sign-out dropdown using the existing settings route and logout mutation. Verified shell 18/18, full web 1,323/1,323, lint/typecheck/build and 12 EN/TH browser viewport combinations, keyboard/dismissal and intercepted logout failure/retry/success. Real Cognito logout remains outside this presentation check; evidence: `docs/ux/workspace-theme.md`.
- [x] Move the navigation toggle from the main header row to replace the breadcrumb home icon. Verified placement and desktop/mobile navigation in 12 EN/TH Chromium viewport combinations; shell/submenu 48/48, full web 1,319/1,319, lint/typecheck/build and diff checks passed. Evidence/limits: `docs/ux/workspace-theme.md`.
- [x] Match the approved full-width two-row header while preserving mint/emerald: organization on top, linked breadcrumbs, Ctrl/Cmd+K search, unavailable notifications, help and responsive drawer. Verified 1,319 web tests, 12 EN/TH Chromium viewport combinations, lint/typecheck/build, bundle 3/3 and diff review; presentation/authentication limits and retained design/bundle warnings: `docs/ux/workspace-theme.md`.
- [x] Add an accessible header menu toggle that collapses/restores the navigation rail on desktop while preserving the mobile drawer behavior. Verified 12 EN/TH responsive browser combinations, desktop collapse/restore geometry, mobile drawer focus/Escape/return focus, focused shell/submenu tests (40), lint, typecheck, build and diff check; evidence: `docs/ux/workspace-theme.md`.
- [x] Tighten spacing between submenu detail rows to a compact 32px desktop rhythm while keeping 44px mobile targets. Verified responsive navigation screenshots and focused shell/submenu checks; evidence: `docs/ux/workspace-theme.md`.
- [x] Restyle the selected submenu item as a compact mint theme box with emerald text and a primary accent marker. Verified responsive navigation screenshots and the focused shell/submenu checks; evidence: `docs/ux/workspace-theme.md`.
- [x] Remove the dashboard home icon from the breadcrumb and tighten submenu/header sizing. Verified 12 EN/TH viewport combinations, no dashboard breadcrumb anchor, compact desktop controls, 44px mobile controls, drawer behavior, 39 focused shell/submenu tests, typecheck, lint and build. Evidence: `docs/ux/workspace-theme.md`.
- [x] Make the header flush with the top and sidebar, and reduce workspace/menu typography, sidebar width and spacing. Verified 12 EN/TH viewport combinations, 44px controls and drawer/organization/account behavior; shell/submenu tests 39/39, lint and build passed. Evidence: `docs/ux/workspace-theme.md`.
- [x] Apply the user-selected mint/emerald design to the shell, navigation, header and shared operational surfaces, with local licensed Thai fonts; preserve login and existing workflow behavior.
- [x] Verify EN/TH at six desktop/mobile widths, organization controls and drawer/keyboard behavior; 85 focused unit tests, 4 submenu browser tests, bundle 3/3, lint/typecheck/build and independent review pass. Existing bundle warning and real-device/authentication limits are recorded in `docs/ux/workspace-theme.md`; `DESIGN.md` and `.impeccable/design.json` capture the resulting theme.

### GitHub staging frontend deployment
- [x] Support bundled TrueType fonts as `font/ttf` with revalidation and verified asset-before-index publication. Original run `40108109696` rejection reproduced; publisher regressions 12 passed/1 Windows symlink skip, isolated source `a99760f` web 1,325/1,325, build, bundle 3/3 and AWS-free 22-object preview pass; workspace lint/contracts pass.
- [x] Deploy approved frontend source `d4bc7a349929bda8d23140fe0a2c411af927b03e` in successful run `40111546836`. GitHub web 1,330/1,330, publisher 13/13 with no skips, lint/typecheck/contracts/build and bundle 3/3 pass; publication and independent artifact-based verification match all 22 objects, four `font/ttf` files and the live source header. SPA/API401/S3403 checks pass; signed-user acceptance remains open. Evidence: `docs/deployment/github-staging-web-2026-10-24-d4bc7a3.md`.
- [x] Add a manual develop-only frontend release workflow, an isolated OIDC delivery stack and asset-first publication with version/commit evidence. Source verified by full infra 36/36, publisher 11 passed/1 Windows symlink skip, and independent review after exact-repository trust/checksum regressions.
- [x] Verify denied identities/targets, publication failure recovery, cache headers and release integrity; full web 1,310/1,310, lint/typecheck/build, contracts and bundle 3/3 pass; strict delivery/staging/legacy synth pass. Existing >500 kB bundle/CDK feature-flag notices remain; signed-user acceptance is separate.
- [x] Deploy the IAM-only delivery stack and configure non-secret GitHub variable STAGING_WEB_ROLE_ARN. CloudFormation CREATE_COMPLETE, live exact repo/develop/audience trust and scoped policy verified; Foundation/Application IDs and update times unchanged. Evidence: `docs/deployment/github-staging-web-2026-10-24.md`.
- [x] Publish the approved workflow/source and verify a real GitHub staging release. Main's workflow-only commit is `00196f48051862eb2b4d25afa6d8a4fc2052dbbd`; released source is `69ca4ed6a92df84e6f0c6df0644f99c4da31e9c2`. Run `40086740576` attempt 2 succeeded after correcting the exact immutable OIDC subject through CDK (red/green regression, infra 36/36, build, strict synth/diff and independent review). GitHub web 1,310/1,310, publisher 12/12 with no skips, bundle 3/3 and live 16-object/hash/header/SPA/API401/S3403 checks passed; downloaded artifact equals the S3 release manifest and an independent public verification passed. Concurrent workspace-theme edits are excluded. Evidence: `docs/deployment/github-staging-web-2026-10-24.md`.
- [ ] Resolve the full CI browser E2E failures separately from frontend publication. Initial CI `40086325413` recorded 8 failed, 1 passed and 55 opt-in skips: route transitions blocked by unsaved-change confirmation, missing created-product choice, ambiguous supplier selector and changed conflict text. Preserve all business/security assertions and diagnose each against the current UI; frontend publication does not close this acceptance gate.

### Task-specific submenu navigation
- [x] Add accessible EN/TH task submenus and 30 direct child routes across the existing 12 main areas; preserve branding and parent-link redirects. Verified all child routes at 1440/390/320px with active links, disclosures and keyboard/mobile behavior.
- [x] Separate task workspaces and saved-document operations; scope receiving history by server document type while preserving current permissions and original-key recovery. Verified selection/recovery/tenant regressions; no backend, contract or database changes.
- [x] Verify navigation, drafts and web regressions; independent review found no material findings. Full web unit suite 1,310/1,310; lint/typecheck/build and bundle 3/3 pass. Final affected intercepted browser run 36 passed/1 real-provider test skipped; desktop/mobile screenshots reviewed. Existing bundle/font warnings and real signed-session acceptance remain disclosed in `docs/superpowers/plans/2026-10-24-submenu-navigation.md`.

### StockSense brand mark
- [x] Refine the login action section with a localized heading, mint identity guidance and compact primary/secondary actions. Verified `node .local/verify/login-mobile/verify.cjs` (12 EN/TH viewport combinations, keyboard and link checks), 5 focused login/translation tests, lint, typecheck, build and diff check. Chromium fixtures only; real authentication and physical devices untested. Existing bundle/font/design advisories retained.
- [x] Adapt mobile login with compact header, hidden small-screen decoration/benefits and 44px language targets; both action buttons fit 320×568 and wider portrait screens. Verified: `node .local/verify/login-mobile/verify.cjs` (Chromium touch emulation, EN/TH, 320/390/430/768/844/1440px, keyboard focus, links and no horizontal overflow), login tests 2/2, `npm run lint`, `npm run typecheck`, `npm run build` (existing bundle warning), and diff review. Real devices/Safari and real authentication remain untested.
- [x] Recreate the user-selected tall folded emerald S and inset rising bars as a sharp transparent SVG; correct image dimensions and export transparent 2048×2816 PNG. Verified: focused login/shell/routes tests 12/12, `npm run lint`, `npm run typecheck`, `npm run build` (existing >500 kB warning), and `node .local/verify/stocksense-logo-reference/verify.cjs` for 1440/768/390/320 layouts, EN/TH, navigation, favicon, production asset equality and separate visible bars at 12–104px. Presentation uses intercepted identity/API responses only.
- [x] Redesign the symbol with an independent geometric S and detached growth bars on a square canvas. Verified: `npm test --workspace @stocksense/web -- src/features/auth/login.test.tsx src/shell.test.tsx src/routes.test.tsx` 12/12; `npm run lint`, `npm run typecheck`, `npm run build` passed (existing >500 kB bundle warning); `node .local/verify/stocksense-logo-redesign/verify.cjs` passed desktop/tablet/mobile, EN/TH, navigation, favicon and asset checks. Initial 16px raster separation failed; increasing the gap to 33.5/176 units passes fully transparent separation at 16/24/32/48/104px. Chart height is 62.9% of S; square SVG and transparent 2048x2048 PNG exported. Design detector and scoped diff check passed.
- [x] Add sculpted emerald depth, crisp bevels and stronger logo sizing. Verified: `npm test --workspace @stocksense/web -- src/features/auth/login.test.tsx src/shell.test.tsx src/routes.test.tsx` 12/12; `npm run lint`, `npm run typecheck`, `npm run build` passed (existing >500 kB bundle warning); `node .local/verify/stocksense-logo-depth/verify.cjs` passed local 1440/768/390/320 presentation, EN/TH, navigation, favicon and production-asset checks. SVG and transparent 2048x2304 PNG rendered successfully. Design detector reports only the existing Inter font warnings; scoped diff review passed.
- [x] Replace placeholder marks with an original transparent emerald S/rising-bars SVG on login, navigation and browser tab. Verified: `npm test --workspace @stocksense/web -- src/features/auth/login.test.tsx src/shell.test.tsx src/routes.test.tsx` 12/12; `npm run lint`, `npm run typecheck`, `npm run build` passed (existing >500 kB bundle warning); `node .local/verify/stocksense-logo/verify.cjs` passed local desktop/mobile 1440/390/320, EN/TH, navigation, favicon HTTP 200 and production-asset equality checks. Browser responses were intercepted for presentation only; first verification attempt timed out on an incorrect language-selector locator, corrected before the passing runs.

### Dual-track local runtime and real AI integration
- [x] Synchronize private root/native worker Bedrock settings with verified `CodeEnd` SSO, Singapore and active APAC Nova Micro; current AWS Price List rates confirmed. Both environment checks, matching API/worker tokens and actual `uv --env-file` loading with STS/client creation pass; no embedded AWS credentials or live inference. Destination-region and signed-browser acceptance gates below remain open.
- [x] Recheck isolated local runtime, real Cognito configuration and read-only AWS quota/Application/Bedrock readiness; preserve shared services and record current evidence. Evidence: `docs/deployment/dual-track-real-ai-2026-10-23.md`; read-only AWS checks on 2026-10-23.
- [x] Add an opt-in Bedrock explanation adapter over computed inputs, strict structured validation, bounded SDK calls, provenance/cost accounting and an explicit paid-inference gate; keep numerical planning and stock mutations in Go. Evidence: worker 79/79 full tests, explanation 23/23 tests, Go compile, generated contracts.
- [?] Verify available worker, Go/race/PostgreSQL/RLS, web/contracts and browser workflows in an owned isolated runtime; distinguish test identity-provider evidence from real Cognito acceptance. Native SQL and Go/API acceptance, worker 79/79, web 1254/1254, typecheck/lint/build/contracts and `go vet` pass; `go test -race` is blocked by the host's missing C compiler, and real Cognito/browser acceptance lacks designated identities. Resume with an approved Linux/race toolchain and administrator plus branch-restricted Cognito identities. Evidence: `docs/deployment/session-b-native-closeout-2026-10-24.md`.
- [x] Update dual-track architecture/local procedure, cloud recovery, acceptance matrix and remaining approval gates from actual results. Evidence: `docs/deployment/dual-track-real-ai-2026-10-23.md`, `docs/ai/worker.md`.
- [?] Complete the approved Track B Bedrock live-inference preflight: one real request succeeded and all AWS checks, rates, tokens, cost, response and cleanup are recorded in `docs/deployment/bedrock-live-inference-2026-10-23.md`, but the competition's permitted destination-region allow-list is not present in the supplied material. Resume after that policy is confirmed; do not send another request until then.
- [?] Complete real Cognito signed-session browser acceptance; requires a designated test identity/browser login. No cloud mutation is authorized by this task.

### AWS small staging preparation
- [x] Prepare a separate opt-in CDK staging foundation/application profile with NAT egress, restricted private PostgreSQL and authenticated private Fargate worker; preserve the legacy stack and user-owned configuration. Evidence: `docs/deployment/staging.md`, `docs/superpowers/specs/2026-10-23-aws-staging-design.md`.
- [x] Verify infra RED/GREEN tests, full infra suite, TypeScript build, both strict synth profiles, dependency/parameter/secret-output/legacy-boundary checks and independent review. Evidence: `infra/aws/test/staging-stack.test.ts`, 26/26 tests, strict staging+legacy synth, reviewer found no actionable Critical/Important findings.
- [x] Record sourced Singapore cost assumptions and operator runbook with separate owner/runtime bootstrap, TLS, artifact and real Cognito acceptance gates. Evidence: `docs/deployment/staging-costs-2026-10-23.md`, `docs/deployment/staging-price-snapshot-2026-10-23.json`.
- [x] Add the local staging setup wizard, non-secret private config, cost/resource preview, Cognito/AWS input validation and official value-source guide. Evidence: `scripts/setup-staging.mjs`, `scripts/test_setup_staging.mjs`, `docs/deployment/staging-setup.md`; 8/8 focused tests passed.
- [x] Fix the first Foundation deployment failure by giving the HTTP API an explicit valid name; add a regression and verify 27/27 infra tests, build and strict staging synth.
- [x] Deploy the corrected Foundation after cleaning the failed rollback stack; CloudFormation is `CREATE_COMPLETE`, RDS is `available`, NAT is `available`, CloudFront is `Deployed`, and outputs are recorded in ignored `.local/staging/foundation-outputs.json`.
- [x] Deploy Bootstrap revision 3 and run migrations on private RDS; migration task exited 0. Separate read-only task exited 0 with version 16/dirty=false, actual restricted runtime login, verified TLS, startup guard, receipt/append-only grants and FORCE RLS. Separate owner/runtime URL secrets, immutable Lambda S3 version and worker ECR digest are recorded in ignored `.local/staging/`; CloudFront Cognito callback/logout URLs are registered while preserving localhost callback. Evidence: `docs/deployment/staging-bootstrap-2026-10-23.md`.
- [x] Deploy Application and pass public API health/auth-denial smoke tests after explicit user execution/cost approval. CloudFormation CREATE_COMPLETE on 2026-10-24; Lambda Active/checksum matches/reserved=2, worker HEALTHY, Foundation/Bootstrap unchanged and retained logs preserved. API/auth 13/13, static delivery 18/18, IAM-invoked database readiness and private worker health/token boundary checks pass; temporary probe STOPPED/exit0. Worker HIGH=3 remains disclosed and signed-user business acceptance remains open. Evidence: `docs/deployment/staging-application-2026-10-24.md`.
- [x] Publish reviewed frontend to private S3/CloudFront, assets before index; invalidation completed. Refreshed live verification on 2026-10-24 passes 18/18: all 15 object hashes/sizes/types/cache headers, SPA deep link, HTTPS redirect and anonymous S3 denial. API health and Cognito login redirect now pass after Application deployment. Current local UI changes were not published; signed-session acceptance remains open.
- [?] Remediate accepted worker HIGH findings `CVE-2026-19499`, `CVE-2026-5435`, `CVE-2026-85091`; fresh 2026-10-24 ECR scan/rebuilt worker still HIGH=3 and configured Debian repositories have no targeted package upgrades. Resume with fixed packages or a separately reviewed runtime change and new scans/regressions. Acceptance for the existing staging attempt does not resolve findings; the new preparation gate rejects the rebuilt image.
- [?] Complete signed-session tenant/branch/receipt/idempotency/forecast acceptance after deployment; requires a designated Cognito test identity/manual login. No existing pool user is assumed to be a test account.

### Application closeout — import recovery and isolated acceptance
- [x] Add immutable same-key CSV submission recovery, remount/in-flight guards, current subject/role/branch checks and validated reconciliation. Local checks: imports 89, full web 1,252, typecheck/lint/build, contracts/bundle and 6 intercepted browser checks pass; independent review found no Critical/Important defect. Evidence: docs/deployment/application-import-acceptance-2026-10-23.md. Session 1 retains staging ownership.
- [x] Verify current worker 56 and synthetic 8 tests with task-owned temporary directories; preserve the initial pytest temporary-directory setup failure and remaining cache/build warnings in acceptance evidence. These are local results, not real-provider acceptance.
- [x] Add an explicit syntactically invalid JSON success-response regression for import recovery; malformed HTTP 2xx responses remain unconfirmed and retryable with the original body/key. Verified: focused recovery 19/19, full web 1254/1254, typecheck, lint, build, contract generation/drift and bundle checks pass; no production defect found.
- [?] Reaccept original-key CSV recovery against real BFF/API/PostgreSQL, including a committed-but-lost response, exactly-once import/audit/outbox, current role/branch denial and unchanged stock. Requires approved isolated runtime and designated identities; intercepted browser checks do not close this gate.
- [x] Complete archived-draft submission and backend lifecycle acceptance on a disposable native PostgreSQL 16 runtime with separate migration-owner/restricted credentials; six archive cases cover transitions, snapshots, reservation/stock effects, same-key replay, over-receipt rollback, branch denial and concurrency. Evidence: `docs/deployment/session-b-downstream-archive-2026-10-24.md`, `docs/deployment/session-b-native-closeout-2026-10-24.md`. Real Cognito/browser acceptance remains a separate gate.

### Local API restricted-role startup recovery
- [x] Diagnose the reported startup guard failure: root `.env` uses the same owner URL for runtime and migrations, with no separate runtime password; offline `environment.py check --target compose` rejects it. Document volume-preserving role provisioning and API recreation in `docs/deployment/environment.md`.
- [?] Provision the restricted login, replace the runtime URL and verify API startup on the intended local Compose database. Docker CLI is unavailable in this session; resume with Docker access and coordinated ownership of that database. Private configuration and database state remain unchanged.

### Session B — approved Docker Linux P0 verification (2026-10-23)
- [x] Use explicitly approved desktop-linux with an owned internal Compose network, tmpfs PostgreSQL16 and separate random migration/runtime credentials; verify actual runner/startup and actual-LOGIN handler/RLS/RBAC/receiving/replay/rollback/ledger.
- [x] Verify Go build/vet/full race:126 top-level+95 subtests PASS,0 FAIL,2 opt-in SKIP (browser fixture/live worker); missing-grant negative control FAIL then migration15 repair PASS. Source/image manifests and owned-only cleanup recorded. Handoff: docs/deployment/session-b-approved-docker-p0-2026-10-23.md.
- [?] Real Cognito-provider/browser acceptance still requires designated identities. P0 cannot close until Session A independently accepts the evidence.

### Session B — P0 restricted runtime acceptance (2026-10-23)
- [x] Recheck Docker/Compose: Engine29.8.2/Compose5.5.1 now available. Smart App Control state1 and migrate/purchasing denials remain; preserve shared services, credentials and Session A evidence.
- [x] Verify new disposable Docker fresh/upgrade SQL checks 146/146, Python58, contract/source-wiring15 and generated-contract drift; record 140-file source manifest and cleanup. Handoff: docs/deployment/session-b-p0-runtime-acceptance-2026-10-23.md.
- [?] Historical checkpoint: Docker Go execution was subsequently explicitly approved and isolated runtime/handler/race checks passed above. Real Cognito-provider acceptance still requires designated identities; shared configs remain untouched and P0 awaits Session A independent acceptance. Do not retry blocked Windows executables.

### Session B — reproducible native SQL verifier
- [x] Promote the owned native PostgreSQL adapter into repository tooling; verify environment/credential isolation, ownership checks and failure cleanup with 10 Python regressions.
- [x] Run the existing fresh/upgrade security and extracted supplier-search/product-category SQL checks on separate disposable clusters; 218/218 SQL checks passed and every cluster reported graceful stop/process closure. Evidence: docs/deployment/session-b-native-verifier-2026-10-22.md.
- [?] Go API/migration-runner and signed-session acceptance remain blocked by Application Control/identity gates; SQL evidence does not resolve P0.

### Session B — native isolated P0 SQL recheck
- [x] Start and gracefully stop a new owned native PostgreSQL 16.15 cluster; separate loopback port/data directory/passwords and protected private ACLs. No Session A/shared runtime touched.
- [x] Apply source SQL migrations 1–16 and runtime role provisioning; verify 42 SQL checks including direct restricted session/current role, startup guard privilege/escalation cases, receipt grants/RLS/FKs, append-only denial, rollback/ledger and forward grant repair/downgrade refusal. Evidence: docs/deployment/session-b-native-p0-sql-2026-10-22.md.
- [?] Actual Go migration runner was blocked by Application Control on `migrate.exe`; no blocked retry or subsequent Go test execution. API startup/receiving/branch/tenant/idempotency/rollback, signed identities and coordinated shared runtime replacement remain unverified; P0 stays OPEN.

### Session B — catalog submit event eligibility
- [x] Reproduce and prevent ineligible category/barcode/unit/product/supplier edit submit events from becoming new commands after details recover during async validation; keep explicit original retries intact. Initial RED: 5 FAIL / 25 PASS.
- [x] Verify related 132 / 7 files, full 1234 / 69 files, typecheck/lint/build, 18 contract/bundle checks, generated-contract drift and scoped source/diff review. Evidence: docs/deployment/session-b-catalog-submit-event-2026-10-22.md.
- [?] Actual signed-session/restricted API/PostgreSQL lifecycle/idempotency acceptance remains blocked by isolated runtime/identity/Application Control gates.

### Session B — archived supplier term commands
- [x] Require validated live active supplier/product details before new terms replacement and queued HTTP; preserve historical terms and original uncertain body/key across archive/remount. Initial archive/detail regressions: 11 FAIL / 4 PASS.
- [x] Verify 17 new regressions, related 119 / 7 files, full 1229 / 69 files, typecheck/lint/build, 18 contract/bundle checks, generated-contract drift and scoped source review. Evidence: docs/deployment/session-b-supplier-archived-terms-2026-10-22.md.
- [?] Verify real terms replay/active denial/atomic audit/outbox using restricted isolated API/PostgreSQL and signed identities; P0 runtime/Application Control gates remain.

### Session B — archived product metadata commands
- [x] Guard new category/barcode/unit commands using validated live active detail at submit and queued-send boundaries; preserve historical reads, unsent drafts and original uncertain body/key reconciliation after archive/remount. Initial archive regressions: 13 FAIL / 2 PASS.
- [x] Verify 15 archive regressions, related 130 / 5 files, full 1212 / 68 files, typecheck/lint/build, 18 contract/bundle checks, generated-contract drift and scoped source review. Evidence: docs/deployment/session-b-archived-metadata-recovery-2026-10-22.md.
- [?] Accept actual metadata replay/denial and single audit/outbox transaction against restricted isolated API/PostgreSQL and designated identities; existing runtime/Application Control gates remain. P0 and Phase 3 remain open.

### Session B — archived catalog edit reconciliation
- [x] Preserve original same-key product/supplier edit reconciliation after a later archive, block new edits against live archived detail at submit/queued-send boundaries and prevent older replay responses from replacing newer lifecycle snapshots. Preserve read/role gates and session-memory remount recovery.
- [x] Verify 10 new regressions, 1197 web tests / 67 files, typecheck/lint/build, 18 contract/bundle checks and contract drift; review source/diff and preserve prior evidence. Evidence: docs/deployment/session-b-archived-edit-recovery-2026-10-22.md.
- [?] Verify real replay-after-archive, one audit/outbox event and unchanged stock/order snapshots against restricted isolated PostgreSQL and designated identities. Existing Docker Engine/Application Control/runtime gates remain; P0 and Phase 3 stay open.
- [x] Apply the archive-aware start/reconciliation distinction to supplier-term and category/barcode/unit save controls; local checks are recorded above. Keep historical reads and original recovery attempts available; runtime acceptance remains blocked.

### Session B — catalog archive/restore local verification
- [x] Implement versioned archive/restore routes, status-filtered directories, active checks for catalog edits/new references, historical import indexing and immutable same-key recovery. Local checks cover response/cache validation, changed roles/actors, denial refresh and unreadable-directory late responses.
- [x] Verify 1187 web tests / 66 files, 65 focused catalog/import tests, 18 contract/bundle checks, 50 Python verifier/environment tests, lint/typecheck/build, Go build/vet and 6 focused Go unit tests; 3 PostgreSQL cases SKIP. Evidence: docs/deployment/session-b-catalog-archive-restore-2026-10-22.md.
- [?] Accept migration 16, lifecycle/RBAC/concurrency/replay, restricted-runtime receiving/branch denial and ledger/rollback on an isolated database with designated identities. Fresh native SQL/Go acceptance covers migrations, restricted LOGIN, receiving, rollback, archive denial/atomicity/concurrency and full-suite behavior; race execution, designated signed identities and coordinated runtime replacement remain open. P0 and Phase 3 remain open.
- [x] Settle and verify existing-draft submit and later purchase/transfer transitions after catalog archive; policy is documented in `docs/workflows/catalog-archive-readiness.md` and `docs/workflows/catalog-lifecycle.md`, and disposable PostgreSQL-backed Go regressions cover six archive cases: transitions, snapshots, reservations, stock/replay, over-receipt rollback, branch denial and concurrency. Evidence: `docs/deployment/session-b-downstream-archive-2026-10-24.md`, `docs/deployment/session-b-native-closeout-2026-10-24.md`. Signed Cognito acceptance remains open.

### Session B — branch/location directory pagination
- [x] Replace first-page-only branch/location summaries with independent bounded directories using existing GET contracts, validated display fields, explicit read recovery and tenant reset; preserve existing creation forms. Initial malformed-page RED: 28 failed / 0 passed (DataState crash).
- [x] Verify 28 focused, full 1143 web tests, typecheck/lint/build, contract drift, 18 contract/bundle checks and diff review. Evidence: docs/deployment/session-b-branch-location-directory-2026-10-22.md.
- [x] Complete the connected Create location branch selector beyond its old first-100 limit using existing validated pagination; preserve location draft/selected branch and submit UUID 101. Branch chooser RED: 3 failed; related 49 / 3 files, full final 1146 / 64 files, typecheck/lint/build/contracts PASS.
- [x] Reproduce and repair branch/location creation retry after an ambiguous response; immutable tenant-scoped body/subject/key attempts, serialized submits, current authority checks and SessionGate-safe access refresh preserve the original request through remounts. Evidence: docs/deployment/session-b-branch-location-creation-2026-10-22.md.
- [?] Accept real branch-restricted/signed-session reads and persistence after approved Go/browser execution, isolated database/identities and Docker Engine availability; P0 remains open.

### Session B — supplier terms read/write handoff
- [x] Guard current saved-page readiness at Edit, Submit, retry and late confirmation; preserve mounted hidden drafts, original body/key and explicit read recovery across denial/remounts. Initial RED: 8 failed / 15 passed; edited-snapshot concealment RED: 1 failed / 23 passed.
- [x] Verify related 87 / 5 files, full 1115 / 62 files, typecheck/lint/build, 18 contract/bundle checks and scoped source review. Evidence: docs/deployment/session-b-terms-handoff-2026-10-22.md.
- [?] Accept signed-session/restricted API/PostgreSQL receiving and terms replay only after approved Go/browser execution and designated identities are available; P0 runtime rollout remains unverified.

### Session B — validated product choice aggregate recovery
- [x] Complete opted-in Supplier Terms product choice aggregate validation before observer use, including null/empty/inconsistent pages/offsets, live selection and resource/tenant denial across remounts. Preserve 20/21-row navigation, numeric drafts and original terms body/key. Initial RED: 9 failed / 5 passed.
- [x] Keep read retry usable while terms are pending/uncertain by locking write controls individually; actual user-click regression initially failed. Verify 17 product-choice cases, related 75 / 5 files, full 1106 / 62 files, typecheck/lint/build, 18 contract/bundle checks and scoped diff review. Evidence: docs/deployment/session-b-product-choice-aggregate-2026-10-22.md.
- [?] Accept actual product choice/paging/denial and same-key terms resource/audit/outbox replay on signed sessions/restricted isolated API/PostgreSQL; existing Go/Python/browser application-control and identity gates remain. P0/Phase 3 stay open.

### Session B — metadata pagination boundary
- [x] Prevent product/category/barcode/unit navigation beyond the API offset bound (100000, above which Go resets to zero); preserve selections/drafts and offer first-page recovery. Boundary RED: 7 failed / 7, then PASS 7; actual barcode retry preserves body/key through return to page one.
- [x] Verify full 1071 web tests / 60 files, typecheck/lint/build, 18 contract/bundle checks and local diff review. Evidence: docs/deployment/session-b-metadata-pagination-2026-10-22.md.
- [?] Verify real signed-session/restricted API/PostgreSQL pagination and replay with approved execution/isolated identities; existing Go/Python/browser/P0 gates remain.

### Session B — supplier choice read validation
- [x] Validate supplier chooser HTTP/shared-cache tenant/UUID/name/lead-time/timestamp identities and distinct pages before selection while preserving search/pagination/drafts/retry. Scope is the supplier catalog consumer; generic ReferenceSelect consumers remain unchanged. Initial RED: 15 failed / 15.
- [x] Verify focused/related 73 tests, full 1086 web tests / 61 files, typecheck/lint/build, 18 contract/bundle checks and diff review. Evidence: docs/deployment/session-b-supplier-choice-read-2026-10-22.md.
- [?] Verify actual supplier choice/search/paging/tenant denial using signed sessions against restricted API/PostgreSQL; Go/Python/browser application-control and P0 runtime gates remain.

### Session B — supplier terms shared-cache read validation
- [x] Validate supplier terms pages again at the shared-cache boundary before rendering rows/edit controls; conceal malformed/foreign/duplicate cached pages while retaining existing retry, paging and mutation recovery. Initial RED: 3 failed / 3.
- [x] Verify focused 21 terms-read tests, full 1089 web tests / 61 files, typecheck/lint/build, 18 contract/bundle checks and diff review. Evidence: docs/deployment/session-b-supplier-terms-cache-2026-10-22.md.
- [?] Verify terms cache/read/retry and same-key mutation behavior against signed sessions/restricted API/PostgreSQL; current Go/Python/browser/P0 runtime gates remain.

### Session B — supplier terms product-choice read validation
- [x] Add opt-in full product-page validation to the Supplier Terms selector (tenant/UUID/persisted fields/unique IDs) and make malformed raw infinite-query cache safe before `getNextPageParam`; generic branch/location selectors retain existing contracts. Raw-cache RED exposed a real crash before the guard.
- [x] Verify HTTP/cache product-choice regressions, related reference/supplier suites, full 1094 web tests / 62 files, typecheck/lint/build, 18 contract/bundle checks and diff review. Evidence: docs/deployment/session-b-supplier-product-choice-2026-10-22.md.
- [?] Verify product choice and terms writes with signed sessions/restricted API/PostgreSQL, including tenant/role denial and same-key replay; P0/runtime gates remain.

### Session B — product metadata selection recovery
- [x] Validate chooser pages and selected product HTTP/raw-cache identities; conceal unreadable/denied snapshots while keeping identity/category/barcode/unit controllers and immutable attempts mounted. Preserve selected product/drafts through changed/cleared search. Initial RED: 24 failed / 2 passed; search retention RED: 2 failed / 33 passed.
- [x] Verify 35 selection regressions, full 1063 web tests / 59 files, typecheck/lint/build, 18 contract/bundle checks and static read-only review without concrete findings. Evidence: docs/deployment/session-b-product-metadata-selection-2026-10-22.md.
- [?] Verify signed-session product reads, tenant/branch denial and same-key single audit/outbox with restricted isolated API/PostgreSQL; existing Go/Python/browser application-control and identity gates remain. P0 and Phase 3 remain open.

### Session B — barcode/unit metadata read recovery
- [x] Validate product-scoped barcode/unit HTTP and shared-cache pages, conceal unavailable/denied reads and preserve draft/body/key; verify live readiness before creation and late confirmation. Initial RED: 32/32 regressions fail.
- [x] Verify 1028 web tests / 58 files, typecheck/lint/build, 18 contract/bundle checks and static read-only review without concrete findings. Fix category paused-test coverage using actual paused network reads and native query resume. Evidence: docs/deployment/session-b-product-metadata-read-2026-10-22.md.
- [?] Verify authenticated product metadata recovery, tenant/branch denial and same-key audit/outbox replay against isolated restricted API/PostgreSQL; Go/Python/browser application-control and designated identity gates remain. P0 and Phase 3 stay open.

### Session B — category metadata read recovery

- [x] Validate category HTTP/shared-cache pages by tenant/UUID/name/uniqueness; conceal unavailable reads while preserving drafts and original retry attempts, and recheck read readiness at category write boundaries. Initial regression: 13 failed / 1 passed, including malformed-cache render crash.
- [x] Verify focused/full web regressions, quality gates and contract checks; record evidence and review diff. Go/Python/browser/P0 runtime acceptance remain under existing blocked gates. Evidence: docs/deployment/session-b-category-metadata-read-2026-10-22.md.

### Session B — category choice coherence
- [x] Refresh existing directory/shared category choice caches after confirmed create/rename within the same tenant; verify actual rendered options and preserve other-tenant caches and immutable recovery. Verified 976 web tests / 56 files, typecheck/lint/build and 18 contract/bundle checks. Evidence: docs/deployment/session-b-category-choice-coherence-2026-10-22.md; backend/browser acceptance remains under the category/P0 gates below.

### Session B — category create/rename recovery
- [x] Preserve immutable original category name/body/key across uncertain create/rename outcomes and remounts; validate persisted tenant/UUID/name/timestamps and current authority, serialize category writes and preserve existing API/paging.
- [x] Verify 974 web tests / 56 files, 18 contract/bundle checks, typecheck/lint/build and independent static review without findings. Evidence: docs/deployment/session-b-category-management-2026-10-22.md.
- [?] Verify same-key resource/audit/outbox replay, tenant/role/branch denials and transactional acceptance using approved Go/browser execution, restricted isolated database and designated identities; application-control/identity gates remain.

### Session B — catalog creation / terms authority reconciliation
- [x] Repair current-authority confirmation in existing product/supplier creation and explicit fresh-access quarantine in creation/supplier terms; preserve original attempts/body/key and all previous recovery behavior.
- [x] Verify 941 web tests / 55 files, 18 contract/bundle checks, typecheck/lint/build and independent static review without findings; const-only test lint fix reverified 35 creation tests. Evidence: docs/deployment/session-b-creation-authority-2026-10-22.md.
- [?] Verify changed-role/tenant denial, original-key replay and single audit/outbox against restricted isolated API/PostgreSQL with approved Go/browser execution and designated identities; application-control/identity gates remain.

### Session B — barcode and descriptive-unit creation recovery
- [x] Add immutable body/key recovery for existing barcode/unit POSTs, current-authority/response confirmation and product/tenant-scoped remount handling; preserve raw numeric validation/shared pending locks and keep denied access quarantined after ambiguous explicit refresh.
- [x] Verify 926 web tests / 55 files, 18 contract/bundle checks, typecheck/lint/build and independent static review without findings. Evidence: docs/deployment/session-b-metadata-creation-2026-10-22.md.
- [?] Accept real same-key resource/audit/outbox, tenant/branch denial and rollback only with approved Go/browser execution, restricted isolated database and designated identities; current application-control gates remain.

### Session B — category assignment safe retry
- [x] Preserve immutable category UUID/null assignment/key through uncertainty/remounts using existing edit recovery; recheck current authority, validate exact persisted confirmation and retain changed-category review/discard guard.
- [x] Verify 892 web tests / 54 files, 18 contract/bundle checks, typecheck/lint/build and independent static review without findings. Evidence: docs/deployment/session-b-category-assignment-2026-10-22.md.
- [?] Verify original-key replay/audit/outbox/authority/tenant acceptance using approved Go/browser execution, restricted isolated database and designated identities. Existing application-control/identity gates remain; P0 and Phase 3 are not complete.

### Session B — catalog detail read recovery
- [x] Validate product/supplier network and shared-cache details against requested tenant/UUID and value bounds; conceal unreadable snapshots/fields while retaining draft/expected values and immutable attempt; recheck current detail state at send/confirmation.
- [x] Verify malformed/foreign/cache/read/paused/batched-submit/late-save recovery: 880 web tests / 53 files, 18 contract/bundle checks, typecheck/lint/build and independent static review without findings. Evidence: docs/deployment/session-b-catalog-detail-read-2026-10-22.md.
- [?] Verify signed-session/Go/PostgreSQL acceptance once approved execution/isolated identities are available; P0 runtime acceptance and browser/Python execution remain BLOCKED.

### Session B — supplier catalog choice search
- [x] Connect literal server name search to the existing paginated supplier chooser; preserve selected supplier, detail/terms drafts and immutable retry through changed/cleared searches; reset tenant state and quarantine denied choices until explicit successful retry.
- [x] Verify 846 web tests / 52 files, 18 contract/bundle checks, typecheck/lint/build and independent static review without findings. Evidence: docs/deployment/session-b-supplier-choice-search-2026-10-22.md.
- [?] Verify search/paging/recovery using approved browser/Go execution and designated signed identities against a restricted isolated database; existing application-control and identity blockers remain. P0 and Phase 3 are not complete.

### Session B — supplier terms read recovery
- [x] Validate saved terms pages by tenant/supplier/pair/value and server paging before render; conceal stale/loading/paused/error snapshots, add explicit retry/first-page refresh, and preserve immutable write attempts.
- [x] Verify malformed/foreign/invalid-paging/read-recovery interactions: 838 web tests / 51 files, 18 contract/bundle checks and typecheck/lint/build pass. Evidence: docs/deployment/session-b-supplier-terms-read-2026-10-22.md.
- [?] Verify terms reads/recovery/paging with approved browser/Go execution, restricted isolated database and designated signed identities; Python/Go application-control blockers remain.

### Session B — supplier terms safe retry
- [x] Preserve exact immutable supplier/product terms replacements and idempotency keys across uncertainty/remounts; serialize supplier writes, validate confirmations, and recheck current catalog authority without adding a backend version guarantee.
- [x] Verify retry/remount/late-response/denial/role/response guards: 819 web tests / 50 files, 18 contract/bundle checks, typecheck/lint/build and independent static review with no findings. Evidence: docs/deployment/session-b-supplier-term-recovery-2026-10-22.md.
- [?] Verify same-key audit/outbox replay, authority/tenant/branch changes and saved-order invariants against isolated Go/PostgreSQL/race/signed sessions; Go/Python/browser execution and designated identities remain BLOCKED.

### Session B — reference choice read recovery
- [x] Validate malformed reference-list envelopes/rows before selector rendering/infinite-pagination evaluation; preserve saved selection and normal later-page retry. Conceal cached/saved choice labels and disable selection after 401/403 until explicit successful refresh.
- [x] Verify 808 web tests, 18 contract/bundle checks, typecheck/lint/build and read-only static review with no findings. Evidence: docs/deployment/session-b-reference-recovery-2026-10-22.md.
- [?] Run Python-supervised browser and Go/signed-session acceptance only after approved execution and identities are available; current application-control blockers remain.

### Session B — product directory search
- [x] Expose existing server SKU/name search in Product Directory and combine it with category filtering; preserve ILIKE semantics/spaces, stable paging, tenant resets and mutation recovery.
- [x] Verify search/filter/pagination/cancellation/error interactions: 795 web tests, 18 contract/bundle checks and typecheck/lint/build pass. Evidence: docs/deployment/session-b-product-search-2026-10-22.md.
- [?] Execute updated browser/Go/signed-session acceptance after approved execution/identities are available. Python-supervised browser and Go tests remain BLOCKED by application-control restrictions; no bypass or interpreter substitution.

### Session B — product category filtering
- [x] Add tenant-scoped existing-category/uncategorized product list filtering before pagination, preserving existing product search semantics and mutation recovery; local SQL/frontend scope only.
- [x] Verify production SQL with restricted login (36 checks), complete paginated category choices and filter recovery (792 web tests), contracts/bundle (18), typecheck/lint/build and Go build/vet. Evidence: docs/deployment/session-b-category-filter-2026-10-22.md.
- [?] Execute updated intercepted browser cases and Python regressions once the repository Python interpreter has an administrator-approved execution path. A new Windows Application Control denial prevents the supervisor from starting; do not retry or switch interpreters to bypass policy. Prior browser/Python passes do not accept this category milestone.
- [?] Execute Go parser/full-handler/RBAC/race and signed-session acceptance after an approved Go execution environment and isolated identities are available; SQL evidence does not substitute for handler verification.

### Session B — supplier directory search
- [x] Add literal case-insensitive supplier name search to the existing tenant-scoped list API and directory, preserving stable paging, read permissions and all mutation/retry behavior.
- [x] Verify bounded query input/UI recovery locally; 780 web, 48 Python, 17 contract/bundle, 8 intercepted browser and 34 isolated SQL checks pass; Go build/vet pass. Evidence: docs/deployment/session-b-supplier-search-2026-10-22.md. Full parser/handler/RBAC acceptance remains blocked below.
- [?] Execute full-handler Go/RBAC/race and signed-session acceptance after an approved Go execution environment and designated isolated database/identities are available; do not treat SQL or interception as API acceptance.

### Session B — P0 database security checkpoint
- [x] Implement source fixes for A-001 runtime credential fallback/role enforcement and A-002 receipt-item grants; local SQL/build scope only, not shared-runtime acceptance. FORCE RLS retained; all database checks isolated from Session A.
- [x] Verify fresh/populated-14 upgrade SQL grants, restricted-login receipt reads/inserts, tenant denial, append-only ledger and rollback: 72 checks each; final pinned baseline/patched assessment complete (8 checks), human review required. Python 40/infra 17/receipt source 3 and Go build/vet pass. Evidence: docs/deployment/session-b-database-security-2026-10-22.md.
- [?] Verify Go startup/application receiving, branch restrictions, idempotency/concurrency/race and authenticated restricted-runtime rollout. Fresh native Go/API acceptance, full suite and vet pass; race is blocked by the host's missing C compiler, and designated identities/coordinated runtime replacement are still required. Do not declare P0 resolved.
- [?] Re-run isolated SQL security checks when the approved Docker Engine is available; installed Docker client is accessible outside the filesystem sandbox, but dockerDesktopLinuxEngine pipe is absent. Do not start/restart shared services. Python verifier/environment/SQL-parameter unit tests now run (50 passed); this does not execute SQL or the browser supervisor.

### Session B — catalog directory pagination
- [x] Replace first-page-only summaries with independent bounded product/supplier directories using existing limit/offset APIs; validate tenant-owned rows, use lookahead for more pages, reset tenant state and conceal stale/error snapshots.
- [x] Verify navigation, first-page refresh, empty/error/denied/paused states, malformed/foreign data, read-only presentation, locale switching and responsive keyboard browsing; preserve creation/edit same-key recovery. Local checks: 765 web tests, 8 intercepted browser cases, build/lint and 16 contract/bundle checks pass.
- [x] Record bounded local results in docs/deployment/session-b-catalog-directory-2026-10-22.md; Phase 3 remains IN_PROGRESS. Next safe task: repair verification runner credential separation.
- [?] Accept directory paging against signed sessions/restricted API/PostgreSQL and tenant/role revocation; requires approved Go execution, isolated test DB and designated identities.

### Session B — restricted verification runner credentials
- [x] Supply an explicit restricted runtime URL to the BFF fixture, require matching isolated database targets and separate credentials, and limit credential inheritance by process.
- [x] Verify fail-closed configuration, secret redaction and process credential boundaries: final 48 Python tests and 8 supervised intercepted Catalog cases pass. Evidence: docs/deployment/session-b-verification-credentials-2026-10-22.md. Full Go/BFF execution remains BLOCKED; P0 is not resolved.

### Session B — catalog metadata read recovery
- [x] Reproduce and fix metadata rendering crashes from malformed list responses at the API read boundary; retain existing error/retry UI and preserve edit recovery.
- [x] Verify malformed products/categories/barcodes/units, explicit recovery and Catalog integration: 775 web tests, build/lint, 16 contract/bundle checks and 8 intercepted browser cases pass. Evidence: docs/deployment/session-b-catalog-read-recovery-2026-10-22.md; backend acceptance remains BLOCKED.

### Session B — Phase 3 edit lifecycle recovery
- [x] Preserve product/supplier edit payloads, expected snapshots and idempotency keys through uncertain outcomes/remounts; lock replacement/discard/reload, recheck current catalog access, validate confirmations and preserve definitive conflict reload. Local evidence: 42 new regressions, 744 web tests, typecheck/lint/build, Go build/vet, 16 contract/bundle checks and 6 isolated intercepted browser checks pass.
- [x] Implement archive/restore lifecycle, status-filtered directories, active-reference guards and recovery-safe UI actions; keep Phase 3 IN_PROGRESS. See docs/workflows/catalog-lifecycle.md, docs/workflows/catalog-archive-readiness.md and docs/deployment/session-b-catalog-archive-restore-2026-10-22.md. Runtime acceptance remains blocked.
- [?] Accept edit recovery against real signed identities and isolated PostgreSQL/race, including original same-key replay, one audit/outbox event, later remote changes, changed authority and existing stock/order snapshots. Requires approved Go execution, Session B-owned database and designated identities; preserve Session A environment/evidence/fixtures.
- [x] Complete local catalog-directory pagination, supplier search, category/status filtering and archive/restore using existing stable list contracts plus migration 000016. P0 runtime and signed-session/PostgreSQL acceptance remain separate.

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
- [x] Map archive/restore dependencies and acceptance gaps from current catalog, planning, purchase, transfer, replenishment, counts and history sources; implement the settled lifecycle boundaries. Source/acceptance register: docs/workflows/catalog-archive-readiness.md.
- [/] Complete remaining product/supplier lifecycle acceptance before dependent import/procurement/reporting; archive/restore source behavior is present, while restricted PostgreSQL/RBAC/concurrency and downstream receiving checks await an isolated runtime. Supplier terms use explicit replacement; supplier/product expected-value guards remain separate from lifecycle versions.
- [x] Implement native Excel parsing through the existing review/UUID contract without an external parser dependency. Bound ZIP expansion/worksheet dimensions; define cancellation/deadline, exact number/string/date handling, cached-formula policy and first-visible-sheet selection. Verified with focused parser tests and web typecheck/lint; dependency registry/advisory/download approval is not applicable because no parser was installed.
- [/] Complete server import-job lifecycle and downstream reconciliation: implement synchronous atomic processing/commit, persisted counts/completion time and honest legacy history; verify migration upgrade/downgrade, replay, duplicate counts and stock invariance against an owned isolated PostgreSQL runtime. Real signed-session/browser/race acceptance remains open.
- [x] Verify the bounded synchronous import lifecycle and legacy-null history: focused native PostgreSQL handler/migration runs and an earlier full non-race Go run passed; final web 1266/1266, intercepted browser 6 passed/1 real-session skipped, verification scripts 61/61, sqlc/contracts drift, typecheck/lint/build and bundle 3/3 passed. Evidence: `docs/deployment/server-import-job-lifecycle-2026-10-24.md`.
- [?] Re-run final full Go import acceptance after administrator review of the new Application Control denial (`application.test.exe`, `server.test.exe`, `e2e.test.exe`); the final refresh passed database tests, vet and build but could not execute those packages. No blocked retry. Race also needs an approved C toolchain, and real browser acceptance needs designated Cognito administrator/branch-restricted identities.
- [ ] Complete purchasing requests, consolidation and supplier confirmation.

### Remaining product scope (phases 2, 4, 6–8, 11–13)
- [x] Add and deploy private daily forecast analysis at 07:15 Asia/Bangkok (UTC business-day boundary), with current complete sales only, per-series replay protection, saved Bedrock evidence, unchanged stock, failure recovery and verified tenant isolation. Stack `StockSenseStagingForecast` is `UPDATE_COMPLETE`, schedule is enabled, preview and real invocation passed, and DLQ/alarms are healthy. Current historical/gapped data produced `eligible=0`, so no Bedrock call or forecast write occurred; the freshness gate will process eligible current series on the next run. Evidence: `docs/deployment/daily-forecast-2026-10-25.md`.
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

The fresh import lifecycle focused and full non-race Go/PostgreSQL runs passed on 2026-10-24. After generated-model reconciliation, the final full refresh was blocked by new host Application Control denials on `application.test.exe`, `server.test.exe` and `e2e.test.exe`; database tests, `go vet ./...` and `go build ./...` passed in that run. Resume blocked executable checks only after administrator review or explicit approval of a suitable execution environment. Do not retry blocked executables, weaken security or silently switch environments. Historical Windows race passes do not satisfy newer race/runtime gates. Evidence: `docs/deployment/server-import-job-lifecycle-2026-10-24.md`.

Native PostgreSQL isolation is executable: owned 16.15 clusters have passed SQL security, handler, migration upgrade/downgrade and full non-race Go checks with separate owner/restricted runtime credentials, followed by graceful cleanup. The earlier shared-startup/unavailable-port blockers are superseded; the historical `migrate.exe` denial is not an approved retry. Existing shared URLs remain unset; the isolated harness generates its own credentials and does not load shared `.env` files.

The repository Python interpreter (`services/ai-worker/.venv/Scripts/python.exe`) now executes verification scripts (61 passed), owned native PostgreSQL supervision and presentation-only browser supervision (6 import cases passed). Earlier interpreter denials remain historical evidence. Presentation interception does not accept real Cognito or authenticated end-to-end persistence; designated identity gates remain. Preserve historical failures and do not switch binaries to evade policy.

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
| 5 | CSV/Excel import and reconciliation | IN_PROGRESS | Strict UTF-8 CSV/bounded native XLSX review, exact saved references and persisted synchronous lifecycle/history are implemented; focused native PostgreSQL handler/migration and earlier full non-race Go checks pass. Final full refresh has new Application Control denials; real Cognito/race and broader background lifecycle remain open |
| 6 | Synthetic generator, forecasting | IN_PROGRESS | Real worker/chronological evaluation, opt-in scenarios and offline provenance-labeled evaluation reports locally verified; real-data evaluation and model operations pending |
| 7 | Risk intelligence | IN_PROGRESS | Time-indexed reservations, POs, dated in-transit remainder verified; shelf/overstock/lead alerts pending |
| 8 | Optimization and simulation | IN_PROGRESS | Ranked timed alternatives, source-safe/lead-time simulation and released-incoming deduplication verified through real worker/browser flows; full constrained what-if pending |
| 9 | Purchasing intelligence | IN_PROGRESS | Server-priced MOQ/pack/exact-cost lifecycle and partial receipts verified; requests/consolidation/confirmation pending |
| 10 | Configurable approvals | COMPLETED_LOCAL | Ordered steps, expiry, authority revalidation, mandatory version/step guards, paginated inbox/history, policy creation, versioned edit/deactivate/reactivate lifecycle, paginated branch selection, category conditions, and risk conditions verified |
| 11 | Transfers, replenishment, receiving | IN_PROGRESS | Policy-matched ordered transfer approval, final-approval reservations, version/branch/authority guards and real browser lifecycle verified; picking/packing and remaining operational surfaces pending |
| 12 | Dashboard and analytics | IN_PROGRESS | Actual inventory/PO/movement aggregates; full historical/effectiveness reports pending |
| 13 | POS connector and SaaS hardening | IN_PROGRESS | FORCE RLS, branch/RBAC and scope-bound idempotency verified; signed connector/outbox delivery pending |
| 14 | AWS IaC and operations | IN_PROGRESS | Staging Foundation/Bootstrap/Application/frontend and isolated artifact delivery deployed; runtime boundaries pass, worker HIGH findings and signed-session/production operations remain open |
| 15 | Security, integration, reliability/E2E | IN_PROGRESS | Real BFF/API/PostgreSQL/worker browser flow, local security regressions and Windows/PostgreSQL race suite pass; production recovery/load and external gates pending |
| 16 | Readiness and release review | IN_PROGRESS | Staging and manual delivery evidence maintained; production readiness remains open pending signed acceptance, worker remediation, browser E2E and recovery/release gates |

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
| CSV/Excel encoding | Locally verified bounded bytes/fatal UTF-8, BOM/Thai identifiers, malformed-file recovery and bounded native XLSX ZIP/XML parsing; backend acceptance remains open. | `docs/deployment/csv-encoding-2026-10-20.md`; `docs/deployment/native-excel-import-2026-10-24.md` |
| Worker boundaries | Locally verified calendar-horizon validation and safe 401 for non-ASCII authorization rather than a disconnect. | `docs/deployment/worker-boundaries-2026-10-20.md` |
| Chart delivery | Locally verified optional Recharts loading only for supplied history with disclosure/module-failure fallback; real historical analytics remain open. | `docs/deployment/chart-bundle-2026-10-20.md` |
| Route delivery | Locally verified lazy routes preserve SessionGate/Shell/navigation/sign-out and stale-resolution recovery; no runtime performance claim. | `docs/deployment/route-bundle-2026-10-20.md` |
| Forecast fixtures | Opt-in generator v1.2 intermittent-weekly/final-28-day promotion scenarios, unchanged baseline/reference CSVs, canonical dates and real model integration locally verified; no operational DB import. | `docs/deployment/forecast-fixtures-2026-10-20.md` |
| SKU/barcode references | Locally verified complete bounded tenant indexes, exact matching, original-code/UUID review and stale-read isolation; real CSV replay remains unexecuted. | `docs/deployment/import-references-2026-10-20.md` |
| Cross-service baseline | Historical evidence only; preserve failures, skips and unresolved gates. The 2026-10-19 npm audit is historical, not a current supply-chain safety guarantee. | `docs/deployment/verification-2026-10-20.md` |
| CSV backend regressions | Pending execution in an approved environment, not accepted by frontend presentation checks. | `docs/deployment/csv-import-regressions-2026-10-20.md` |
| Ubuntu execution preparation | Manual-only workflow prepared; approvals and CI secret provisioning remain pending. | `docs/deployment/ubuntu-race-postgres.md` |
| Host execution diagnosis | Smart App Control identified; administrator review request remains unsent; no bypass or alternate environment authorized. | `docs/deployment/windows-application-control-review-2026-10-20.md` |
### Website audit remediation
- [x] Isolate reference-selector cache contracts and restore branch/location choices; preserve denial, validation and retained requests. Coexistence regression and local browser checks pass.
- [x] Replace manual product UUID entry in PO revisions; show authorized receipt/transfer product identities and page operational reference choices. Saved out-of-page products survive removing earlier lines; Chromium reaches product 105.
- [x] Show saved forecast names, daily quantities and limitations; format recommendation costs with actual organization currency and render selected explanation facts without raw JSON.
- [x] Add recoverable session errors and replenishment pagination; fix mobile footer sizing, audited static Thai copy and initial catalog/font loading. Browser footer copy is 19.19 px instead of 352 px; initial JS 845.69 → 743.05 kB, with the existing size warning retained.
- [x] Verify first-batch full web regressions 1,445/1,445, lint/typecheck/build, contracts, bundle 3/3, Chromium route matrix 128/128 and focused EN/TH desktop/mobile checks 36/36. Independent review finding fixed after RED; diff whitespace passes. Evidence and limitations: `docs/ux/website-remediation.md`. Local intercepted APIs only; no live Cognito/PostgreSQL/paid AI acceptance or deployment.
- [x] Convert remaining quantity inputs/displays to product units and supplier prices to currency amounts; preserve exact integer thousandth/minor-unit API values, limits and immutable retries. Exact decimal, currency-precision and large-integer regressions pass; browser checks cover EN/TH desktop/mobile.
- [x] Add multi-line create/receiving forms with duplicate-product validation and existing atomic/idempotent mutation contracts. Browser checks cover duplicate rejection, exact conversion, receipt retry body and idempotency-key retention.
- [x] Add forecast-history API/UI pagination beyond latest 100; verify server tenant/branch scopes and page continuation. Contract and browser checks reach offsets 0, 20, 40, 60, 80, 100 and 120.
- [x] Replace remaining primary document/account UUID displays using real names or server-issued document references; resolve authorized account branch names and preserve copyable technical IDs. Technical IDs remain available only in explicit details/copy controls; no names or references are invented.
- [x] Measure remaining initial-load performance and translate supported server limitation/caveat vocabulary; current bundle warning and arbitrary server prose remain visible limitations. Build reports a 714.29 kB initial entry and retains Vite's >500 kB warning; no Core Web Vitals claim is made.

### Low-stock health and in-app notifications
- [x] Add server-owned stock health levels, explicit missing-data state, authorized branch summaries and stock-alert persistence/acknowledgment; verify thresholds, transitions and tenant isolation against PostgreSQL.
- [x] Add Dashboard health counts/bar, inventory severity rails, organization-wide risk view and notification links with TH/EN, loading/error/empty and keyboard states.
- [x] Verify focused regressions, full web/API checks, OpenAPI generation, migration rollback and browser desktop/mobile flow; review the complete task diff.
