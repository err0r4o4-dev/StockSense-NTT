# Reviewed sales CSV imports

The `/sales` screen reads a local CSV or native XLSX workbook, maps its columns, reports data-quality issues and requires an explicit reviewed-row confirmation before sending JSON to the existing `POST /api/v1/sales/import` endpoint. Files are not uploaded during parsing or preview. This is sales-observation ingestion, not a stock adjustment or a POS connector.

## Input and review

- Select an authorized organization and a saved branch from the paginated branch selector. Import controls fail closed while organization permissions load or fail; only the API's stock roles (`organization_admin`, `branch_manager`, `inventory_operator`) see them. The Go API remains authoritative for current role, tenant, branch and product access.
- Supply an import source label of 1–200 characters and a UTF-8 `.csv` or native `.xlsx` workbook. Choose saved product UUIDs (default), exact saved SKUs or exact saved barcodes. Macro-enabled `.xlsm` files, delimiter/encoding detection, stock snapshots and a full background-job lifecycle are not provided by this screen. The workbook parser selects the first visible worksheet in workbook order; hidden and very-hidden sheets are skipped.
- Native Excel parsing is bounded to a 4 MiB ZIP input, 100 ZIP entries and 16 MiB total expansion, with at most 10,000 data rows and 50 columns. ZIP paths, encryption, unsupported compression and CRC failures are rejected; central-directory sizes are used for ordinary deferred-size entries. Worksheet parsing has a five-second deadline and honors cancellation when a newer file replaces an in-flight read.
- Excel text and shared-string cells preserve their exact text, numeric cells use decimal/exponent normalization without binary rounding, and date-formatted numeric cells must represent a whole day in the 1900 date system. Formula cells use their cached `<v>` result only; formulas without a cached value are rejected and no recalculation is attempted. The resulting rows use the same review, SKU/barcode resolution, UUID contract and server revalidation as CSV.
- CSV limits are 1 MiB, 10,000 data rows and 50 columns. A BOM, CRLF, quoted commas/newlines and doubled quotes are supported. Empty/duplicate headers, uneven rows and malformed quoting fail explicitly. Required fields must map to four distinct columns; exact canonical header names map automatically.
- The file is decoded from its original bytes using fatal UTF-8 validation. Malformed/truncated sequences and UTF-16 exports fail before mapping; invalid bytes are never silently replaced in source IDs, SKUs or barcodes. A valid UTF-8 BOM and multibyte text (including Thai) are supported. Correctly encoded literal replacement characters remain data. An invalid replacement file clears the previous review and sends nothing; selecting a corrected UTF-8 file recovers the same workspace. Evidence: `docs/deployment/csv-encoding-2026-10-20.md`.
- Map `source_id`, `product_id`, `date` and `quantity_milli`. Source IDs retain leading zeroes, must be nonempty and at most 200 characters, and must be unique within the file. The branch is applied to every row. Dates must be real `YYYY-MM-DD` days no later than today in UTC. Quantities must be explicit integer thousandths from 0 through 1,000,000,000,000; blanks, fractions, signs and exponent notation are rejected without rounding. A recorded zero is different from a missing observation.
- Review reports row/field-specific errors, displaying the first 100 issues when necessary. Correct the source file or mapping and review again. Every valid row is accessible through the 20-row review pagination. Changes to the branch, label, file or mapping invalidate the reviewed snapshot. Serialized JSON is separately limited to the API's 2 MiB request cap, because escaping and repeated branch IDs can make it larger than the CSV.

## Saved-product resolution

SKU mode reads `GET /products`; barcode mode reads `GET /product-barcodes`. Both use the active organization header and 500-row pages, validate response tenant ownership and UUIDs, and load at most 10,000 reference records. Exactly 10,000 requires an empty 21st page. Oversized catalogs, malformed responses or any failed page reject the entire index; a partial catalog is never accepted. Larger catalogs can use saved UUIDs instead. Requests are cancellable and caches/workspaces are tenant-keyed.

Matching is exact: no trimming, case folding, numeric conversion, leading-zero removal or guessed product creation. Missing/ambiguous matches block confirmation. Canonical `sku` or `barcode` headers map automatically in their corresponding mode; other headers require explicit mapping. Review shows each original CSV product reference beside its resolved UUID. Only the UUID is sent to the existing import API.

Reference loading/error/empty states are explicit. Retry/refresh invalidates the review, as do mode changes; pending file reads use the latest selected mode. Switching organizations discards the workspace, even if an old lookup finishes later. Review is disabled until the complete lookup succeeds; pending submission disables context and refresh controls.

Resolution is a client review snapshot, not an atomic catalog-version guarantee. The Go API revalidates product ownership and branch/role authority when persisting the UUID rows, but does not verify that a SKU/barcode still maps to the same UUID at that instant. Refresh references and review the displayed UUIDs if catalog identities have changed. There is no new server-side import lifecycle or reference-resolution endpoint in this slice.

