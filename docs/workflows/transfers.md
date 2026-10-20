# Transfer approval and receiving

The Go API owns transfer authorization, valuation, reservations, movements, approval evidence, audit, outbox and idempotency. The browser never authorizes stock movements.

## Lifecycle

- `POST /transfers` with `draft: true` creates a draft without reserving stock. Without that flag it submits immediately. `POST /transfers/{id}/submit` submits an existing draft.
- Submission requires known supplier catalog prices for every product and a matching active approval policy; missing valuation or policy returns `409` and rolls back the request. The shared approval policies match organization, either transfer branch, product categories and destination risk. Matching snapshots ordered steps, creator restrictions, distinct-approver setting and expiry.
- For policy thresholds only, valuation uses the highest known supplier unit cost per product, multiplies integer thousandths using PostgreSQL `numeric`, sums before rounding up to a minor unit, and adds configured route transport cost (zero when no route cost is configured). This is a conservative approval basis, not a purchase quote, stock-accounting valuation or claim about actual transportation expense.
- `pending_approval` requests do not reserve stock. Approve and reject require the current `version` and `step_index`. Every step rechecks role, branch access, self-approval and expiry. Final approval validates all prior approvers, then reserves every item atomically; a shortage rolls back both the decision and reservations. `approved` means approval is complete and source stock is reserved.
- Dispatch requires `approved`, a policy snapshot, complete approval history, current approved version, unexpired authority and current approver memberships. Membership locks prevent revocation during final stock mutations; expiry is rechecked after stock-lock waits. Legacy `reserved` records cannot dispatch without approval.
- Draft or pending cancellation changes no stock. Approved or legacy reserved cancellation must release every reservation successfully or roll back. Rejected, cancelled and completed records cannot dispatch.
- Dispatch changes status to `in_transit`, releases source reservations and records source movements. Destination receipts may be partial; accepted quantities enter destination stock while damaged/rejected quantities are accounted for separately. In-transit stock is never sellable. See receiving behavior in `inventory-and-procurement.md`.

## Authorization and UI

Creation, submission, cancellation and dispatch require stock permission and authority for both locations. Reviewers require approval permission, the snapshotted role (or organization administrator), and access to at least one transfer branch; administrator roles do not override explicit branch restrictions. Receipt requires destination stock authority. Lists and decision history expose only transfers involving an authorized branch and retain tenant isolation.

`/transfers` supports drafts, submission, cancellation, approved-transfer dispatch selection and receiving. `/approvals` has purchase and transfer inboxes, current document/step review and decision history. Decision controls send explicit version/step guards. Both transfer and approval lists support bounded pagination; the operations overview currently shows its first bounded transfer page, while the approval inbox supports subsequent pages.

## Migration and remaining scope

Migration 13 adds transfer approval snapshots, document versions and tenant-scoped transfer decisions; a decision references exactly one purchase order or transfer. Migration 14 changes the default status to draft and resets pre-existing pending requests to a new draft version, releases their earlier reservations and preserves decision history. The upgrade refuses inconsistent reservation accounting for each balance affected by those pending transfers, including reservations shared with approved transfers and replenishments. It is not a database-wide reservation reconciliation: unrelated balances are unchanged and are not checked by this migration. Apply migrations before running the updated API, with the old writer stopped. It is not safe to run old and new transfer writers concurrently.

Migration 13 refuses a downgrade that loses attribution, approval metadata or history. Migration 14 refuses downgrade while transfer data exists; do not force past these guards. Back up and plan recovery rather than deleting operational evidence. The mixed development fixture database used during implementation is preserved; final verification uses a fresh isolated database.

Picking/packing, dedicated reservation/review queues, transfer amendments/recall, automated notification delivery and production provider verification remain incomplete. Do not interpret this locally verified lifecycle as completion of all operational requirements.
