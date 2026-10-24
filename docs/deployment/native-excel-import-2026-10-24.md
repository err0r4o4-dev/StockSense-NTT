# Native Excel import — 2026-10-24

Status: **COMPLETED_LOCAL for the browser parser and review handoff; backend import-job lifecycle remains open.**

`apps/web/src/features/imports/excel.ts` reads Office Open XML `.xlsx` files without installing a third-party parser. It validates the ZIP directory and CRCs, rejects encrypted/unsafe entries, caps the input at 4 MiB and total expansion at 16 MiB, skips hidden worksheets and selects the first visible sheet, and enforces 10,000 data rows and 50 columns. Numeric cells are normalized from their decimal text, date-formatted serials require a whole day, and formula cells consume cached values only. A five-second deadline and `AbortSignal` protect the asynchronous read.

The existing sales review, exact SKU/barcode resolution, UUID payload and server revalidation are unchanged. `.xlsm` and other macro-enabled files are rejected. The parser does not recalculate formulas, infer delimiters, or provide a background job monitor.

Checks run:

- `npm run test --workspace @stocksense/web -- src/features/imports/excel.test.ts src/features/imports/sales-import.test.tsx --reporter=dot` — 24 passed.
- `npm run typecheck --workspace @stocksense/web` — passed.
- `npm run lint --workspace @stocksense/web` — passed.

Remaining acceptance: execute the existing Go/PostgreSQL sales-import regressions and signed-session browser flow in an approved isolated runtime; this local parser result does not prove backend persistence, tenant isolation or exactly-once import delivery.
