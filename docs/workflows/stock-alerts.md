# Stock health and in-app alerts

Stock health is calculated in Go for each active product/branch pair with saved balances or a forecast. Quantities aggregate all authorized storage locations. Dashboard counts refer to these pairs, not distinct products. Inventory rows retain location quantities and display the branch assessment.

| Level | Rule, highest priority first |
| --- | --- |
| Critical / red | Current available stock is zero, or projected demand exceeds stock during the current seven-day horizon. |
| Warning / amber | Current available stock or any projected daily balance is below configured product safety stock. |
| Healthy / green | A valid current seven-day daily forecast exists and all balances remain at or above safety stock. |
| Not assessed / neutral | No valid current forecast exists and current stock does not already trigger a threshold alert. |

Available stock excludes reservations and in-transit goods. Confirmed purchase-order and dispatched-transfer remainders affect only their expected arrival day in the projection. Missing or invalid forecasts never establish healthy stock. Forecast points must cover seven consecutive days starting today in UTC; thresholds remain useful when forecasts expire. A zero safety threshold still permits a critical empty-stock alert.

```mermaid
flowchart TD
  A[Stock, safety threshold or forecast changes] --> B[Server evaluates authorized product/branch pairs]
  B --> C{Severity}
  C -->|Critical or warning| D[Create or update active alert]
  C -->|Healthy| E[Resolve alert and retain history]
  C -->|Not assessed| F[Close outdated episode as unassessed; show neutral state]
  D --> G[Dashboard, inventory severity rail and notification bell]
  G --> H[Open exact branch/product risk details]
  H --> I[Review replenishment plans]
```

Relevant inventory, forecast, product, purchase-order, transfer and replenishment mutations reconcile alerts in the same organization-locked transaction as their audit, stock and outbox changes. Failed mutations roll back all changes. A repeated assessment at the same severity retains the same alert and acknowledgments. A severity change resolves the old episode and creates a new unread episode. Recovery, unavailable forecasting evidence and archival retain distinct resolution reasons.

The bell reads active alerts from `GET /api/v1/stock-alerts`. Opening it explicitly calls the idempotent `POST /api/v1/stock-alerts/evaluate`; repeated GET/refetch operations never write. Evaluation also initializes alerts for existing stock. This release has no periodic assessment job, external push, email or SMS. Time alone does not persist alert transitions until an explicit evaluation or relevant mutation occurs. Saved alerts show their assessment timestamp; `/stock-health` and dashboard always assess on read.

The compact bell panel presents text-only message cards: pale red for critical and pale amber for warning, with an explicit severity label, product, branch/SKU, reason and saved assessment time. Each card opens the exact risk details. The panel omits the assessment toolbar, history toggle, all-risks shortcut and acknowledgment actions to keep attention on notifications. Paging appears only when another page exists or the user is beyond page one. Empty/loading states are neutral and never imply healthy stock. Failed reads and uncertain evaluations retain explicit retry actions, including the original evaluation request after remount. Opening a card does not acknowledge it; the badge continues to reflect the server's unread count.

Acknowledgment is persisted per organization, alert and signed-in subject. It affects only that user's unread count and never changes severity, stock or another user's unread state. `history=true` includes resolved episodes. Reads, evaluation and acknowledgment apply server-side organization and branch authorization. Restricted runtime grants and forced tenant RLS protect both alert tables. The existing realtime access boundary conceals cached data on scope loss, including header notifications.

Deploy migration `000019_stock_alerts` before running the updated API, and apply the explicit runtime-role grants when provisioning. The down migration allows an empty schema rollback and refuses to delete alert history (SQLSTATE `55000`). No production migration or deployment is performed by this feature change.
