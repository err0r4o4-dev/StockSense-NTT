# Real retail datasets for StockSense

Prepared locally on 2026-10-25 Asia/Bangkok. No operational API requests, PostgreSQL changes, cloud resources or deployments were performed. Official Kaggle CLI 2.2.5 was obtained through an isolated uv tool environment; the AI worker environment was not changed. Raw data and generated files are under Git-ignored `.local/datasets/`. Existing synthetic generators were previously removed; this tooling prepares source observations and does not restore automatic seeding.

## Acquisition and terms

| Source | Executed result | Terms/provenance |
| --- | --- | --- |
| [Walmart M5](https://www.kaggle.com/competitions/m5-forecasting-accuracy/data) | **DOWNLOADED, PREPARED, VALIDATED**: official archive 48,009,163 bytes; SHA-256 `0349ba38a2efd30d0f5acc6394c1110e140e1a990c650d7b5ca44c5b25dd12f5`. | Official archive and member hashes/CRC are in `.local/datasets/m5/raw/extraction-provenance.json`. License is Subject to Competition Rules; rules permit competition/academic/education/non-commercial use and restrict redistribution. Raw and prepared data remain Git-ignored. |
| [Corporación Favorita](https://www.kaggle.com/competitions/favorita-grocery-sales-forecasting/data) | **AUTHENTICATED, DOWNLOAD BLOCKED**: latest network-permitted official download returned HTTP **403 Forbidden**, exit 1; no raw archive downloaded. A later retry was stopped by the local network sandbox before HTTP (`WinError 10013`). | Official SDK previously confirmed `RulesAcceptanceRequired`; the user's confirmation did not change the API account state for Favorita. Listed sizes are compressed `.7z` files, not expanded CSV sizes. Counts, dates, hashes and schemas remain unmeasured. Evidence: `.local/datasets/favorita-download-attempt-20261024T222706Z.json` and `.local/datasets/favorita-download-retry-20261025.json`. |
| [UCI Online Retail II](https://archive.ics.uci.edu/dataset/502/online+retail+ii) | **DOWNLOADED**, full official ZIP and both workbook sheets processed. | Official source page explicitly grants **CC BY 4.0**, [license](https://creativecommons.org/licenses/by/4.0/legalcode). Attribute Daqing Chen, *Online Retail II*, UCI Machine Learning Repository, [DOI 10.24432/C5CG6D](https://doi.org/10.24432/C5CG6D). This preparation changes/aggregates the original data; it is not endorsed by its creator. |

UCI download URL: `https://archive.ics.uci.edu/static/public/502/online+retail+ii.zip`. Retrieved at `2026-10-24T20:14:22.722962+00:00` (2026-10-25 in Bangkok), using Python urllib with certificate verification. The network sandbox initially blocked access. Escalated read/download access succeeded; Windows curl also encountered certificate-revocation-server unavailability, so no TLS checks were disabled.

| Unmodified artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| `uci/raw/online+retail+ii.zip` | 45,622,418 | `572e36277c2390fbfde10664750731e0a86f55e33470d91919085f0408e67bfb` |
| ZIP member `online_retail_II.xlsx` | 45,622,278 | `bcbe73b35f5b7babf197fb0cb983a11f5d9ff929078d4aa53d171b1f2df2e980` |
| `uci/raw/dataset-api.json` | 2,832 | `ada567e65f3d9481518ad7228da51860c2d5f45dfa6c7efebee8196853735c78` |
| `uci/raw/source-page.html` | 85,208 | `69ea8966c4ce46afaf9b97ec1bbf647d9ef6146f3fc3620d03d28e3b092b547a` |

Source evidence: `.local/datasets/access-status.json`, `uci/raw/provenance.json`, saved official page/API. The authenticated Kaggle retry is recorded in `.local/datasets/kaggle-access-20261024T205608Z/access-check.json`, with official file-list JSON, SHA-256 hashes and the preserved earlier 401 access report. Latest evidence is **403 after authentication**, superseding the earlier missing-credentials blocker. The UCI API describes the data as having no missing values, but the actual workbook measurements below contradict that description. Raw files contain original customer identifiers and stay local and ignored; derivatives omit those identifiers entirely.

M5 acquisition evidence is `.local/datasets/kaggle-download-attempt-20261024T214448Z.json`; extraction evidence is `.local/datasets/m5/raw/extraction-provenance.json`. The archive was downloaded through the official Kaggle CLI after access was granted, extracted with safe path checks, and the selected training file is `sales_train_evaluation.csv`. Favorita's latest retry is `.local/datasets/favorita-download-attempt-20261024T222706Z.json` and produced no file.

Hashes above are computed locally from the downloaded bytes; no independently published upstream checksum was available. ZIP member CRC was checked during complete reading. The row total also matches the official UCI metadata.

Initial free disk: 60,379,889,664 bytes; authenticated retry: 59,827,556,352 bytes free. Python 3.12, pandas, numpy, LightGBM and pytest were already available in `services/ai-worker/.venv`; Kaggle CLI 2.2.5 is now available through uv, while Firecrawl, openpyxl and xlrd were absent during preparation. XLSX reading uses streaming XML/ZIP from the standard library. Favorita's eventual full run needs another disk check: archive, expanded CSV, SQLite scratch, lineage and imports coexist during processing. Current free space is not a guarantee that the full Favorita preparation will fit.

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

## Contracts and mappings

Only files listed in manifest `sales_files` are sales-import files. Their exact header is:

```csv
source_id,sku,date,quantity_milli
```

Select **SKU** mode in the existing importer. It resolves exact saved SKUs to real product UUIDs; branch UUID comes from the saved branch selector and organization from the authenticated organization context. No UUID is fabricated or supplied by these tools. Source IDs are deterministic `source:v1:` plus SHA-256 of compact UTF-8 JSON `[source, original_branch, original_sku, date]`. They are unique across prepared observations and stable between full files and demo subsets. Existing API source-ID uniqueness is organization-wide; replaying identical rows deduplicates, while changed observations conflict. Do not import a different retailer into that organization.

| Source | Product/SKU | Branch context | Date / quantity | Price and other metadata |
| --- | --- | --- | --- | --- |
| M5 | Original `item_id`; retain `id`, `dept_id`, `cat_id` | Original `store_id`, with `state_id` retained | Unpivot `d_*`; join `calendar.d` to original `date`; integer unit sales ×1000 | Join `sell_prices` on **store/item/wm_yr_wk**. Count unmatched observations and unmatched positive sales separately. Retain raw decimal retail prices, exact USD minor units when possible, calendar/events/SNAP metadata. Missing price never becomes zero price. |
| Favorita | Exact `item_nbr`; display label derived from source family and item number | Original `store_nbr`; retain stores/city/state/type/cluster | Exact `date`; stream rows and commit scratch batches every 10,000; `Decimal(unit_sales) ×1000` only when exactly integral | Preserve raw `onpromotion`, items, holidays, oil and transaction metadata if supplied. No observed selling price or supplier cost is available in these files. `source_unit` deliberately leaves fractional source units unspecified; kilograms are not assumed. |
| UCI | Exact `StockCode`; historical description chosen deterministically | **No physical branches supplied.** `online-channel` is a logical partition only; operator must approve its saved branch mapping. Country is not a branch. | Original invoice day; sum valid positive quantities ×1000 by SKU/day | Keep original Invoice and sheet/row lineage; retail Price is GBP, stored as an exact decimal and integer minor units only when representable. Customer identifiers are omitted from derivatives. |

For M5, evaluation training is preferred over validation training; they are never concatenated. Submission/test targets are not treated as observations. Duplicate store/item series and missing calendar keys fail. For Favorita, negatives are retained in returns metadata and excluded from demand; missing sales rows remain missing. Values finer than 0.001 source units are quarantined without rounding. Conflicting source IDs or duplicate accepted product/store/day keys fail rather than silently adding observations. Future real-file profiles and price-join coverage are not claimed before authenticated execution.

Retail prices are **not** supplier costs. No existing sales contract accepts a selling-price field, promotion, invoice or source store code, so those remain metadata sidecars. Sub-minor retail prices stay in raw decimal form with an explicit precision status; no rounded minor-unit value is invented. `catalog.csv` is a review catalog, not a supported bulk-product import endpoint. Historical description selection and Favorita display labels are transformations, not claims about a current retailer catalog.

In UCI, 112,897 original price numeric tokens do not convert exactly to integer pennies. This includes Excel serialization precision, so that flag does not establish that a retailer deliberately charged fractions of a penny. Their original values are preserved; otherwise valid demand remains accepted.

## Generated files and safe dry run

Use `.local/datasets/m5/prepared-v1/` for the M5 review and `.local/datasets/uci/prepared-v3/` for UCI; Favorita has no prepared output because its official download remains blocked. Earlier immutable local preparation versions are retained as intermediate evidence.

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

These are measured retrospective fallback errors, not LightGBM results. Worker-internal metrics are null because the history does not meet its 28-day selection threshold; outer errors above are calculated separately against actual held-out quantities. MAE in the worker's native thousandths is also saved. The poor errors and coverage-selected sample do not demonstrate forecasting quality. LightGBM versus seasonal-naive selection/backtesting is **SKIP** for UCI. At least 35 contiguous observed days are needed to retain 28 training days plus this separate seven-day holdout; available M5/Favorita data must be checked after download. Chronos weights/runtime were not downloaded or activated.

Synthetic scenario specifications use historical observed means as a clearly identified basis. Synthetic assumptions include zero destination stock, 90 days of excess stock, safety stock, hypothetical transfer locations/lead time/transport cost and a hypothetical supplier/cost/MOQ/pack size. Purchase quantities round up to the stated 1,000-milli pack and satisfy the stated MOQ; all three specifications were checked. They contain no operational UUIDs, do not claim observed inventory or supplier terms, and cannot be sent as API bodies. No risk calculation, transfer, purchase or stock mutation was executed against StockSense.

## Resume Kaggle acquisition

Authentication now works; do not generate or send another token. M5 access is now granted and its official archive has been downloaded and prepared. Favorita still returns the official 403 response below:

```text
403 Client Error: Forbidden for url: https://api.kaggle.com/v1/competitions.CompetitionApiService/DownloadDataFiles
You don't have access to this resource.
If this is a competition, you may need to accept its rules first at
  https://www.kaggle.com/competitions/<competition>/rules
```

Favorita still requires rule acceptance/access for the API account. File listing alone does not establish download permission. M5 has already passed this gate; no manual dataset download is needed.

On the user's follow-up authorization, both official downloads were retried and still returned 403; evidence: `.local/datasets/kaggle-retry-20261024T210124Z.json`. Browser control was attempted through CUA and both supported Playwright Chrome connections. CUA had no available browser; Chrome CDP lacked `DevToolsActivePort`, and the Playwright extension was absent. No extension was installed or browser security setting changed. Both rule URLs were sent to the default browser with `Start-Process`; page load and acceptance could not be verified. The remaining handoff is the rule/access step in Kaggle, not downloading dataset files manually.

Further official SDK diagnostics establish the exact server reason: **`RulesAcceptanceRequired`**, with message `You must accept this competition's rules before you'll be able to download files.` Both competitions return `user_has_entered=false` for the API account and license name **Subject to Competition Rules**. Saved source metadata and full rules: `.local/datasets/kaggle-diagnostics-20261024T212111Z.json`; rule-content hashes are in `retail-datasets-validation.json`. M5 rules section 7.A permits non-commercial, competition, academic research and education use; Favorita section 7.A similarly permits competition, academic/education and other non-commercial use. Both section 7.B restrict redistribution to nonparticipants. These terms do not establish permission for commercial or production use of StockSense data.

A fresh isolated Playwright browser can inspect public pages, although the user's signed-in browser still cannot be controlled. On both current **Data** pages, the top **Late Submission** control is disabled for signed-out visitors; no **Join Competition** control was observed. The file preview instead displays a **Competition Rules** panel with **Sign In**. On M5, **Download All** opens a menu containing **Download as zip**, which takes a signed-out visitor to login. These public observations do not establish the user's browser login state or the exact post-login acceptance UI. Screenshot of Favorita's current menu: `.local/datasets/kaggle-download-menu.png`. Firecrawl retrieval failed with `Unauthorized: Invalid token`; these findings come from the official SDK and local browser, not Firecrawl results.

The M5 download and extraction commands have passed. Favorita's download remains blocked; rerun only that command after its access is granted. `--offline` applies to uv package resolution; the Kaggle CLI still uses the official network API. The already acquired CLI preserves the worker environment:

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
& $taskPython scripts/prepare_retail_datasets.py prepare --source favorita --raw '.local/datasets/favorita/raw/csv' --output '.local/datasets/favorita/prepared-v1'
```

Windows `tar.exe` is bsdtar 3.8.9 with liblzma; future real archive extraction has not run. Verify actual filenames/terms from authenticated `competitions files` output and stop on unexpected packaging, schemas or insufficient disk. Processing uses bounded streaming and disk-backed SQLite, but a full Favorita export can be large. `items.csv` and `stores.csv` joins are required, promotions remain in lineage, and only `train.csv` is treated as observed sales. Preserve oil/holidays/transactions files if available.

Then run `validate` and `evaluate` against each prepared source, save real profiles/provenance/terms, review price joins and rejected precision rows, and compare actual candidate models on independent temporal holdouts. The adapters currently have fixture evidence only for these two retailers.

## Verification and remaining boundaries

Executed commands and final counts are recorded in `retail-datasets-validation.json`; full local logs are `.local/datasets/script-tests.log`, `worker-tests.log`, `import-tests-final.log` and `uci/prepare-v3.log`.

- **PASS:** source-specific preparation/evaluation regression tests, complete standard-library scripts suite, actual worker suite, focused web CSV/SKU/import tests, generated OpenAPI check, raw Git-ignore checks and diff whitespace check.
- **PASS:** complete UCI row reconciliation, raw/derivative hashes, no inferred dates, all generated sales file constraints and actual web-parser validation.
- **PASS:** M5 actual web parser validation over all 14,800 generated files and 59,181,090 observations. The cross-file `source_id` uniqueness index is disk-backed SQLite (`WITHOUT ROWID`), with a 924,175-byte maximum estimated API request body. The first unbounded JavaScript validator attempt stopped with `RangeError: Set maximum size exceeded`; that was a validator memory limit, and the bounded rerun passed.
- **PASS:** actual worker fallback inference and separately measured outer holdouts, with source/worker-code/dependency provenance saved locally.
- **PASS:** official CLI 2.2.5 authentication, both official file listings, M5 archive download/extraction, M5 preparation/manifest validation and bounded M5 worker evaluation. Credentials were neither displayed nor copied into this repository.
- **FAIL/BLOCKED:** Favorita's latest official download still returns 403; no Favorita rows, raw hashes, data schema or forecast metrics are claimed. Its adapter remains fixture-verified only.
- **SKIP:** UCI LightGBM selection due insufficient contiguous history; saved catalog UUID resolution, signed UI confirmation, operational imports, PostgreSQL integration, live risk/purchase/transfer acceptance and cloud operations were outside this authorized local preparation.

The final source review was performed by the main agent. Concurrent user-owned UI changes were preserved. No independent task agent, commit or branch was created.
