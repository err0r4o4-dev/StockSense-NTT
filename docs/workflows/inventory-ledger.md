# Saved inventory movement history

The Inventory page now uses explicit ledger columns instead of a generic property-order table. It reads existing `GET /inventory/movements?limit=21&offset=N`; Go scopes by organization and allowed branches and PostgreSQL owns append-only persistence. No browser mutation, balance calculation, synthetic event, export or new API contract is added.

Twenty records display per server page with a next-record sentinel. Show saved SKU/product name and IDs, location name/ID, original timestamp, exact signed integer thousandths, reason, actor, nullable reference UUID and movement ID. A positive number remains positive and a negative number remains negative; do not divide/round, sum a partial page, infer document type from reference, or substitute a current balance. API bigint JSON numbers outside JavaScript's exact safe-integer range are rejected, never rounded into a displayed quantity. Malformed/zero/fractional quantities, invalid IDs/timestamps, duplicate movement IDs, over-21 lists and foreign organizations reject the whole page. No computed total or backfilled gap is invented.

Organization/offset-keyed cancellable queries are keyed/reset at the Inventory boundary. Existing `movements` prefix invalidation still applies after operational actions. Loading/error/permission states hide cached provenance. Retry repeats the page; refresh fetches latest at offset zero, even under the shared 20-second cache freshness policy. Empty pages retain newer navigation. Server offset 100,000 is the UI bound. Concurrent inserts can shift offset pages, so this is neither a stable snapshot nor complete history/export.

Acceptance requires existing Inventory integration coverage, signed-quantity/provenance/paging/schema/tenant/error tests, browser presentation and relevant web/typecheck/lint/build checks. Real authenticated branch/RLS/persistence and append-only regression acceptance remain pending the approved Go/PostgreSQL environment. This read surface does not complete Phase 4 or certify production stock correctness.

Local verification evidence, retained failures and remaining gates: `docs/deployment/inventory-ledger-2026-10-20.md`.
