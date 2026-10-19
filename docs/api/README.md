# API reference

Source: `services/api/internal/application/*.go`, checked against migrations through `000009_multistep_approvals`. The authoritative machine-readable source is `packages/contracts/openapi.json`; `docs/swagger.json` and `docs/swagger.yaml` are generated.

Tenant-scoped `/api/v1` routes require `X-Organization-ID` (UUID); `/me` and `GET, POST /organizations` operate on the authenticated subject without tenant selection. A verified Cognito Bearer access token or BFF session is required. The implementation checks membership, then server-side branch access. `organization_admin` currently passes every permission check; `read` is open to every membership; `catalog` and `purchase` require `purchasing_manager`; `stock` requires `inventory_operator` or `branch_manager`; `plan` and `approve` allow purchasing or branch managers. Routes labelled `admin` return `403` for non-administrators and succeed only for organization administrators.

Every mutation requires `Idempotency-Key` of 8--128 characters. For `POST /organizations`, it is scoped to the authenticated creator; an identical replay returns `200`, while the original request returns `201`. Other routed mutations scope a key to organization, actor, method/path, body, effective role, and sorted branch scope. An identical replay returns `200`; reuse after an authority change, or with changed request content, returns `409` rather than replaying a response authorized under stale membership. Successful routed mutations also write audit and outbox events in the same transaction. Responses use `application/json`, `Cache-Control: no-store`; lists are `{ "items": [...] }`; errors are `{ "error": { "code", "message" } }`.

List `limit` defaults to 100 when omitted/out of range and permits 1--500; `offset` defaults to 0 and permits 0--100000. Fixed lists do not accept pagination. Integer quantities are `*_milli` (1000 = one unit); monetary values are `*_minor`.

