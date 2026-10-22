# Supplier catalog terms

The `/catalog` workspace manages existing supplier/product purchasing terms. It reuses `supplier_products`, catalog permissions, the shared mutation transaction and existing purchase-order pricing. No new schema, parallel purchasing service or browser-owned stock calculation is introduced.

## Inspect and save

1. Select an active organization and saved supplier using the server-paginated reference selector.
2. Inspect saved product terms; the table fetches 20 rows per page and supports previous/next navigation.
3. An organization administrator or purchasing manager can select a saved product, enter exact prices/constraints, then save. Edit prefills a saved pair; save replaces that pair's current terms. Other roles can inspect but cannot mutate.
4. Wait for the saved confirmation. Errors retain the draft; unresolved membership fails closed. Switching organization or supplier discards the scoped draft. Same-supplier editing, paging and discard controls are locked while a save is pending; a late response cannot clear another tenant's draft.

`unit_cost_minor` is an integer from 0 through 1,000,000,000; zero is a deliberate price, not an omitted default. `moq_milli` and `pack_milli` are integers from 1 through 1,000,000,000,000, expressed in thousandths of the product's base unit. All three values must be explicitly present and non-null. Decimal JSON numbers are rejected. No floating-point currency conversion is performed.

Saving terms is an upsert, not a versioned compare-and-swap operation: concurrent successful saves replace the same pair using database serialization, with the last applied update retained. The UI states replacement semantics; it does not claim conflict detection. Existing purchase-order unit costs and totals remain price snapshots. Purchase submission/release continue to validate current catalog terms through the existing service; changing catalog terms does not silently reprice old orders. Inventory balances and movements are unaffected.

## API boundaries

### Supplier identity and lead time

The selected supplier also exposes current details. Administrators and purchasing managers can edit its display name and lead time; other members have a read-only view. Names are trimmed and limited to 1–200 Unicode characters. Lead time must be an explicit integer from 0–365 days. Pending saves lock the editor's controls; organization/supplier switches discard unsent drafts. Submitted detail attempts whose outcome is unknown remain scoped in application session memory and reopen when that supplier is selected again.

`GET /api/v1/suppliers/{id}` returns only a tenant-owned record. `PATCH /api/v1/suppliers/{id}` requires `Idempotency-Key` and `{name, lead_time_days, expected_name, expected_lead_time_days}`. The server locks that supplier row, compares the caller's original name/lead time, then atomically saves the replacement. Missing/foreign suppliers return 404; stale expected values return 409. A definitive first conflict retains the draft and offers **Reload latest supplier details**, which explicitly discards the draft and fetches current values. Failed reads have an explicit retry action.

Detail edits retain their immutable payload, original expected values and idempotency key for **Retry same detail update** after an unknown outcome. Discard/reload remain unavailable until reconciliation, including after later conflicts/validation rejections. Current successful/idle catalog permission is checked before each write; 401/403 quarantine requires explicit access refresh. A saved confirmation must match the supplier UUID, tenant, name and lead time. Pending serialization survives route remounts; late completion cannot confirm another supplier/tenant's draft. Recovery is session-memory only, so inspect saved details after a hard reload/tab closure. A confirmed replay refreshes current reads to observe any later remote changes. Supplier-product terms retain their existing explicit replacement semantics; this recovery applies to supplier identity/lead-time edits. See [catalog lifecycle coverage](catalog-lifecycle.md).

This guard is an expected-value comparison, not a monotonic version: an intervening change that restores both original values is indistinguishable. Competing different updates from the same snapshot serialize with one success and one conflict. Idempotent replay does not duplicate audit/outbox evidence. Supplier edits affect subsequent planning/new purchase drafts, but do not rewrite existing purchase-order supplier-name/lead-time snapshots, prices or inventory. Existing purchase revision/submission/release behavior remains authoritative; no automatic historical-order rewrite is introduced.

### Supplier product terms

- `GET /api/v1/supplier-products` requires tenant context and accepts optional single `supplier_id` and `product_id` UUID filters, plus existing `limit`/`offset` bounds (default 100, maximum 500 rows; maximum offset 100000).
- The response is `{items, next_offset}` with a nullable next offset and stable SKU/product/supplier ordering. Rows include the existing fields plus `sku`, `product_name` and `supplier_name`. Identity is the supplier/product pair; the compatibility `id` aliases `product_id` and is not globally unique across suppliers.
- Empty, repeated or malformed reference filters return 422. Missing/foreign tenant references return 404 without exposing the foreign record. Existing tenant-scoped joins, RLS and membership authorization remain authoritative.
- `POST /api/v1/supplier-products` requires `Idempotency-Key`, tenant-owned supplier/product references and all five input fields. Administrator/purchasing-manager authority is checked server-side. Replay is scoped to the request; conflicting replay returns 409. Successful terms/audit/outbox commit together; invalid input leaves no partial rows.
- `packages/contracts/openapi.json` remains authoritative. The generator preserves its explicit supplier list declaration; `node --test scripts/test_generate_contracts.mjs` guards pagination/filter/404/schema drift. The corresponding remote CI step is prepared, not remotely executed.

## Local acceptance and remaining scope

PostgreSQL tests cover paging/filtering, tenant references, required exact values/bounds, idempotency, role denial, audit/outbox and saved purchase prices. Supplier maintenance adds stale and simultaneous-edit rejection plus saved/new PO supplier snapshots. Frontend tests cover read-only/error/pending states, input validation and tenant isolation. Real signed-session browser tests persist/reload terms and supplier details, recover from stale drafts, price actual purchase orders, enforce changed MOQ/pack rules, verify viewer denial and purchasing-manager edits, preserve stock and assert mobile containment at 390px with the supplier editor open.

Evidence and precise commands are in `docs/deployment/verification-2026-10-20.md`. Full product/supplier lifecycle, import mapping/quality, supplier confirmations and broader purchasing acceptance remain incomplete; this workspace does not complete phases 3 or 9. Live Cognito, Docker, remote CI and production infrastructure are not verified by these local tests.
