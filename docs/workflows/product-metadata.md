# Product metadata

Product metadata adds tenant-owned categories, category assignment, barcode identifiers, and descriptive per-product units. It does not change inventory quantities, pricing, purchasing calculations, or the existing `products.unit` base-unit string. There are no generated records or implicit defaults seeded into these catalogs.

## Product identity and safety-stock maintenance

The selected product in `/catalog` also exposes tenant-owned full details through `GET /api/v1/products/{id}`. Organization administrators and purchasing managers can edit SKU, display name and safety stock; other members can inspect but cannot save. The base unit is deliberately immutable here. Product UUID, category, barcodes, descriptive units, balances, movements, historical sales, saved purchase quantities/prices and supplier terms remain unchanged. Updating safety stock affects subsequent current planning without changing physical stock. Renaming a SKU changes future catalog lookup, not product UUID references or stored history.

`PATCH /api/v1/products/{id}` requires the shared tenant/idempotency headers and exactly `{sku, name, safety_stock_milli, expected_sku, expected_name, expected_safety_stock_milli}`. New SKU/name values are trimmed, limited to 1–80/1–200 Unicode characters. Safety stock and expected safety stock are explicitly required, non-null integers from 0 through 1000000000000 thousandths. Unit/category changes are not accepted by this endpoint. The server locks the tenant-owned row and compares all three expected values before updating. Missing/foreign products return 404, stale snapshots or duplicate tenant SKUs return 409, and malformed inputs return 422. Audit/outbox and idempotent replay use the existing atomic transaction infrastructure.

This is an expected-value guard, not a monotonic version: an intervening edit that restores identical values is indistinguishable. Different concurrent updates from the same original snapshot serialize with one success and one conflict. A definitive first conflict retains the draft and offers **Reload latest product details** to explicitly discard it and fetch current values. Pending saves lock the form. Product/tenant switches discard unsent drafts; submitted attempts whose outcome is unknown remain scoped in application session memory and reopen when that product is selected again. Late completion cannot clear another scope or publish stale saved feedback. Read failures expose a retry action.

Detail edits now retain their immutable payload, original expected values and idempotency key for **Retry same detail update** after network failure, server errors or an unconfirmed response. Discard and reload remain unavailable while the outcome is uncertain, including after a later conflict/validation rejection. The browser rechecks the current successful, idle catalog permission snapshot before each write, quarantines 401/403 until explicit access refresh, and accepts only a matching saved product UUID/tenant/values/base unit. Route remounts retain pending serialization and recovery, but a hard reload/tab closure does not provide durable delivery. Inspect saved details before editing again after a reload. A confirmed replay refreshes current detail reads because the saved replay response may precede a later remote edit. See [catalog lifecycle coverage](catalog-lifecycle.md) for the remaining acceptance gates.

Product search sends the actual API `search` parameter. If a rename or page/search change moves the selected product outside visible results, an explicit selected-outside-results option retains its UUID and metadata editor. A shared tenant/product detail cache keeps that option current; it is not an unscoped or permanently cached snapshot. Saves invalidate affected catalog, inventory/ledger and planning views.

The product maintenance regressions verify unchanged historical records and current safety-stock planning, role/tenant restrictions, exact inputs, stale/competing updates and replay. The real BFF/PostgreSQL browser flow verifies search, saved SKU/name/safety, a remote conflicting edit, explicit reload, persistence and the open editor at 390px. See the dated verification record for bounded commands and evidence.

## Integration and migration

`API.Handler()` registers `api.catalogMetadataRoutes(router)`. The routes live in `services/api/internal/application/catalog_metadata.go` and are exercised both through focused module tests and the real application router.

Apply `000008_product_metadata.up.sql` before migration 9 with the migration owner's credentials. The migration creates `product_categories`, `product_barcodes`, and `product_units`, and adds nullable `products.category_id`. Existing product rows retain their unit strings and have no category until explicitly assigned. All new tables enable and FORCE tenant RLS. Composite `(organization_id, id)` foreign keys prevent cross-tenant product/category references even if application validation is bypassed.

`infra/local/runtime-role.sql` supplies explicit runtime privileges for these tables; the restricted-role PostgreSQL regression exercises metadata operations using the real grant script. The routes need SELECT, INSERT, UPDATE on categories; SELECT and INSERT on barcodes and units; and the existing SELECT/UPDATE product grants. The product-reference reads use `FOR KEY SHARE`, so PostgreSQL also requires UPDATE privilege on at least one column of products for those reads. No runtime grants are created by migration 8; deployed provisioning remains a separate release requirement.

The down migration removes barcode/unit metadata, clears the category column by dropping it, and drops categories. This loses metadata permanently; it does not move or recalculate stock. Apply rollback only with explicit authorization and a recovery plan.

## API contract

All paths below are relative to `/api/v1`. Authentication and `X-Organization-ID` follow the shared API boundary. Every mutation requires `Idempotency-Key` with 8–128 characters. Successful mutations return HTTP 200 and the persisted resource; lists return `{ "items": [...] }` with the existing `limit`/`offset` bounds (default limit 100, maximum 500).

| Method | Path | Permission | Input/result |
| --- | --- | --- | --- |
| GET | `/product-categories` | read | Categories ordered by name, then ID |
| POST | `/product-categories` | catalog | `{ "name": "Pantry" }` |
| PATCH | `/product-categories/{id}` | catalog | `{ "name": "Dry groceries" }` |
| PATCH | `/products/{id}/metadata` | catalog | `{ "category_id": "<category-uuid>" }` or `{ "category_id": null }` |
| GET | `/product-barcodes` | read | Optional `product_id` filter; barcode/ID order |
| POST | `/product-barcodes` | catalog | `{ "product_id": "<uuid>", "barcode": "0012345678905" }` |
| GET | `/product-units` | read | Optional `product_id` filter; name/ID order |
| POST | `/product-units` | catalog | `{ "product_id": "<uuid>", "name": "carton", "conversion_milli": 12000 }` |

