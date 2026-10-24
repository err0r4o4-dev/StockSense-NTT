# Inventory adjustment workflow

The Inventory route uses the unchanged persisted `POST /inventory/adjustments`. Go remains authoritative for stock-role authorization, branch/location scope, reservations, nonnegative resulting stock, tenant relationships, idempotency and the balance/movement/audit/outbox transaction. The browser never computes a resulting balance.

## Access and exact input

Only a current, successful, non-fetching organization membership snapshot containing one unique selected organization with `organization_admin`, `branch_manager` or `inventory_operator` exposes the form. Missing, malformed, duplicate, unknown-role, error and refreshing snapshots fail closed. Submit rechecks the current query-cache state, not just the last rendered role. Go still reauthorizes every request; hiding a form is not a server security control. A 401/403 removes mutation controls until explicit access refresh.

Unsaved drafts reset when the organization changes or access disappears. Location/product references come from existing saved tenant resources. Quantity remains raw text until signed integer syntax is validated; only then is it converted to an exact nonzero integer within ±1,000,000,000,000. No decimal/exponent or long-prefix truncation is accepted. The input deliberately does not use native number coercion or a browser character cap that could change an entered amount. Reasons are trimmed and bounded to 3–500 characters.

## Submission and reconciliation

Each logical submission freezes its validated body and UUID idempotency key. Pending submissions disable editing and reject double dispatch; no automatic mutation retries occur. A successful response must contain the matching tenant/product/location, bounded on-hand/reserved quantities and valid saved timestamp. The UI reports acceptance only after validation, clears the inputs, and invalidates balances, movements and counts for the origin organization only.

Network failures, 5xx, malformed/mismatched 2xx and conflicts remain unconfirmed. Retry sends exactly the frozen body and key, rather than creating another stock movement. A definitive 422 releases the draft for correction. Permission denial does not erase a previously uncertain logical request. The unchanged server's replay rules still apply: changed role/branch scope can prevent same-key replay and require operational reconciliation.

Unconfirmed requests live in a dedicated tenant-keyed, non-garbage-collected query-cache entry until a validated success or definitive validation rejection. Switching away and back can recover the same logical request only for its original organization. Key-matched cleanup prevents a late old completion from deleting newer recovery state. Existing SessionGate subject-change/sign-out cleanup removes this cache with other protected data. It is **in-memory only**: reload, session loss or tab closure loses retry details. After losing them, inspect saved movements and reconcile with an administrator before submitting a replacement; no durable/offline recovery guarantee is claimed. Aborting/navigation does not revoke a stock mutation already accepted by Go.

Evidence and real-backend acceptance limits: `docs/deployment/inventory-adjustments-2026-10-21.md`.
