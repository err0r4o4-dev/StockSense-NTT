# Inventory and procurement workflows

These flows are derived from Go application handlers and the initial schema, not from a deployed environment.

An adjustment locks/creates a balance, applies the signed movement without allowing available stock below zero, writes the balance and append-only ledger entry, then records idempotency, audit, and outbox data before commit. A transfer starts as a draft or a submitted approval request; final approval reserves available source stock, dispatch removes it from source balance, then a receipt adds a validated partial or complete quantity at destination. A purchase order starts as `draft`; submission requires a matching approval policy; approval or rejection is recorded; release requires approval at the current version; receiving increments only outstanding lines and creates stock movements. See `docs/workflows/transfers.md` for transfer-specific controls and migration recovery.

Recovery: retry a failed routed mutation using the identical `Idempotency-Key` and identical body. A conflicting reuse returns `409`; database serialization/deadlock errors map to `retry_required` and instruct a retry with the same key. Do not retry with a new key until the original result is known. There is no documented outbox consumer, dead-letter handling, or compensation process in this checkout.

Physical counts begin in `draft`, capturing expected on-hand/reserved values per counted product. `apply` only succeeds while those expectations are current and the observed on-hand amount preserves active reservations; `cancel` only applies to drafts. A snapshot creates and applies a count in one request, deduplicated by `source` and `snapshot_id`. Its values are absolute observed balances, not deltas: products omitted from the snapshot remain unchanged.

The count workspace shows mutations only after organization membership resolves to administrator, branch manager or inventory operator. Other roles see read-only counts; terminal counts never offer apply/cancel controls. Switching organizations resets count form/mutation state. A server 403 refreshes membership and count queries while preserving the denial message. These controls are UX safeguards, not authorization: the Go API independently enforces current role, branch and tenant access on every mutation, including revocation after a form was opened.

Simulations are exploratory scenarios, never executable inventory or procurement approvals. Legacy scenarios use a shared arrival day. A scenario with supplier and/or source context revalidates current supplier terms, safe forecasted source surplus, and configured transport route as applicable, then records whether constraints were validated, exact constrained cost when available, and baseline/target/source projections. `timing_policy_validated` marks evaluated context; `timing_feasible` is null without context or otherwise compares arrival assumptions against current lead times. An impossibly early arrival makes `constraints_validated` false. Arrival dates remain assumptions; creating an operational purchase or transfer requires its own current authorization, policy, stock, and approval checks.

Real-worker browser acceptance covers ranked transfer versus late supplier alternatives, source-constrained simulations, early-arrival warnings, and rejection of transfers exceeding safe source surplus. Simulations leave balances and movements unchanged. Recommendations include dated released incoming purchases: draft and approved-but-unreleased orders do not remove a shortage, while sufficient released incoming removes duplicate supply recommendations without increasing on-hand stock. This is not full transport-capacity optimization or a production forecast-quality evaluation.

## Purchasing, multistep approvals, and revisions

Purchase orders move through `draft -> pending_approval -> approved -> released -> partially_received | completed`. `cancelled` is terminal; an unreleased `rejected` order can be recalled to draft with a new version.

1. `POST /purchase-orders` prices every item through `supplier_products` using server-side MOQ, pack multiple, and integer unit cost. Client-supplied line costs or totals are rejected. Draft orders start at version 1.
2. `POST /approval-policies` configures approval policies with conditions and up to 10 ordered steps:
   - `name`, `min_amount_minor`, optional `branch_id`.
   - Optional `category_id`: matches orders containing products in the specified category.
   - Optional `risk_level` (`healthy`, `warning`, `critical`): matches orders with evaluated inventory risk severity at or above the threshold.
   - `expires_after_hours` between 1 and 720 (defaults to 24).
   - `require_distinct_approvers` (defaults to true) prevents the same subject from approving multiple steps of a single document version.
   - `steps`: array of `{ "approver_role": "...", "allow_self_approval": false }`.
