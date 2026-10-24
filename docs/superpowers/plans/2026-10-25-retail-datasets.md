# Retail dataset preparation implementation plan

> Execution: main agent in the existing workspace, authorized by the end-to-end request. Preserve TODO.md and unrelated work; no branches, commits, imports or deployments.

**Goal:** Prepare isolated real historical retail observations for StockSense and measure offline forecasting where contiguous observations exist.

**Architecture:** Local Python tools under `scripts/retail_datasets/` consume immutable official raw files in ignored `.local/datasets/<source>/raw/`. Streaming adapters use SQLite for bounded aggregation/deduplication and emit current SKU-mode sales CSVs, catalog review files, metadata sidecars and immutable manifests. Transformation and evaluation have no network or operational database access.

**Tech stack:** Python 3.12 standard library; existing worker environment for actual LightGBM/seasonal-naive evaluation. Official UCI HTTPS and official Kaggle CLI/API only.

**Spec:** User request in this session; `AGENTS.md`, `docs/workflows/sales-import.md`, `packages/contracts/openapi.json`, worker schema.

## Constraints and review focus

- UTF-8 sales CSV <=1 MiB and <=10000 rows/file; `source_id,sku,date,quantity_milli`, exact SKU matching, integer quantities 0..1000000000000 and original dates.
- Separate organization per retailer and partitions per original store. UCI is an online channel; logical branch selection requires operator approval and is never described as a physical store.
- No placeholder UUIDs, API submissions, schema changes or operational writes.
- No customer identifiers in derivatives; count/quarantine exact duplicates, cancellations, negative and invalid rows.
- Never infer observed zero from missing rows. M5 price join uses store/item/week; Favorita uses Decimal and batches; UCI retail prices never become supplier costs.
- Tests cover fractional precision, missing days, cancellations/duplicates, price join misses, file limits and raw content changes.

## Tasks

1. Download UCI with verified HTTPS, hash raw/archive members and preserve official metadata/license. Preserve the initial Kaggle 401/no-auth evidence and authenticated retry: official file listings pass; downloads for both competitions return 403 Forbidden. Keep runnable official CLI commands; resume after user competition-rule review/acceptance or access resolution.
2. Write failing stdlib tests with hand-checked fixtures, then implement bounded writers and adapters (`common.py`, `sources.py`, thin `prepare_retail_datasets.py`). Verify deterministic reruns and rejection of changed input.
3. Stream the complete UCI workbook, reconcile row counts and validate output hashes/bounds. Evaluate contiguous observed runs using the actual worker and a separate outer temporal holdout. Kaggle real runs remain blocked until credentials/rules exist.
4. Write `docs/data/retail-datasets.md` with source terms, mappings, measured results, explicit synthetic scenario assumptions and local-only manual import review. Run preparation tests, worker suite, focused UI import tests and final diff/Git checks. Keep blockers visible in TODO.

No commit steps or approval pause apply: the user explicitly authorized local execution. Final review is a distinct self-review of code and generated artifacts; no task agent is needed.
