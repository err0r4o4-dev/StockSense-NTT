# Real retail datasets for StockSense

Prepared locally on 2026-10-25 Asia/Bangkok. No operational API requests, PostgreSQL changes, cloud resources or deployments were performed. Official Kaggle CLI 2.2.5 was obtained through an isolated uv tool environment; the AI worker environment was not changed. Raw data and generated files are under Git-ignored `.local/datasets/`. Existing synthetic generators were previously removed; this tooling prepares source observations and does not restore automatic seeding.

## Acquisition and terms

| Source | Executed result | Terms/provenance |
| --- | --- | --- |
| [Walmart M5](https://www.kaggle.com/competitions/m5-forecasting-accuracy/data) | **DOWNLOADED, PREPARED, VALIDATED**: official archive 48,009,163 bytes; SHA-256 `0349ba38a2efd30d0f5acc6394c1110e140e1a990c650d7b5ca44c5b25dd12f5`. | Official archive and member hashes/CRC are in `.local/datasets/m5/raw/extraction-provenance.json`. License is Subject to Competition Rules; rules permit competition/academic/education/non-commercial use and restrict redistribution. Raw and prepared data remain Git-ignored. |
| [Corporación Favorita](https://www.kaggle.com/competitions/favorita-grocery-sales-forecasting/data) | **DOWNLOADED, FULLY PREPARED AND VALIDATED**: official authenticated CLI succeeded on 2026-10-25; ZIP 480,014,675 bytes, SHA-256 `dfd22643758ca70d61874f79f9a4065a2d3e964fd012c6481796f5fa086d46af`. | ZIP CRC and all eight member names/sizes match the official file list. All raw CSVs extracted and hashed locally. Earlier 403/network errors are historical and superseded. Evidence: `.local/datasets/favorita-download-attempt-20261025T013246Z.json` and `favorita/raw/archive-validation.json`. |
| [UCI Online Retail II](https://archive.ics.uci.edu/dataset/502/online+retail+ii) | **DOWNLOADED**, full official ZIP and both workbook sheets processed. | Official source page explicitly grants **CC BY 4.0**, [license](https://creativecommons.org/licenses/by/4.0/legalcode). Attribute Daqing Chen, *Online Retail II*, UCI Machine Learning Repository, [DOI 10.24432/C5CG6D](https://doi.org/10.24432/C5CG6D). This preparation changes/aggregates the original data; it is not endorsed by its creator. |

UCI download URL: `https://archive.ics.uci.edu/static/public/502/online+retail+ii.zip`. Retrieved at `2026-10-24T20:14:22.722962+00:00` (2026-10-25 in Bangkok), using Python urllib with certificate verification. The network sandbox initially blocked access. Escalated read/download access succeeded; Windows curl also encountered certificate-revocation-server unavailability, so no TLS checks were disabled.

| Unmodified artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| `uci/raw/online+retail+ii.zip` | 45,622,418 | `572e36277c2390fbfde10664750731e0a86f55e33470d91919085f0408e67bfb` |
| ZIP member `online_retail_II.xlsx` | 45,622,278 | `bcbe73b35f5b7babf197fb0cb983a11f5d9ff929078d4aa53d171b1f2df2e980` |
| `uci/raw/dataset-api.json` | 2,832 | `ada567e65f3d9481518ad7228da51860c2d5f45dfa6c7efebee8196853735c78` |
| `uci/raw/source-page.html` | 85,208 | `69ea8966c4ce46afaf9b97ec1bbf647d9ef6146f3fc3620d03d28e3b092b547a` |

Source evidence: `.local/datasets/access-status.json`, `uci/raw/provenance.json`, saved official page/API. The authenticated Kaggle retry is recorded in `.local/datasets/kaggle-access-20261024T205608Z/access-check.json`, with official file-list JSON, SHA-256 hashes and the preserved earlier 401 access report. That retry returned 403 after authentication; later official downloads succeeded for both competitions, superseding the earlier access blockers. The UCI API describes the data as having no missing values, but the actual workbook measurements below contradict that description. Raw files contain original customer identifiers and stay local and ignored; derivatives omit those identifiers entirely.

M5 acquisition evidence is `.local/datasets/kaggle-download-attempt-20261024T214448Z.json`; extraction evidence is `.local/datasets/m5/raw/extraction-provenance.json`. The archive was downloaded through the official Kaggle CLI after access was granted, extracted with safe path checks, and the selected training file is `sales_train_evaluation.csv`. Favorita's successful retry is `.local/datasets/favorita-download-attempt-20261025T013246Z.json`; its archive SHA-256/CRC and extracted member SHA-256 records are under `.local/datasets/favorita/raw/`.

Hashes above are computed locally from the downloaded bytes; no independently published upstream checksum was available. ZIP member CRC was checked during complete reading. The row total also matches the official UCI metadata.

Initial free disk: 60,379,889,664 bytes; authenticated retry: 59,827,556,352 bytes free. Python 3.12, pandas, numpy, LightGBM and pytest were already available in `services/ai-worker/.venv`; Kaggle CLI 2.2.5 is now available through uv, while Firecrawl, openpyxl and xlrd were absent during preparation. XLSX reading uses streaming XML/ZIP from the standard library. The full Favorita continuation rechecked sufficient disk space and completed using bounded store spools, with raw data and prepared lineage/imports retained together. Its measured output and storage evidence appear below.

## Measured UCI profile

| Measurement | Actual result |
| --- | ---: |
| `Year 2009-2010` data rows | 525,461 |
| `Year 2010-2011` data rows | 541,910 |
| Total raw data rows | 1,067,371 |
| Original date range | 2009-12-01 through 2011-12-09 |
| Missing `Customer ID` | 243,007; retained when other transaction fields are valid |
| Missing `Description` | 4,382 |
| Missing Invoice / StockCode / Quantity / InvoiceDate / Price / Country | 0 each |
| Negative quantity rows | 22,950 |
| Invoice identifiers beginning with C (cancellations) | 19,494 |
| Negative price rows | 5 |
| Exact duplicate rows across sheets | 34,335 |
| Accepted transaction rows | 1,003,213 |
| Excluded transaction rows | 64,158 |
| Aggregated daily product observations | 531,048 |
| Accepted product SKUs | 4,877 |
| Source physical branches | Not provided |
| Inferred zero-demand days | **0** |
| Longest contiguous observed product run | 11 days |
| Runs meeting worker minimum 28 days | **0** |

Both sheets have exactly `Invoice, StockCode, Description, Quantity, InvoiceDate, Price, Customer ID, Country`. Excel serial timestamps use the workbook's 1900 date system; historical dates are retained. Duplicate detection includes all eight original fields, with invoice timestamps normalized to seconds, before customer identifiers are discarded. It conservatively keeps the first exact row and quarantines repeats; repeated identical lines might represent real repeated purchases, so this choice can reduce gross demand.

Mutually exclusive exclusion priority/counts: exact duplicate **34,335**, cancellation **19,104**, other negative return **3,393**, missing/non-merchandise identity **4,760**, missing description **1,605**, nonpositive retail price **961**. These reconcile with accepted rows to the complete input. Independent negative/cancellation/missingness counts overlap and must not be summed. Merchandise identity policy accepts five numeric stock-code characters with up to two letter suffixes, preserving leading zeroes and case; administrative codes are excluded.

Daily observations represent gross accepted positive sales, with refunds/cancellations separate. They are not net revenue, lost demand, physical stock or a complete operating calendar. `metadata/returns.csv` retains signed source quantities and exclusion status; repeated negative rows remain marked duplicates and must not be summed as additional returns.

## Measured M5 profile

The real M5 adapter processed **59,181,090** wide-cell observations from `sales_train_evaluation.csv`, covering **3,049** SKUs, **10** original stores and **30,490** store-item series from **2011-01-29 through 2016-05-22**. It preserved all **40,241,819** explicit zero-unit cells and inferred no zeros or dates. There were no negative quantities, duplicate series or missing identity/calendar values. All 30,490 series have a contiguous 1,941-day observed run; each exceeds the worker's 28-day minimum.

The `store/item/week` price join had **12,299,413** observations without a matching `sell_prices` row, but **0** unmatched observations had positive sales. Missing price was never converted to zero or used as supplier cost. Prepared output is `.local/datasets/m5/prepared-v1/` with **14,800** bounded UTF-8 sales CSVs; the manifest, lineage, catalog and member hashes are immutable local evidence. The source archive and expanded files remain outside Git.

## Measured Favorita profile and prepared scope

The official `train.csv` (4,997,452,288 bytes) was scanned completely using bounded memory and `Decimal`: **125,497,040 rows**, **4,036 observed item IDs**, **54 original stores**, **2013-01-01–2017-08-15**. Metadata contains 4,100 items; the remaining 64 were not observed in training. Source IDs are strictly increasing from 0 through 125,497,039, proving global source-ID uniqueness; exact store/item sets per ordered date prove no duplicate daily keys. There are 1,684 observed source dates and four absent calendar days across the range; missing sales dates/rows were not filled.

Measured quality: **7,795 negative sales rows** are separated in `favorita/full-returns-v1.csv`; **8,191,095 fractional quantity rows** occur in the source. **52,483 nonnegative quantities cannot be represented exactly as integer thousandths** and are excluded by the existing adapter policy without rounding. After these exclusions, 125,436,762 source rows were exported as observed daily demand and validated with the actual web parser. No explicit zero-sales rows or missing item/store joins were found. `onpromotion` is missing in **21,657,651** rows; its other values are False=96,028,767 and True=7,810,622. Other training columns have no missing values. Empty promotions stay empty. `oil.csv` has 43 missing `dcoilwtico` values; these are not imputed. Full schemas, dates and counts for all metadata/test/submission CSVs are in `favorita/metadata-profile-v1.json`; test/submission rows never become observed sales.

**Retained demonstration subset:** `.local/datasets/favorita/prepared-subset-v1/` contains **18,259 observations, 18 observed products, original store `1`, five bounded CSVs**, dated **2013-01-02–2017-08-15**. Selection fixed the lowest numeric store and lowest 20 metadata item identifiers before reading demand; two selected items have no observations. The selected raw view has 18,260 rows including one excluded return. Original source IDs/row numbers and unchanged values are traceable through `selection-v1/original-row-lineage.csv` and `selection-provenance.json`; all full raw files remain intact. The subset has 56 eligible observed runs of at least 28 days, with longest run 286 days, and no gap filling. Parser PASS: 18,259 rows, exact SKUs, global source-ID uniqueness, maximum CSV 400,286 bytes, estimated API body 952,520 bytes. A smaller three-product demo has 4,366 rows across two files under `evaluation-subset-v1/demo-import/`.

**Complete prepared output:** `.local/datasets/favorita/prepared-full-v1/` contains **125,436,762 observations, 4,036 products, 54 original stores and 31,385 bounded CSVs**, dated **2013-01-01–2017-08-15**. All 125,497,040 original training rows reconcile: 125,436,762 accepted + 7,795 returns + 52,483 precision exclusions. Actual web-parser validation passed for every file/row, artifact SHA-256, exact catalog SKU and global source-ID uniqueness; maximum CSV 405,371 bytes and estimated API request 955,230 bytes. Total prepared artifacts: 23,799,171,361 bytes. Continuity: 174,680 product/store series, 698,157 observed runs of at least 28 days, longest 364 days; no dates filled. Every separated return and its original train row was independently reconciled, and all raw input hashes were rechecked after export. Full lineage retains original IDs, original train row numbers and unmodified promotion values. Evidence: `favorita/full-completion-v1.json`, `full-stream-run-v1.json`, `parser-validation-full-v1.json` and `prepared-full-v1/manifest.json`.

The earlier disk blocker is resolved. This run started with 194,729,566,208 bytes free. The unchanged repository Favorita source adapter and `write_sales` use a local execution helper with strict source-ID/date-order checks, an exact daily-key set, store spools and bounded continuity state. A real 18,260-row comparison produced a byte-identical manifest and all artifact hashes; fixture tests additionally verify long runs and fail-closed duplicate/order handling. The actual web parser uses 256 disk partitions of the canonical 32-byte ID digest, then exact Set comparison one partition at a time; this is an exact comparison of the complete ID suffix, not a probabilistic duplicate check. Local execution helpers and their hashes are included in completion provenance.

The initial large-SQLite attempt was deliberately stopped after logging 9,990,000 inspected rows in favor of the verified streaming strategy. Its incomplete `.local/datasets/favorita/prepared-v1/` has no completed manifest and must not be imported. Historical storage estimates and partial outputs remain unchanged; no raw files were deleted. The full output and retained subset/demo share source IDs: use one reviewed scope and do not treat overlapping files as additional demand.

## Contracts and mappings

Only files listed in manifest `sales_files` are sales-import files. Their exact header is:

```csv
source_id,sku,date,quantity_milli
```

Select **SKU** mode in the existing importer. It resolves exact saved SKUs to real product UUIDs; branch UUID comes from the saved branch selector and organization from the authenticated organization context. No UUID is fabricated or supplied by these tools. Source IDs are deterministic `source:v1:` plus SHA-256 of compact UTF-8 JSON `[source, original_branch, original_sku, date]`. They are unique across prepared observations and stable between full files and demo subsets. Existing API source-ID uniqueness is organization-wide; replaying identical rows deduplicates, while changed observations conflict. Do not import a different retailer into that organization.

| Source | Product/SKU | Branch context | Date / quantity | Price and other metadata |
| --- | --- | --- | --- | --- |
| M5 | Original `item_id`; retain `id`, `dept_id`, `cat_id` | Original `store_id`, with `state_id` retained | Unpivot `d_*`; join `calendar.d` to original `date`; integer unit sales ×1000 | Join `sell_prices` on **store/item/wm_yr_wk**. Count unmatched observations and unmatched positive sales separately. Retain raw decimal retail prices, exact USD minor units when possible, calendar/events/SNAP metadata. Missing price never becomes zero price. |
| Favorita | Exact `item_nbr`; display label derived from source family and item number | Original `store_nbr`; retain stores/city/state/type/cluster | Exact `date`; stream original rows and spool by original store; `Decimal(unit_sales) ×1000` only when exactly integral | Preserve raw `onpromotion`, items, holidays, oil and transaction metadata if supplied. No observed selling price or supplier cost is available in these files. `source_unit` deliberately leaves fractional source units unspecified; kilograms are not assumed. |
| UCI | Exact `StockCode`; historical description chosen deterministically | **No physical branches supplied.** `online-channel` is a logical partition only; operator must approve its saved branch mapping. Country is not a branch. | Original invoice day; sum valid positive quantities ×1000 by SKU/day | Keep original Invoice and sheet/row lineage; retail Price is GBP, stored as an exact decimal and integer minor units only when representable. Customer identifiers are omitted from derivatives. |

For M5, evaluation training is preferred over validation training; they are never concatenated. Submission/test targets are not treated as observations. Duplicate store/item series and missing calendar keys fail. For Favorita, negatives are retained in returns metadata and excluded from demand; missing sales rows remain missing. Values finer than 0.001 source units are quarantined without rounding. Conflicting source IDs or duplicate accepted product/store/day keys fail rather than silently adding observations. Real-file profile and evaluation scopes are stated separately; Favorita full preparation is complete, while the retained AI measurement covers three subset series.

Retail prices are **not** supplier costs. No existing sales contract accepts a selling-price field, promotion, invoice or source store code, so those remain metadata sidecars. Sub-minor retail prices stay in raw decimal form with an explicit precision status; no rounded minor-unit value is invented. `catalog.csv` is a review catalog, not a supported bulk-product import endpoint. Historical description selection and Favorita display labels are transformations, not claims about a current retailer catalog.

In UCI, 112,897 original price numeric tokens do not convert exactly to integer pennies. This includes Excel serialization precision, so that flag does not establish that a retailer deliberately charged fractions of a penny. Their original values are preserved; otherwise valid demand remains accepted.

## Generated files and safe dry run

Use `.local/datasets/m5/prepared-v1/` for M5, `.local/datasets/uci/prepared-v3/` for UCI, and `.local/datasets/favorita/prepared-full-v1/` for complete Favorita. The smaller `prepared-subset-v1/` remains available for a limited demonstration. Favorita's `storage-pilot-v1` is measurement evidence only; do not import the pilot alongside the reviewed subset. Earlier immutable local preparation versions are retained as intermediate evidence.

- `manifest.json`: raw-input hashes, adapter version, profiles, schema, continuity and hashes/sizes of every derivative.
- `sales/online-channel/sales-00001.csv` through `sales-00133.csv`: 531,048 observations; 3,048–4,000 rows/file and 288,260–378,989 bytes/file.
- `catalog.csv`: 4,877 exact SKUs with historical names and units for review.
- `metadata/lineage.csv` and `metadata/returns.csv`: original transaction identifiers, signed original values, status and retail-price precision. These are **not sales import files**, and their size/row counts can exceed importer limits.
- `.local/datasets/uci/evaluation-v2/`: actual worker requests/results, a small `demo-import/catalog-review.csv` and `demo-import/sales/online-channel/sales-00001.csv` containing three selected products and 1,287 historical daily observations. Source IDs replay the full preparation exactly.
- `evaluation-v2/synthetic-scenarios.json`: Stockout/Overstock and Transfer/Purchase specifications, separately labeled synthetic and not executed.

Run from `D:\!Project\StockSense-NTT` in PowerShell:

```powershell
$taskPython = (Resolve-Path 'services/ai-worker/.venv/Scripts/python.exe').Path
& $taskPython scripts/prepare_retail_datasets.py validate --output '.local/datasets/uci/prepared-v3'
node .local/datasets/validate-parser.mjs '.local/datasets/uci/prepared-v3' '.local/datasets/uci/evaluation-v2'
& $taskPython scripts/prepare_retail_datasets.py validate --output '.local/datasets/m5/prepared-v1'
node .local/datasets/validate-parser-bounded.mjs '.local/datasets/m5/prepared-v1' '.local/datasets/m5/evaluation-v1' '.local/datasets/m5/parser-validation.json'
& $taskPython scripts/prepare_retail_datasets.py validate --output '.local/datasets/favorita/prepared-subset-v1'
node .local/datasets/validate-parser-bounded.mjs '.local/datasets/favorita/prepared-subset-v1' '.local/datasets/favorita/evaluation-subset-v1' '.local/datasets/favorita/parser-validation-subset-v1.json'
# Full Favorita validation uses bounded exact ID partitions; local files only.
node --max-old-space-size=768 .local/datasets/validate-favorita-full.mjs '.local/datasets/favorita/prepared-full-v1' '.local/datasets/favorita/evaluation-subset-v1' '.local/datasets/favorita/parser-validation-full-v1.json'
```

These commands are local-only dry runs. They check hashes, UTF-8, exact columns, quantity/date bounds, row/byte limits, global source-ID uniqueness and counts. The parser commands use the **actual web CSV parser**, check exact catalog SKU membership, estimate the serialized API body cap without usable UUIDs, and confirm that demo rows replay full-data IDs. The M5 command keeps its 59 million source IDs in a disk-backed SQLite index. They do not prove saved catalog resolution or current permissions.

For local UI preview after a demo context and catalog have been explicitly approved and saved:

1. Use the local application with a valid Cognito session. Select a dedicated **UCI Online Retail II** demo organization with GBP currency and an explicitly approved logical online-channel branch. Use distinct M5/USD and Favorita/USD organizations. Do not use production or staging contexts.
2. Create/review the three demo products using exact SKUs and names from `catalog-review.csv` only after approval for catalog writes. The tools have created no products or branches and have no saved UUIDs.
3. Open `/sales`, choose the saved branch, enter source label `UCI Online Retail II historical v3`, choose **SKU** mode and select the demo sales CSV. Review the locally parsed rows and resolved real product UUIDs.
4. Stop before the explicit import-confirmation action. There is **no server-side dry-run endpoint**. Review does not submit sales; confirmation writes observations and requires separate approval. Do not POST an SKU CSV directly to `/api/v1/sales/import`; its JSON contract requires real saved product/branch UUIDs.
5. If an import is later approved, submit each file once through the reviewed workflow and reconcile its inserted/duplicate counts. After an uncertain outcome, retry the original body/key or inspect saved import history before submitting again. Sales import itself does not adjust stock.

For a deterministic rebuild, choose a new output directory; existing prepared outputs are hash-checked and reused without rewriting. Changed raw input or changed derivative content is rejected. Example:

```powershell
& $taskPython scripts/prepare_retail_datasets.py prepare --source uci --raw '.local/datasets/uci/raw/online+retail+ii.zip' --output '.local/datasets/uci/prepared-review'
& $taskPython scripts/prepare_retail_datasets.py evaluate --prepared '.local/datasets/uci/prepared-review' --output '.local/datasets/uci/evaluation-review'
```

No historical dates are shifted. The operational Go API requires history through yesterday and rejects stale series; its continuity and recency checks remain unchanged. Consequently these old datasets cannot establish current forecasts, dashboard activity or live recommendation acceptance.

## Actual offline forecast results

The actual repository worker also ran on three complete real M5 series from the original `CA_1` store. Each used **1,934 training days (2011-01-29–2016-05-15)** and a separate **7-day outer holdout (2016-05-16–2016-05-22)**. The worker selected LightGBM for two series and seasonal-naive for one; candidate metrics below are independently measured on the same outer holdout.

| M5 SKU / branch | Worker model | Worker/outer MAE (units) | Worker/outer WAPE |
| --- | --- | ---: | ---: |
| `FOODS_1_001` / `CA_1` | `lightgbm` | 0.771571 | 540.100% |
| `FOODS_1_002` / `CA_1` | `lightgbm` | 0.635143 | 63.514% |
| `FOODS_1_003` / `CA_1` | `seasonal_naive` | 0.428571 | 60.000% |

The LightGBM candidate beat seasonal-naive on the first two series; seasonal-naive remained better on `FOODS_1_003`. Full predictions, requests, model versions and dependency/source hashes are in `.local/datasets/m5/evaluation-v1/report.json`. These are retrospective historical measurements, not live sales or a guarantee of future accuracy.

The existing repository `ai_worker.forecasting.forecast` ran on three coverage-selected 11-day observed runs. Training: **2009-12-01–04 (4 days)**; separate outer holdout: **2009-12-05–11 (7 days)**. Selection uses run length and original identifiers, never demand volume or holdout error. Every request contains only the training portion; no missing dates are filled.

| Original SKU | Actual worker model | Outer MAE (source units) | Outer WAPE |
| --- | --- | ---: | ---: |
| 15056BL | `fallback_last_observation` | 110.142857 | 81.157895% |
| 15056N | `fallback_last_observation` | 121.142857 | 97.583429% |
| 20679 | `fallback_last_observation` | 100.714286 | 85.558252% |

These are measured retrospective fallback errors, not LightGBM results. Worker-internal metrics are null because the history does not meet its 28-day selection threshold; outer errors above are calculated separately against actual held-out quantities. MAE in the worker's native thousandths is also saved. The poor errors and coverage-selected sample do not demonstrate forecasting quality. LightGBM versus seasonal-naive selection/backtesting is **SKIP** for UCI. At least 35 contiguous observed days are needed to retain 28 training days plus this separate seven-day holdout; measured M5 and selected Favorita series satisfy that requirement. Chronos weights/runtime were not downloaded or activated.

The actual worker also evaluated **three real Favorita subset series from original store `1`**, ranked by observed contiguous coverage within the preselected item scope. All have sufficient training for model selection; seven later days were withheld before worker-internal rolling selection. The selected worker model is fixed by training-only evaluation, not by which candidate wins the outer holdout.

| Favorita SKU / store | Training days | Separate outer holdout | Worker model | Outer MAE (source units) | Outer WAPE |
| --- | ---: | --- | --- | ---: | ---: |
| `105575` / `1` | 279 | 2016-12-18–2016-12-24 | LightGBM | 5.384143 | 39.672632% |
| `105574` / `1` | 138 | 2013-08-18–2013-08-24 | seasonal-naive | 2.857143 | 54.054054% |
| `105857` / `1` | 54 | 2013-06-23–2013-06-29 | seasonal-naive | 7.000000 | 89.090909% |

Full worker responses, candidate errors, training requests and code/dependency hashes are in `.local/datasets/favorita/evaluation-subset-v1/report.json`. These are sample historical measurements, not whole-retailer accuracy or live forecasts. Promotions are preserved as metadata but are not modeled by the current worker. Favorita synthetic stockout/overstock/transfer/purchase specifications are separately labeled in `evaluation-subset-v1/synthetic-scenarios.json`, use hypothetical inventory locations within the Favorita context, and have passed MOQ/pack checks; no operational actions were executed.

Synthetic scenario specifications use historical observed means as a clearly identified basis. Synthetic assumptions include zero destination stock, 90 days of excess stock, safety stock, hypothetical transfer locations/lead time/transport cost and a hypothetical supplier/cost/MOQ/pack size. Purchase quantities round up to the stated 1,000-milli pack and satisfy the stated MOQ; all three specifications were checked. They contain no operational UUIDs, do not claim observed inventory or supplier terms, and cannot be sent as API bodies. No risk calculation, transfer, purchase or stock mutation was executed against StockSense.

## Private S3 delivery (uploaded and verified)

The approved upload completed in a dedicated private S3 bucket, `stocksense-retail-datasets-163362228763-ap-southeast-1`, region `ap-southeast-1`. Prepared prefixes under `stocksense/retail/` are `m5/prepared-v1/`, `favorita/prepared-full-v1/` and `uci/prepared-v3/`. Raw archives remain local. Full procedure, examples, exact commands and the next import review are in [the S3 demo guide](retail-s3-demo.md).

| Prepared dataset | All files, including manifest and metadata | Bytes |
| --- | ---: | ---: |
| Favorita | 31,394 | 23,811,176,641 |
| M5 | 14,807 | 14,697,802,297 |
| UCI | 137 | 169,916,601 |

Local/S3 inventories match exactly. All **46,338 files / 38,678,895,539 bytes** passed full local hash validation against the immutable preparation manifest, S3 SHA-256, size, encryption and saved version checks. Five multipart objects were verified using their actual S3 part boundaries and composite SHA-256. Evidence: `.local/datasets/s3-artifacts-verified-20261025.json`; immutable private copy: `stocksense/retail/provenance/s3-artifacts-verified-20261025-0e671541bae6.json`.

The separate Favorita demo has five dataset/provenance objects (452,469 bytes). Read-back of its catalog and two CSVs matched hashes; the actual web parser passed 4,366 rows/three SKUs with unique IDs, unchanged dates, maximum CSV 401,025 bytes and estimated API body 953,213 bytes. A safe rerun of `scripts/retail-datasets-s3.ps1 -Dataset demo -ExpectedAccount 163362228763 -Execute` verified five objects and uploaded zero. The final script only supports demo writes into the existing protected bucket; it preserves objects and bucket settings. Its default mode is a deterministic local-only manifest preview. Full prepared S3 verification is available through `scripts/verify_retail_s3.py`.

Bucket controls are Block Public Access (all four flags), BucketOwnerEnforced, SSE-S3, Versioning and incomplete-multipart abort after the one-day eligibility threshold. Anonymous demo access returned 403. Two abandoned Favorita multipart attempts are waiting for that lifecycle to process; complete objects remain available. No operational import or staging/production database write occurred.

The actual uploaded prepared scope is **36.023 GiB**, replacing the earlier 42.234 GiB estimate. The official [Singapore pricing feed](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/ap-southeast-1/index.json), checked 2026-10-25, gives S3 Standard $0.025/GB-month for the first tier; [AWS bills binary GB](https://aws.amazon.com/s3/pricing/). Prepared storage is therefore about **$0.90/month** before versions, demo/provenance, requests, incomplete parts, transfer and taxes. Pricing snapshot: `.local/datasets/s3-pricing-20261025.json`. Access logging, CloudTrail data events and CloudWatch metrics are recommended before routine use, with a reviewed budget; paid monitoring was not enabled.

## Kaggle acquisition history and rerun commands

**Current status:** both M5 and Favorita downloads have succeeded through the official authenticated CLI. Favorita access was granted on the retry recorded at `2026-10-25T01:33:30Z`. All 403/rules and network failures below describe earlier attempts, not the current download state.

Earlier status: authentication works; do not generate or send another token. M5 access is now granted and its official archive has been downloaded and prepared. Favorita still returns the official 403 response below:

```text
403 Client Error: Forbidden for url: https://api.kaggle.com/v1/competitions.CompetitionApiService/DownloadDataFiles
You don't have access to this resource.
If this is a competition, you may need to accept its rules first at
  https://www.kaggle.com/competitions/<competition>/rules
```

The earlier Favorita rule/access gate is now passed by a successful official download. File listing alone was insufficient; the validated archive now establishes actual acquisition. No manual dataset download is needed.

On the user's follow-up authorization, both official downloads were retried and still returned 403; evidence: `.local/datasets/kaggle-retry-20261024T210124Z.json`. Browser control was attempted through CUA and both supported Playwright Chrome connections. CUA had no available browser; Chrome CDP lacked `DevToolsActivePort`, and the Playwright extension was absent. No extension was installed or browser security setting changed. Both rule URLs were sent to the default browser with `Start-Process`; page load and acceptance could not be verified. The remaining handoff is the rule/access step in Kaggle, not downloading dataset files manually.

Further official SDK diagnostics establish the exact server reason: **`RulesAcceptanceRequired`**, with message `You must accept this competition's rules before you'll be able to download files.` Both competitions return `user_has_entered=false` for the API account and license name **Subject to Competition Rules**. Saved source metadata and full rules: `.local/datasets/kaggle-diagnostics-20261024T212111Z.json`; rule-content hashes are in `retail-datasets-validation.json`. M5 rules section 7.A permits non-commercial, competition, academic research and education use; Favorita section 7.A similarly permits competition, academic/education and other non-commercial use. Both section 7.B restrict redistribution to nonparticipants. These terms do not establish permission for commercial or production use of StockSense data.

A fresh isolated Playwright browser can inspect public pages, although the user's signed-in browser still cannot be controlled. On both current **Data** pages, the top **Late Submission** control is disabled for signed-out visitors; no **Join Competition** control was observed. The file preview instead displays a **Competition Rules** panel with **Sign In**. On M5, **Download All** opens a menu containing **Download as zip**, which takes a signed-out visitor to login. These public observations do not establish the user's browser login state or the exact post-login acceptance UI. Screenshot of Favorita's current menu: `.local/datasets/kaggle-download-menu.png`. Firecrawl retrieval failed with `Unauthorized: Invalid token`; these findings come from the official SDK and local browser, not Firecrawl results.

M5 and Favorita download/extraction have passed. The commands below are reproduction references; preserve existing archives and immutable outputs rather than redownloading automatically. `--offline` applies to uv package resolution; the Kaggle CLI still uses the official network API. The already acquired CLI preserves the worker environment:

```powershell
Set-Location -LiteralPath 'D:\!Project\StockSense-NTT'
$taskPython = (Resolve-Path 'services/ai-worker/.venv/Scripts/python.exe').Path
$env:UV_CACHE_DIR = Join-Path (Get-Location) '.local/uv-cache'
$env:UV_TOOL_DIR = Join-Path (Get-Location) '.local/uv-tools'
New-Item -ItemType Directory -Force '.local/datasets/m5/raw', '.local/datasets/favorita/raw' | Out-Null
uv tool run --offline --no-env-file --python $taskPython --from kaggle kaggle competitions files -c m5-forecasting-accuracy
uv tool run --offline --no-env-file --python $taskPython --from kaggle kaggle competitions files -c favorita-grocery-sales-forecasting
uv tool run --offline --no-env-file --python $taskPython --from kaggle kaggle competitions download -c favorita-grocery-sales-forecasting -p '.local/datasets/favorita/raw'
if ($LASTEXITCODE -ne 0) { throw 'Favorita download blocked; stop before extraction.' }
```

If Kaggle returns a rules-acceptance error, stop and accept the official rules; do not use a mirror. Preserve competition archives and hash them before extraction:

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath '.local/datasets/favorita/raw/favorita-grocery-sales-forecasting.zip'
Expand-Archive -LiteralPath '.local/datasets/favorita/raw/favorita-grocery-sales-forecasting.zip' -DestinationPath '.local/datasets/favorita/raw/competition-files'
New-Item -ItemType Directory -Force '.local/datasets/favorita/raw/csv' | Out-Null
Get-ChildItem -LiteralPath '.local/datasets/favorita/raw/competition-files' -Filter '*.7z' -File | ForEach-Object {
    & tar.exe -xf $_.FullName -C '.local/datasets/favorita/raw/csv'
    if ($LASTEXITCODE -ne 0) { throw 'Archive extraction failed; preserve raw files and stop.' }
}
Get-PSDrive -Name D | Select-Object Name,Free
# Reproduction only: choose a NEW immutable output version; preserve prepared-full-v1.
& $taskPython .local/datasets/favorita_stream.py --raw '.local/datasets/favorita/raw/csv' --output '.local/datasets/favorita/prepared-full-v2' --evidence '.local/datasets/favorita/full-stream-run-v2.json'
node --max-old-space-size=768 .local/datasets/validate-favorita-full.mjs '.local/datasets/favorita/prepared-full-v2' '.local/datasets/favorita/evaluation-subset-v1' '.local/datasets/favorita/parser-validation-full-v2.json'
```

Windows `tar.exe` is bsdtar 3.8.9 with liblzma; all eight actual Favorita archives were safely extracted after verifying one expected flat CSV member per archive. Verify actual filenames/terms from authenticated `competitions files` output and stop on unexpected packaging, schemas or insufficient disk. Processing uses bounded streaming and disk-backed SQLite, but a full Favorita export can be large. `items.csv` and `stores.csv` joins are required, promotions remain in lineage, and only `train.csv` is treated as observed sales. Preserve oil/holidays/transactions files if available.

Use the bounded actual-parser command above for the full Favorita output; the generic Python validator retains its original in-memory global index and is unsuitable for this full-size validation. Retain the existing measured three-series subset evaluation. M5 and Favorita have complete preparation and actual-parser evidence; whole-retailer AI training/evaluation was not run. Any larger benchmark needs a separately bounded data selection and chronological holdouts.

## Verification and remaining boundaries

For the executable local import queue, blank saved-ID mapping templates and bounded CSV dry-run, see [retail-import-preflight.md](retail-import-preflight.md). The tool never submits API requests; saved-reference resolution and explicit operational import approval remain separate requirements.

Executed commands and final counts are recorded in `retail-datasets-validation.json`; full local logs are `.local/datasets/script-tests.log`, `worker-tests.log`, `import-tests-final.log` and `uci/prepare-v3.log`.

- **PASS:** source-specific preparation/evaluation regression tests, complete standard-library scripts suite, actual worker suite, focused web CSV/SKU/import tests, generated OpenAPI check, raw Git-ignore checks and diff whitespace check.
- **PASS:** complete UCI row reconciliation, raw/derivative hashes, no inferred dates, all generated sales file constraints and actual web-parser validation.
- **PASS:** M5 actual web parser validation over all 14,800 generated files and 59,181,090 observations. The cross-file `source_id` uniqueness index is disk-backed SQLite (`WITHOUT ROWID`), with a 924,175-byte maximum estimated API request body. The first unbounded JavaScript validator attempt stopped with `RangeError: Set maximum size exceeded`; that was a validator memory limit, and the bounded rerun passed.
- **PASS:** actual worker fallback inference and separately measured outer holdouts, with source/worker-code/dependency provenance saved locally.
- **PASS:** official CLI 2.2.5 authentication, both official file listings, M5 archive download/extraction, M5 preparation/manifest validation and bounded M5 worker evaluation. Credentials were neither displayed nor copied into this repository.
- **PASS:** Favorita official download, ZIP CRC/official member reconciliation, all raw CSV hashes, complete 125,497,040-row preparation into 125,436,762 observations/31,385 CSVs, exact full parser/global-ID validation, raw rehash and every return/original-row reconciliation. Retained three-series worker measurements remain subset-only. This continuation passed 12 existing preparation/evaluation regressions plus eight streaming/parser regressions. Earlier 403/network errors are superseded.
- **RESOLVED:** Favorita working space and bounded full export/validation. Historical incomplete SQLite output is retained as stopped-run evidence and excluded from imports.
- **PASS (AWS continuation):** private S3 prepared uploads, exact inventories, SHA-256/version/encryption verification of all 46,338 files (including five multipart objects), demo read-back through the actual web parser, and idempotent demo rerun. Retail regressions 12/12 and S3 integrity regressions 4/4 passed; actual Favorita worker replay reproduced all three earlier outer holdout metrics. See `retail-s3-demo.md` for commands and evidence.
- **SKIP:** UCI LightGBM selection due insufficient contiguous history; saved catalog UUID resolution, signed UI confirmation, operational imports, PostgreSQL integration and live risk/purchase/transfer acceptance remain outside this storage authorization. AWS compute was not provisioned for forecasting.

The final source review was performed by the main agent. Concurrent user-owned UI changes were preserved. No independent task agent, commit or branch was created.