Example (replace the product UUID with a saved product):

```csv
source_id,product_id,date,quantity_milli
00001,00000000-0000-4000-8000-000000000003,2026-01-01,1000
00002,00000000-0000-4000-8000-000000000003,2026-01-01,0
```

## Saved import history

Resolved organization members can inspect the existing `GET /imports` response below the review workspace, including read-only roles that cannot import. The API rejects history reads for branch-restricted memberships (403), because a saved job can span branches; the UI never substitutes an unrestricted query or guesses which rows might be visible. Current server authority remains decisive.

The server returns at most the latest 100 committed jobs, not a paginated complete history. The UI validates record IDs, tenant ownership, nonnegative integer inserted counts, timestamps and duplicate IDs before showing any records. Twenty-row local pagination exposes all returned records, with explicit cap/coverage wording. Fields are source label, job UUID, inserted rows, actor subject and original server timestamp. Stored `row_count` counts newly inserted observations only; original submitted/duplicate totals and queued/failed job statuses are not persisted by this endpoint and are not invented by the UI. A duplicate-only committed import can show zero inserted rows.

History has loading, empty, error, 403, retry and refresh states. Loading/refetch/error hides earlier cached records; tenant-keyed caches and keyed UI state prevent a prior organization's late response from appearing. Successful import confirmation invalidates only that organization's history. The horizontally scrollable table has an explicit keyboard-focusable region on narrow screens. These are UI/browser presentation checks, not a full accessibility audit.

History is read-only: no delete, replay, cancellation, detail rows, complete export or background processing monitor. Actor identifiers are the existing API audit field available only to authorized unrestricted organization readers. No new backend operation, schema, retention policy or additional authority is introduced. Evidence and the still-skipped real CSV acceptance test: `docs/deployment/import-history-2026-10-20.md`.

## Confirmation and reconciliation behavior

Confirmation freezes the reviewed `source`, exact UUID `rows`, initiating subject and one idempotency key before sending through the shared same-origin API client. Synchronous in-flight and QueryClient mutation guards prevent repeated confirmation, including across feature remounts. Context/file/mapping changes remain locked until the original outcome is confirmed. The result must contain a UUID job ID and nonnegative safe integer inserted/duplicate counts whose sum equals the submitted row count.

Transport errors, non-JSON responses, malformed/inconsistent successful responses and nondefinitive failures retain the original request. **Retry original import** sends the exact original body/key rather than creating another job attempt. A first definitive 409 `conflict` or 422 `validation_error` permits corrections; a later rejection cannot resolve an earlier uncertain response, so that original attempt remains retained. A late success after remount or a permission change also needs explicit original-attempt reconciliation before displaying success.

Sending and confirming recheck successful idle `/me` and `/organizations` cache states, validated unique membership/directory records, the same subject and matching current stock role, and every imported row's branch. A 401/403 quarantines import commands across remounts and cached-role restoration. **Refresh import permissions** reads both endpoints explicitly; only matching authorized current-subject responses clear that quarantine. The Go API remains authoritative: these browser guards do not establish server authorization or persistence.

Recovery is organization- and subject-bound QueryClient memory, not localStorage/sessionStorage or durable delivery. Tenant/subject changes discard the visible private draft; attempts for another subject are concealed and cannot be sent. An original same-subject attempt can reconcile after route remount while that QueryClient survives. Full reload, logout and QueryClient teardown lose the retained key/body; inspect persisted import history before another submission if the prior outcome is unknown. Stale file reads cannot repopulate a discarded workspace.

The existing backend atomically persists import jobs and sales observations with audit, outbox and idempotency records. Existing source IDs are organization-wide, not namespaced by source label: identical stored observations are duplicates and changed observations conflict. Imports must not change inventory balances or movements. Backend CSV regressions cover those requirements, but their newly added Go/PostgreSQL/race execution remains pending under the host Application Control gate.

## Verification boundary

The browser spec `apps/web/e2e/sales-import.spec.ts` has six explicitly intercepted-API presentation tests: UUID desktop/mobile, SKU desktop, barcode mobile and original-key recovery at both widths. The separate opt-in real signed-session/PostgreSQL test remains skipped without its approved fixture. Passing presentation tests does not prove persistence, authorization, deduplication or stock invariance. The real test prepares saved SKU/barcode replays as well as UUID insertion/conflict checks; it requires the approved Go fixture and migrated PostgreSQL and has not run for this change. See `docs/deployment/application-import-acceptance-2026-10-23.md` for current recovery evidence, `docs/deployment/csv-import-ui-2026-10-20.md` for the original checkpoint and `docs/deployment/import-references-2026-10-20.md` for reference-resolution limits.