3. `POST /purchase-orders/{id}/submit` snapshots the matching policy's ordered steps, records policy ID and expiry, sets step index to 0, and advances status to `pending_approval`.
4. Step-by-step approval and revision:
   - All approve/reject/request-changes requests require the displayed `version` and zero-based `step_index`. Missing guards return 422; mismatches return 409 under the purchase row lock without recording a decision. This prevents a stale client from authorizing a different revision or later step, including policies allowing repeated approvers.
   - `POST /purchase-orders/{id}/approve`: Approver must hold the active step's role and destination branch authority. Distinct-approver policies reject duplicate approval by the same actor on the same document version. Only the final step advances status to `approved`.
   - `POST /purchase-orders/{id}/reject`: Approver rejects the order.
   - `POST /purchase-orders/{id}/request-changes`: Requires a non-empty `reason` (up to 2000 characters). Records the decision, returns the order to `draft`, clears approval state, and increments the document `version`.
   - `POST /purchase-orders/{id}/recall`: Purchaser recalls a `pending_approval`, `approved`, or `rejected` order with the current `version` and a required `reason`. Returns the document to `draft`, clears approvals, and increments the `version`.
5. `PATCH /purchase-orders/{id}`:
   - Edits only current `draft` orders; requires `version` matching the current draft.
   - Completely reprices items on the server against current supplier terms.
   - Clears prior approval state and increments `version`.

6. `POST /purchase-orders/{id}/release` enforces:
   - Order status is `approved`, with complete approval steps matching `approved_version`.
   - Current timestamp is before `approval_expires_at`.
   - Approver authority revalidation: re-queries `memberships` for every approver across the version to confirm active membership, role qualification, and current destination branch scope. Demoted or revoked approvers fail closed with 409.
7. `POST /purchase-orders/{id}/receive` and `POST /transfers/{id}/receive` record goods receiving with explicit support for accepted and damaged/rejected quantities:
   - Each item line supports `quantity_milli` (or `accepted_milli`), `rejected_milli`, and `rejection_reason`.
   - Rejection reason is required (up to 500 characters) whenever `rejected_milli > 0`.
   - In purchase orders, only accepted quantities increment `received_milli` and add to inventory balances/movements; rejected items remain outstanding on the order so suppliers must deliver replacement goods. Over-receipt beyond outstanding expected balance is rejected with 409.
   - In transfers, destination stock balances increment only by accepted quantities; in-transit accounting considers both accepted and damaged quantities so transfers complete once all dispatched goods are accounted for.
   - Every receipt creates an immutable record in `goods_receipts` and structured lines in `goods_receipt_items` (with tenant RLS and rollback downgrade guard SQLSTATE 55000).
8. `GET /receipts`: Paginated list of recorded goods receipts with subquery-aggregated `items` from `goods_receipt_items`, filterable by `document_id` and `document_type`.
9. `GET /approvals` lists historical decisions including decision type (`approve`, `reject`, `request_changes`, `recall`), document version, step index, and explanatory reason.
8. `GET /approvals` lists historical decisions including decision type (`approve`, `reject`, `request_changes`, `recall`), document version, step index, and explanatory reason.

### Browser approval workspace

`/approvals` separates Inbox, History and Policies. The inbox requests only server-filtered pending purchase orders and exposes pages using the API's `next_offset`. Review shows persisted item quantities, unit costs, total in currency minor units, current version/step/role and expiry. Approve, reject and request-changes send the reviewed version and step. The browser does not calculate approval authority or release an order automatically. An organization administrator can create an amount/branch policy with 1–10 ordered roles, creator restrictions, expiry and distinct approvers. Policy editing, deactivation, and reactivation are implemented with optimistic version locking (ersion). Submissions match only active policies; existing submitted orders keep their frozen policy snapshot and remain approvable. Branch reference selection supports paginated fetching with sentinel detection and tenant reset. Category and risk condition selection and display are fully implemented.

`/purchase-orders` retains creation, submission, separate supplier release, cancellation and receiving. Its saved-order workspace pages through orders, prepopulates complete draft lines for replacement, and submits the displayed version without costs/totals. Recall requires a reason and current version for pending, approved or rejected unreleased orders. A conflict preserves entered values; refresh/reload deliberately closes the stale selection before another review. Tenant switching unmounts approval and revision forms so one organization's selected document or entered reason cannot be submitted into another organization.