The shared `catalog` permission permits organization administrators and purchasing managers. Viewers, inventory operators, and branch managers may read these organization-wide catalogs but cannot mutate them. Catalog records have no branch ownership. Requests never accept an organization ID in the JSON body.

Category names are trimmed, 1–120 characters, and unique within a tenant. PATCH renames a category without changing its identity or product assignments. `category_id` is required in the metadata PATCH: omission is an error, while explicit JSON null removes the assignment. Unknown fields are rejected. Product responses, including the existing product list, include nullable `category_id` after migration 8. The metadata PATCH returns the complete product row without modifying `unit` or safety stock.

Barcodes are strings, not numbers: leading zeros are preserved. They must have 1–128 characters without whitespace/control characters and are case-sensitive exact identifiers. A barcode is unique across all products in one organization; another organization may independently use the same barcode. This is an identifier catalog, not a GS1/check-digit validator. A foreign-tenant product cannot be referenced.

Unit names are trimmed, 1–30 characters, and unique per `(organization_id, product_id, name)`. `conversion_milli` must be a JSON integer from 1 through 1,000,000,000,000; strings, decimals, null, zero, and negatives are rejected. The value describes thousandths of the existing product base unit per one named unit: 1000 means one base unit, 12000 means twelve, and 500 means half. Only the stored integer is authoritative; no floating-point conversion is performed.

Units are descriptive only. Registering a carton does not make inventory or purchase routes accept cartons, does not multiply stock, and does not replace `products.unit`. Clients must not use this metadata to become authoritative stock calculators. Unit conversion, pricing conversion, barcode scanning workflows, deletes, and barcode/unit edits are not implemented by these endpoints. Category operations are limited to the listed GET, POST, and PATCH methods.

Persisted category responses contain `id`, `organization_id`, `name`, `created_at`, and `updated_at`. Barcode responses contain `id`, `organization_id`, `product_id`, `barcode`, and `created_at`. Unit responses contain `id`, `organization_id`, `product_id`, `name`, `conversion_milli`, and `created_at`. UUID IDs and timestamps use the existing PostgreSQL/JSON conventions.

## Transactions, isolation, and errors

The shared route wrapper owns membership authorization, tenant transaction context, idempotency, audit, and outbox records. Metadata and those records commit atomically. Identical same-key replay returns the saved response without duplicate metadata/audit/outbox insertion; a changed request with the same key conflicts. Tenant uniqueness is enforced by SQL constraints rather than a race-prone preflight check. Failed writes roll back fully.

All queries explicitly scope by organization in addition to RLS. Foreign/missing categories and products return 404, including an inaccessible `product_id` list filter. Unfiltered lists expose only tenant-owned records. Invalid identifiers/fields are 422; duplicate category names, barcodes, or product-unit names are 409; denied mutation roles are 403; unauthenticated calls are 401. Errors use the shared `{ "error": { "code": "...", "message": "..." } }` envelope and do not include raw database details.

## Verification

### Catalog workspace

The `/catalog` route includes a tenant-keyed metadata workspace below product/supplier creation. Choose a saved product to assign or explicitly clear its category, add a string barcode, or register a descriptive unit. Categories can be created and renamed without changing their identity. The UI uses the authenticated organization role: organization administrators and purchasing managers can write; other roles can inspect persisted records but cannot submit these forms. Server authorization remains authoritative.

Products, categories, barcodes and units are paginated separately. The metadata workspace requests 21 records, displays at most 20, and exposes a next-page control only when an extra record was observed. Search is applied by the product API. The original catalog summary tables remain explicitly labeled first-page views, not full catalogs. Product and organization switches discard scoped drafts and feedback; late requests remain bound to their original tenant/product. Barcode strings preserve leading zeros. The conversion field accepts only exact integer thousandths within the API bounds and does not modify base units, stock, or prices.

`apps/web/e2e/product-metadata.spec.ts` exercises category creation/rename, assignment/clearing, leading-zero barcode persistence, descriptive units, a duplicate conflict, product/tenant reset and empty inventory/movement ledgers against the real BFF and PostgreSQL. Its identity provider is an explicit test adapter, not live Cognito. Component tests cover form validation, role resolution, cache invalidation, tenant/product isolation and paging. See the dated deployment verification record for actual commands and results.

The focused metadata tests reuse `newOperationalFixture`; additional production-router and restricted-role regressions verify composition and grants. PostgreSQL tests require an explicit dedicated test database migrated through 9 and the privileged fixture role used by the existing test suite; the RLS regression creates a disposable non-bypass role inside a transaction and rolls it back.

```powershell
Set-Location services/api
$env:STOCKSENSE_TEST_DATABASE_URL = "<designated local test database URL>"
go test ./internal/application -run TestCatalogMetadata -count=1 -v
go test ./...
```

Without the test URL, only authentication tests run and PostgreSQL tests report SKIP; that is not proof of tenant/stock correctness. Coverage includes category creation/rename/mapping/clearing, pagination, idempotent replay and single audit/outbox emission, leading-zero barcodes, descriptive-only units, unchanged base unit and ledger, duplicate conflicts within a tenant, reuse across tenants, foreign-reference rejection, read/write roles, numeric bounds, forced RLS, and composite tenant foreign keys. No production migration, deployment, or stock conversion is performed by this workstream.