| Route | Request body / query | Result and access |
| --- | --- | --- |
| `GET /me` | none | `{subject,memberships}` for the authenticated subject. |
| `GET, POST /organizations` | POST `{name,currency?}`; currency defaults to `THB` | Caller-visible organization list; create returns `{id,name,currency,role}` and creates an administrator membership. Creator-scoped idempotency is implemented in the creation handler. |
| `GET, POST /branches` | POST `{name,code}`; list pagination | Branch list or created branch. GET `read`; POST administrator only in practice. |
| `GET, POST /locations` | POST `{branch_id,name,kind}` where kind is DB-constrained to `shelf`, `backroom`, or `warehouse` | Locations (GET includes `branch_name`); POST requires accessible branch. |
| `GET, POST /products` | GET `search`, pagination; POST `{sku,name,unit?,safety_stock_milli?}` | Products; omitted unit becomes `unit`. |
| `GET, POST /suppliers` | POST `{name,lead_time_days}`; list pagination | Suppliers. |
| `GET, POST /supplier-products` | POST `{supplier_id,product_id,unit_cost_minor,moq_milli,pack_milli}` | Fixed list including names; POST upserts a supplier/product mapping. |
| `GET, POST /approval-policies` | POST `{name,min_amount_minor,approver_role,allow_self_approval}` | Fixed policy list or policy. |
| `GET, POST /memberships` | POST `{subject,role,branch_ids}` | Fixed membership list; POST cannot modify the caller's own membership. |
| `GET, POST /transfer-policies` | POST `{source_branch_id,destination_branch_id,lead_time_days,cost_minor}` | Fixed list or upsert. Branches must differ and be accessible; lead time is 0--89 days and transport cost uses integer minor units. POST is administrator-only in practice. |
| `GET /inventory` | pagination | Balances plus `available_milli`, product and location fields. |
| `POST /inventory/adjustments` | `{location_id,product_id,quantity_milli,reason}` | Balance after signed adjustment; zero quantity is rejected. |
| `GET, POST /inventory/counts` | POST `{location_id,reason,items:[{product_id,counted_milli}]}`; list pagination | A draft count records expected on-hand/reserved values and per-item variance. `counted_milli` is an absolute non-negative amount. |
| `POST /inventory/counts/{id}/apply` | `{}` | Applies only a fresh draft whose counted values do not fall below current reservations; writes reconciliation movements for non-zero variances. |
| `POST /inventory/counts/{id}/cancel` | `{}` | Cancels only a draft count. |
| `POST /inventory/snapshots` | `{source,snapshot_id,location_id,observed_at,items:[{product_id,counted_milli}]}` | Creates and applies an absolute observed snapshot. `observed_at` must be RFC3339 and non-future; stale balance/reservation observations conflict. Reusing source/snapshot ID with identical content returns the existing count only after rechecking current location access; changed content conflicts. Omitted products remain unchanged and supplied values are not additive. |
| `GET /inventory/movements` | pagination | Immutable movement ledger, joined product/location names. |
| `GET /imports`, `GET /receipts` | none | Fixed lists. Both reject branch-restricted memberships. |
| `GET, POST /forecasts` | POST `{branch_id,product_id}`; GET fixed list | POST requires current, contiguous daily sales through yesterday and a configured worker. It persists a seven-day worker result; failures can return `422`, `502`, or `503`. |
| `GET /risks` | Optional `branch_id`, `product_id` | Items use each eligible branch/product's newest forecast; stale forecasts are excluded. Dated, non-overdue remaining quantities from `in_transit` or `partially_received` transfers are projected as arrivals; reserved transfers, unknown dates, and overdue dates are not assumed arrivals. |
| `GET /recommendations` | Optional `branch_id`, `product_id` | Returns one group per target product/branch with ranked replenishment plans. It uses incoming purchase orders, supplier quotes, and transfer candidates only where a current source forecast, projected source safety surplus, and transport policy exist. Plans include target/source projections, timing feasibility, rank, transport lead time, and supplier/source identifiers when applicable. It is not a global optimum and creates no document. |
| `POST /simulations` | Legacy shared-arrival fields `{branch_id,product_id,transfer_milli,purchase_milli,arrival_day}` remain valid. Optional `transfer_arrival_day`, `purchase_arrival_day`, `safety_stock_milli`, `supplier_id`, and `source_location_id` add a context-constrained comparison. | Persists a non-executable hypothetical scenario with baseline/target projections, optional source projection, limitations, validation flag, and exact cost only when constrained. It creates no stock, reservation, order, transfer, ledger, or approval. Constrained purchase rechecks supplier cost/MOQ/pack; constrained transfer rechecks source forecast/safety surplus and a configured route. Arrival days remain assumptions, not commitments. |
| `POST /sales/import` | `{source,rows:[{source_id,branch_id,product_id,date,quantity_milli}]}`; 1--10000 rows | `{id,inserted,duplicates}`. Dates cannot be future; source-row conflicts reject the import. |
| `GET /dashboard` | none | Counts and totals evaluated at the database time. |
| `GET /audit` | pagination | Audit event list; administrator only in practice. |
| `GET, POST /purchase-orders` | GET optional `status`, `limit`, `offset`; POST `{supplier_id,location_id,expected_date,items:[{product_id,quantity_milli}]}` | GET includes item arrays and `next_offset`; status filtering happens before pagination. POST calculates prices from supplier products. |
| `POST /purchase-orders/{id}/submit|release|cancel` | `{}` is accepted | Updated purchase order, subject to state transition and approval rules. |
| `POST /purchase-orders/{id}/approve|reject` | `{version,step_index,reason?}` | Requires the reviewed positive document version and zero-based step index. Omitted guards are rejected with 422; stale guards with 409. |
| `POST /purchase-orders/{id}/receive` | `{items:[{product_id,quantity_milli}]}` | Updated order; receipts cannot exceed unreceived quantity. |
| `GET, POST /transfers` | POST `{source_location_id,destination_location_id,items:[{product_id,quantity_milli}],expected_date?}` | Transfers include item arrays and optional `expected_date` in GET. When supplied, `expected_date` must be `YYYY-MM-DD` for UTC today or later. Creation reserves source stock. |
| `POST /transfers/{id}/dispatch` | `{}` is accepted | Dispatches only `reserved` transfers and removes source stock. |
| `POST /transfers/{id}/receive` | `{items:[{product_id,quantity_milli}]}` | Receives only in-transit quantities and updates destination stock. |

## Metadata, revisions and replenishment

