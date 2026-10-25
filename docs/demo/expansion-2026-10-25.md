# Demo expansion and dashboard sales breakdowns

## Saved website data

Site: <https://d2j4h8wckxlww0.cloudfront.net>. Select **StockSense Video Demo THB** (`956c2adc-2f0d-47c4-8efc-26f13bd2dd7c`).

Added ten synthetic products: milk, instant coffee, green tea, orange juice, potato chips, biscuits, canned tuna, cooking oil, sugar and detergent. There are now **13 products**, assigned to **five categories**. The original three products were also categorized.

Added 540 synthetic daily sales observations per branch, covering 2026-09-01 through 2026-10-24. The two new imports committed 1,080 observations with zero duplicates. Together with the original imports, the organization now has **1,404 observations**, representing **50,142 product units sold** across two branches.

Saved data were independently read back at `2026-10-25T15:24:34Z`: 13 products, five categories, four committed imports, no duplicates, and the expected dashboard quantity. Stock remains 2,265 units with six movements; the purchase and transfer documents remain drafts. No opening stock for the ten new products was added. Other organizations were not modified.

Local evidence: `.local/demo-web-import-20261025/expansion/plan.json`, `result.json`, `verification-persisted.json`. Deterministic keys preserve retries; a 429 response on the initial attempt was followed by paced reconciliation of saved records.

## Dashboard change prepared locally

The deployed dashboard previously displayed permanent empty states for product rankings, branch sales and category shares. The prepared API now aggregates actual sales within the selected organization and authorized branches, joins tenant-owned product/branch/category identities and returns:

- `best_selling_products`: ten products, ranked by quantity; ties use SKU and product ID. Shares use all authorized products as the denominator.
- `sales_by_branch`: branch quantities and shares.
- `sales_by_category`: quantities and shares using current product categories; uncategorized products remain an explicit null bucket.

Quantities remain integer thousandths. Shares are rounded integer basis points computed in PostgreSQL. The UI formats these values into product units and percentages; these are quantity shares, not monetary revenue. Empty and zero-sales cases remain explicit. Thai/English labels, accessible category meters and tables work at desktop/mobile widths; the percentage column fits without horizontal scrolling.

Expected quantities reconciled from the saved synthetic payloads (verification oracle, not deployed dashboard output):

| Branch | Product units sold |
| --- | ---: |
| BKK-01 | 28,841 |
| CM-01 | 21,301 |

| Category | Product units sold |
| --- | ---: |
| เครื่องดื่ม | 18,680 |
| ขนมและของว่าง | 13,583 |
| อาหารแห้งและเครื่องปรุง | 11,988 |
| นมและผลิตภัณฑ์นม | 3,956 |
| ของใช้ในครัวเรือน | 1,935 |

The highest-quantity product in the synthetic payloads is `DEMO-CHIPS-50`, with 8,060 units. These figures do not establish real-world sales performance.

## Checks

- RED: the new web regression failed because saved rankings were absent; the PostgreSQL regression failed because `best_selling_products` was missing. A later browser regression reproduced the clipped percentage column in all four locale/width cases before the CSS fix.
- `npm run test --workspace @stocksense/web -- src/features/dashboard`: 16/16 passed.
- `services\ai-worker\.venv\Scripts\python.exe .local/verify-stock-alerts.py TestDashboard`: all four dashboard integration tests passed against disposable PostgreSQL. Includes foreign-tenant exclusion, restricted-branch scope, reconciliation, null categories, empty/zero sales and top-ten denominator checks.
- `services\ai-worker\.venv\Scripts\python.exe .local/verify-stock-alerts.py ALL`: 171 top-level passes, two intentional opt-in skips (live worker and signed browser fixture). This run did not use the race detector.
- Full working-tree web suite: 1,554/1,554 passed. The isolated release candidate excludes concurrent unrelated changes and separately passes 1,547/1,547.
- The exact isolated API candidate separately passes 171 top-level tests with the same two intentional skips; evidence: `.local/verify/native-sql-09a6d44f420d448cb29f0ba115d0ff18/`. Candidate source hashes, both ZIP CRCs, artifact hashes and Linux arm64 ELF identity were verified.
- `npm run typecheck`, `npm run lint`, `npm run contracts`, and `go vet ./...` with workspace-local `GOCACHE`: passed. The first vet attempt was blocked by the default external cache permissions; no security controls were changed.
- `services\ai-worker\.venv\Scripts\python.exe scripts/verify_local.py web-ui --spec dashboard-bundle.spec.ts --port 4193 --timeout 120`: final Chromium run 8/8 passed, including EN/TH at 1440/390px. These browser responses were intercepted presentation fixtures; they do not establish live aggregate acceptance. Earlier stale expectations were corrected to product units and the current account-menu/error-navigation flow, preserving the intended assertions.
- Isolated candidate `npm run build`: passed, retaining Vite's existing large-chunk warning. Linux arm64 Lambda build and package verification passed. Task diff whitespace check passed.

Browser evidence: `.local/verify/20261025T222908-903634e9/`. API evidence: `.local/verify/native-sql-8d611890861a415a84e265dccdc998e9/`. Build/test logs: `.local/demo-web-import-20261025/expansion/`.

## Concrete release candidate; publication pending

Source is an isolated snapshot of `e2087fb724fdbac25c558df1c897ebe9862526b2` with eleven task-owned source/test/contract files overlaid. Unrelated concurrent working-tree changes are excluded. No branch or commit was created.

Candidate artifacts are under `.local/demo-web-import-20261025/expansion/`:

- `web-dist.zip`: 38 website objects, SHA-256 `169a4b8ae7a6b9cc4e028a0b6d8518549fbbe7742deeef1c1443917986dea700`.
- `api-lambda.zip`: Linux arm64 bootstrap and the hash-verified existing RDS CA bundle, SHA-256 `3d1afb1ce05ef0ef799dfae9b10605ed37f6351dcf7b81f531eb8726a49d99dc`.
- `release-manifest.json`: exact overlaid source and built website file hashes.

Proposed destination: the existing AWS staging account `163362228763`, region `ap-southeast-1`, serving the CloudFront site above. Publish only the prepared frontend/API artifacts; no schema migration, infrastructure expansion or additional business-data mutation is needed. Verify the three aggregates through the normal signed session afterward.

**The ten products and their sales are already saved on the website. The three dashboard components are implemented and locally verified but have not been deployed.** Project `AGENTS.md` requires approval before deployment; publication awaits that approval.
