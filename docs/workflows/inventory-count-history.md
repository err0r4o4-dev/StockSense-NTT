# Saved physical-count history

The `/inventory` workspace reuses `GET /inventory/counts?limit=21&offset=N`. Go scopes locations/counts/items/products by organization and filters authorized branches; page ordering is `created_at DESC,id`. No backend schema or endpoint changed for this UI.

The browser validates the complete21-row page, including the sentinel, before displaying20 counts. UUID tenant/count/product ownership, unique count/product IDs, supported lifecycle state, bounded integer quantities, timestamps and saved variance consistency must agree. It displays original server quantities and variance; validation is not authoritative stock calculation. Invalid pages and loading/fetching/paused/error/403 states conceal previously cached rows and mutation controls. Safe errors expose no raw transport diagnostics. Current-page retry and forced latest-page refresh are separate actions. Organization changes reset offset and abort the old read.

Each count displays saved location, identity, reason, actor and timestamps. A native keyboard disclosure exposes every counted product, SKU/name/ID, counted/expected/reserved/variance thousandths and captured balance timestamp in a labeled horizontally scrollable table. Source/snapshot metadata appears only when supplied. Existing current-membership checks gate draft apply/cancel; Go independently reauthorizes and protects stale snapshots/reservations. A refreshed terminal count no longer offers draft actions.

This is offset browsing, not a stable point-in-time snapshot, total count, complete export or full count-management system. Inserts can shift pages; maximum offset100000 matches server bounds. History refresh does not prove a previously unconfirmed mutation failed. Current create/apply/cancel retry reconciliation remains open; do not submit replacement mutations until the original outcome is known.

Evidence and outstanding real-backend gates: `docs/deployment/count-history-2026-10-21.md`.
