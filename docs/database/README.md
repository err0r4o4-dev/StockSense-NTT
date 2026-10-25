# Database reference

## Scope and source of truth

This reference is derived from PostgreSQL migration files `000001_core` through `000014_transfer_approval_reservations` in `services/api/migrations/` and from `infra/local/runtime-role.sql`. It describes the schema those files define, not a production or deployed database. Local validation evidence is recorded separately in `docs/deployment/verification-2026-10-20.md`. Apply migrations using the repository's migration workflow rather than treating this document as an operational record.

Tenant-scoped tables created or changed by these migrations use `organization_id`. Migration 1 enables tenant RLS for its listed tables; migration 3 forces it. Migrations 4, 5, 6, and 8 each enable and force RLS for their tables. The `tenant_isolation` policies compare `organization_id` to transaction-local `app.organization_id`. `organizations`, `users`, `memberships`, `auth_sessions`, and `organization_creation_requests` are outside those migration RLS loops.

## Core inventory and documents

- `inventory_balances` has one row per organization, location, and product. `on_hand_milli` and `reserved_milli` are integer thousandths; the latter cannot exceed the former.
- `inventory_movements` records non-zero quantity changes and references the organization-scoped balance. Its trigger rejects updates and deletes.
- Purchase-order items and transfer-order items constrain received quantity to the requested quantity. Transfer source and destination locations must differ; transfer status supports `draft`, `pending_approval`, `approved`, `rejected`, legacy `reserved`, `in_transit`, `partially_received`, `completed`, and `cancelled`. New transfers default to `draft` at the database level.
- `stock_counts` and `stock_count_items` retain observed counts, expected balance values, balance timestamps, and a generated variance. When source metadata is supplied, `source`, `snapshot_id`, and a 64-character request hash are all required; the source/snapshot pair is unique per organization.
- `audit_events`, `outbox_events`, and `idempotency_records` provide persisted audit, event, and request-replay records. The migrations do not establish an outbox publishing or recovery process.

## Replenishment, transfer planning, and product metadata

Migration 5 adds `replenishment_tasks` and `replenishment_items`. A task joins organization-scoped source and destination locations that must differ, has `reserved`, `confirmed`, or `cancelled` status, and enforces matching confirmation/cancellation timestamps. Each item has a positive `quantity_milli` and is unique by task and product within an organization. Source and destination task indexes support location-based retrieval.

Migration 6 adds `transfer_policies`, keyed by organization, source branch, and destination branch. A policy disallows identical branches, limits `lead_time_days` to 0--89, and stores a non-negative `cost_minor`. Migration 7 adds nullable `transfer_orders.expected_date` and an index for dated transfers in `in_transit` or `partially_received` status.

Migration 8 adds `product_categories`, `product_barcodes`, and `product_units`, then adds nullable `products.category_id`. Categories have organization-unique trimmed names. Barcodes are organization-unique and cannot contain whitespace or control characters. Product-unit names are unique per product and organization, and `conversion_milli` is positive. The composite category foreign key keeps product/category references within an organization.

## Multi-step approvals

Migration 9 extends `approval_policies` with an optional organization-scoped `branch_id`, optional JSON-array `steps` (1--10 entries), `expires_after_hours` (1--720), and `require_distinct_approvers`. It extends `purchase_orders` with approval steps, current step index, optional expiry, distinct-approver setting, and an organization-scoped policy reference. It extends `approval_decisions` with `request_changes` and `recall` decisions, a non-negative `step_index`, and a non-null reason field that defaults to an empty string and is limited to 2,000 characters. A partial unique index permits at most one `approve` decision for an organization, purchase order, document version, and step.

The migration 9 down migration locks the three approval tables and refuses to proceed (SQLSTATE `55000`) if it would discard multi-step workflow evidence: non-legacy decisions, non-zero steps, non-empty reasons, populated approval workflow fields, branch/step policy settings, non-default expiry, or disabled distinct approvers. An archival and recovery plan is required before that downgrade can continue; the migration does not provide one.

## Policy lifecycle, receipts and transfer approvals

Migration 10 adds versioned active/inactive approval policies. Migration 11 adds optional category and risk conditions. Migration 12 creates tenant-isolated `goods_receipt_items` with accepted/rejected quantities and mandatory rejection reasons; it backfills existing receipt JSON and references both receipts and products within their organization.

Migration 13 adds transfer document versions, creator attribution, ordered policy snapshots and expiry. Approval decisions may refer to a purchase order or a transfer, never both or neither; composite tenant foreign keys and a unique approved step per transfer version protect the relationship. Migration 14 changes the default transfer status to draft and converts earlier pending requests back to a new draft version while releasing their reservations and preserving all decisions. It checks touched balances against all active transfer and replenishment reservations before changing anything.

Downgrades refuse to discard new policy configuration, receipts, transfer attribution or approval history. Migration 14 refuses downgrade with any transfer data. Stop old application writers before upgrading; see `docs/workflows/transfers.md` for migration boundaries and recovery limitations.

## Runtime database role

`infra/local/runtime-role.sql` defines the local `stocksense_runtime` role and grants `USAGE` on schema `public`. It grants this role `SELECT, INSERT` only on `inventory_movements`, `approval_decisions`, `audit_events`, and `outbox_events`, then explicitly revokes `UPDATE, DELETE` on those four tables. Other listed application tables receive the privileges named in that script; this reference does not infer effective privileges from a live database.

The script revokes all default table privileges for future tables created by the configured migration role. New tables therefore need explicit grants in a later role script or migration workflow; the default-privilege block does not grant table access. It grants default `USAGE, SELECT` on sequences instead.

## Schema diagram

See `docs/database-schema.mermaid` for the migration-derived relationship diagram. `docs/database-schema.html` is an offline pointer to that source; it does not load Mermaid or render the diagram itself.

| Group | Tables |
| --- | --- |
| Tenant and identity | `organizations`, `users`, `memberships`, `auth_sessions`, `organization_creation_requests`, `branches`, `locations` |
| Catalog | `products`, `product_categories`, `product_barcodes`, `product_units`, `suppliers`, `supplier_products` |
| Inventory and records | `inventory_balances`, `inventory_movements`, `stock_counts`, `stock_count_items`, `import_jobs`, `sales_records`, `forecast_runs` |
| Documents and approval | `purchase_orders`, `purchase_order_items`, `approval_policies`, `approval_decisions`, `transfer_orders`, `transfer_order_items`, `goods_receipts`, `goods_receipt_items` |
| Planning and replenishment | `transfer_policies`, `replenishment_tasks`, `replenishment_items` |
| Reliability evidence | `audit_events`, `outbox_events`, `idempotency_records` |

The historical `simulations` table remains for existing records and migration compatibility. No application endpoint reads or creates simulation records.
