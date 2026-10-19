# Shelf replenishment

Replenishment is a same-branch move from an existing backroom or warehouse to a distinct shelf location. It is not a transfer shipment, purchase receipt, or stock adjustment. Tasks and their product lines are persisted; no generated/demo records are returned.

## Registration and migration

The API composition owner has registered `api.replenishmentRoutes(router)` in `API.Handler()`. The implementation is in `services/api/internal/application/replenishment.go`.

Migration `000005_replenishment.up.sql` creates `replenishment_tasks` and `replenishment_items`. Both tables enable and FORCE tenant RLS using `app.organization_id`. Location, product, and task relationships use composite organization-scoped foreign keys. Quantities are positive integer thousandths, at most 1,000,000,000,000 per line. Duplicate product lines and identical source/destination IDs are rejected.

The main migration owner applies versions 5 and 6 in sequence; this workstream does not run a competing migrator. Runtime grants for both new tables remain the reviewer/bootstrap owner's responsibility. Before any destructive rollback, confirm or cancel all reserved tasks; dropping these tables does not release reservations in inventory balances. The paired down migration drops items before tasks.

## HTTP contract

All paths are below `/api/v1`. Supply the authenticated session/JWT through the normal API authentication boundary and `X-Organization-ID`. Every mutation requires the shared `Idempotency-Key` header (8–128 characters).

| Method | Path | Permission | Result |
| --- | --- | --- | --- |
| POST | `/replenishments` | stock | Persist task and reserve source stock |
| GET | `/replenishments?limit=50&offset=0` | read | Paginated `{ "items": [task, ...] }` |
| POST | `/replenishments/{id}/confirm` | stock | Consume reservation, move stock, return task |
| POST | `/replenishments/{id}/cancel` | stock | Release reservation, return task |

Stock permission follows the shared API policy: organization administrators, inventory operators, and branch managers. Source and destination are both checked against the membership's organization and allowed branches, including confirm/cancel. Lists include a task only when both location branches are visible. A same-branch task still requires both locations to be valid tenant-owned references.

Create request:

```json
{
  "source_location_id": "<backroom-or-warehouse-uuid>",
  "destination_location_id": "<same-branch-shelf-uuid>",
  "items": [
    { "product_id": "<product-uuid>", "quantity_milli": 4000 }
  ]
}
```

Provide 1–100 distinct products. Confirm and cancel take an empty JSON object `{}`. Unsupported fields and malformed identifiers/quantities follow the shared validation errors.

Successful mutations return HTTP 200 and the complete task:

```json
{
  "id": "<task-uuid>",
  "organization_id": "<organization-uuid>",
  "source_location_id": "<backroom-or-warehouse-uuid>",
  "destination_location_id": "<shelf-uuid>",
  "source_name": "Backroom",
  "destination_name": "Shelf",
  "actor": "<creating-user-subject>",
  "status": "reserved",
  "created_at": "<timestamp>",
  "confirmed_at": null,
  "cancelled_at": null,
  "items": [
    {
      "organization_id": "<organization-uuid>",
      "replenishment_id": "<task-uuid>",
      "product_id": "<product-uuid>",
      "quantity_milli": 4000
    }
  ]
}
```

Items are ordered by product ID. Terminal states are `confirmed` and `cancelled`, with only the corresponding timestamp populated. There is no partial confirmation or quantity edit after reservation.

## Atomic lifecycle

Creation validates same-branch location kinds and locks the referenced location rows against concurrent changes. It reserves every requested source balance using a guarded update against `on_hand_milli - reserved_milli`. If any line cannot reserve, the complete task, items, and earlier line reservations roll back. Creation does not change physical stock or write inventory movements.

Confirmation locks the task row, rechecks both locations and branch permissions, and only accepts `reserved`. For each product, it removes the task's source reservation, calls `session.move` with the negative source quantity, then calls `session.move` with the positive shelf quantity. Both immutable ledger entries reference the replenishment task ID. All balances, items, task status, ledger, audit event, outbox event, and idempotency response commit through the shared route transaction. Destination overflow, missing reservations, or any later line failure rolls back the whole operation.

Cancellation follows the same task lock and authorization checks, releases each source reservation, and sets `cancelled`. It does not move stock or create inventory ledger entries. It does create the normal shared audit/outbox events.

The same idempotency key and identical request replay the original response without reserving/moving twice. New keys cannot repeat a confirm/cancel on a terminal task: HTTP 409. A create replay may return its original `reserved` response even after the task subsequently completes; refresh the list for its current status. Reusing a key with another request/actor/action or changed role/branch scope is rejected by the shared wrapper.

HTTP 403 indicates missing stock permission or branch scope; tenant-hidden task/location IDs return the existing API's 404 behavior. Invalid kinds, cross-branch destinations, quantities, and duplicated products return 422. Insufficient available stock, invalid reservations, overflow, and terminal-state actions return 409. Failures leave no partial inventory mutation.

## Verification

The tests use `newOperationalFixture` from `counts_test.go` and real PostgreSQL, not an in-memory inventory implementation. The test-local router invokes only `api.replenishmentRoutes` so the main agent can register the method independently without overlapping file edits. Route authentication checks do not require PostgreSQL.

After the main migration owner has applied migration 5 to the designated test database:

```powershell
Set-Location services/api
$env:STOCKSENSE_TEST_DATABASE_URL = "<designated PostgreSQL test URL>"
go test ./internal/application -run Replenishment -count=1 -v
```

Without that explicit URL, database tests report SKIP and are not evidence of stock correctness. The suite covers reservation, idempotent confirmation/cancellation, balanced task-referenced ledger entries, insufficient stock, terminal rejection, backroom/warehouse-to-shelf validation, scoped stock-role success, branch/tenant isolation, forced RLS and composite tenant foreign keys, multi-item rollback, destination overflow, concurrent overspend prevention, and competing confirm/cancel transitions. No production database, deployment, or grants are changed by this implementation workstream.

The main integration owner reports that `go test -run TestReplenishment` passes against the designated real PostgreSQL database after migrations 1–7 and route registration. That integration run is separate from this workstream's environment, where the PostgreSQL tests skip unless the explicit test URL is supplied. Migration application and runtime grants remain main/reviewer-owned.
