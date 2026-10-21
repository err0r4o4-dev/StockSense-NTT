# Saved audit event browser

This read-only refinement reuses existing `GET /audit?limit=21&offset=N`, server-authorized for organization administrators and tenant-scoped by Go/PostgreSQL. No new event producer, export, mutation, permission grant or browser authorization substitute is introduced. Existing `resource_id` values are request paths written by Go, not inferred record UUIDs or clickable actions.

Show 20 records per server page with one sentinel indicating older records. Keep original server order, UUID, timestamp, actor, action and resource reference. Validate tenant ownership, UUIDs, timestamps, duplicate IDs and at-most-21 response size before showing any records. Explicit loading/empty/error/403/retry/refresh states hide stale cached rows. Tenant and offset belong in the query key; component identity resets paging on organization change and requests are cancellable. Refresh returns to offset zero and fetches latest rather than treating a cached older snapshot as authoritative.

Offset pagination is not a stable snapshot: concurrent new events can shift records between pages. It is not a complete export or proof of all organizational activity. Stop at the existing server's maximum accepted offset of 100,000; never send an out-of-range offset that the server would reset to zero. No before/after values, reasons, stock impacts or actor profile details are invented from this minimal event schema.

Acceptance: focused paging/tenant/error/refresh tests, production graph and routing regression, bounded browser presentation plus web typecheck/lint/build. Real signed-session PostgreSQL audit acceptance remains pending the approved executable environment. Phase 11/15/16 remain incomplete.

Locally implemented and UI-verified; evidence and unrun acceptance: `docs/deployment/audit-trail-2026-10-20.md`.