| Route | Request / semantics |
| --- | --- |
| `GET, POST /product-categories`, `PATCH /product-categories/{id}` | Create/rename with `{name}`; tenant-safe paginated list. |
| `PATCH /products/{id}/metadata` | `{category_id: UUID or null}`; clearing a category is explicit. |
| `GET, POST /product-barcodes` | Optional GET `product_id`; POST `{product_id,barcode}`; tenant-unique barcode without whitespace/control characters. |
| `GET, POST /product-units` | Optional GET `product_id`; POST `{product_id,name,conversion_milli}`; descriptive metadata only, no implicit inventory conversion. |
| `PATCH /purchase-orders/{id}` | Full create payload plus current `version`; draft-only replacement, server repricing, incremented version and cleared approval snapshot. |
| `POST /purchase-orders/{id}/request-changes` | `{version,step_index,reason}` from an authorized active approver; returns draft, increments version and preserves the required decision reason. |
| `POST /purchase-orders/{id}/recall` | `{version,reason}`; purchaser recovery for current unreleased pending/approved/rejected orders; approvals are invalidated. |
| `GET /approvals` | Branch-scoped historical decisions with document version, step index and reason. Optional `purchase_order_id` UUID filter, `limit`, `offset`; returns `next_offset`. |
| `GET, POST /replenishments` | Create `{source_location_id,destination_location_id,items}` to reserve stock; same-branch backroom/warehouse-to-shelf constraints are server-owned. |
| POST /replenishments/{id}/confirm, POST /replenishments/{id}/cancel | {}; confirm moves physical stock transactionally, cancel releases reservation; state and scope are revalidated. |
| PATCH /approval-policies/{id} | Full create payload plus current ersion; admin-only full replacement, incremented version, 409 on version mismatch, 422 on omitted/null version. |
| POST /approval-policies/{id}/deactivate | {version}; admin-only deactivation, sets ctive = false, increments version. |
| POST /approval-policies/{id}/reactivate | {version}; admin-only reactivation, sets ctive = true, increments version. |

Approval policy creation and replacement accept optional `branch_id`, `category_id` (product category condition), `risk_level` (`healthy`, `warning`, `critical` evaluated risk condition), ordered `steps` (1–10), `expires_after_hours` (1–720, default 24), and `require_distinct_approvers` (default true), alongside its amount threshold. Matching evaluates active policies against purchase order branch, total amount, product categories, and evaluated item risk severity; category- and risk-specific rules take precedence in equal-threshold ties. Submission snapshots the policy from among active matching policies (ctive = true). If no active policy matches, submission fails closed with 409 Conflict. Existing submitted order snapshots remain approvable while the underlying policy is updated or inactive. Release revalidates every recorded approver's current membership, role, branch authority, self/distinct restrictions and expiry. Full workflow details are in `docs/workflows/inventory-and-procurement.md`.

`GET /approval-policies` is tenant-scoped and shows organization-wide policies plus policies in authorized branches. It accepts `limit`/`offset`. This read, `GET /purchase-orders`, and `GET /approvals` return `{items,next_offset}`; `next_offset` is null only when no further record was observed. These reads default to 100 records and accept up to 500. `/approvals` in the SPA requests pending orders from the purchase endpoint, not by filtering the first unfiltered page. It is a branch-authorized pending inbox, not a claim of personal assignment. Approval decision guards are now mandatory: older clients sending only `{}` or `{reason}` must read the current order and include both guard fields.

Simulation `result.timing_policy_validated` indicates whether supplier/transport context was evaluated. `timing_feasible` is null without timing context, otherwise a boolean comparing requested arrival assumptions to configured lead times. An earlier-than-policy arrival sets `constraints_validated` false even if price and quantities were checked. This is not an executable or guaranteed-arrival plan.

OpenAPI request bodies are strict (`additionalProperties: false`) and include source-derived examples. `npm run contracts -- --check` rejects permissive request/resource schemas, stale generated files, missing Go route paths, and unresolved local component references.

The static Swagger UI assets are `packages/contracts/swagger-ui.html` and `packages/contracts/swagger-init.js`. They use same-origin `/docs/swagger-ui.css`, `/docs/swagger-ui-bundle.js`, `/docs/swagger-ui-standalone-preset.js`, `/docs/swagger.json`, and the original `/docs/oauth2-redirect.html` from `swagger-ui-dist`; no CDN is used. When public `/docs/oauth-config.json` supplies a client ID and Cognito domain, the initializer fetches the spec, injects Cognito authorization-code URLs and the configured `COGNITO_REQUIRED_SCOPES`, then enables PKCE. The server must allow that configured Cognito origin in the UI CSP `connect-src` for token exchange. This is configuration-dependent UI support, not evidence of a live OAuth integration; same-origin BFF sessions require no OAuth UI setup.
