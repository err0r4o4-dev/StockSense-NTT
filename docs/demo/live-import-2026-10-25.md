# StockSense video demo: live import record (2026-10-25)

The authorized synthetic demonstration pack was imported into the deployed StockSense site at <https://d2j4h8wckxlww0.cloudfront.net> under the separate organization **StockSense Video Demo THB** (`956c2adc-2f0d-47c4-8efc-26f13bd2dd7c`). Existing Favorita/M5/UCI organizations were not changed.

The organization now contains:

- Two branches: `BKK-01` กรุงเทพฯ Demo and `CM-01` เชียงใหม่ Demo.
- Three demo products (`DEMO-RICE-5KG`, `DEMO-NOODLES-6`, `DEMO-WATER-12`), three suppliers, and three supplier terms.
- Six opening stock balances totaling **2,265 product units** (2,265,000 milli-units), with zero reservations and six stock movements.
- Two committed sales imports covering 54 days (2026-09-01 through 2026-10-24): 162 rows per branch, **324 inserted observations, 0 duplicates**.
- Six persisted `lightgbm` forecasts, each with 54 training rows and seven future points (2026-10-25 through 2026-10-31), plus six stock risks and three recommendations.
- One purchase-order draft for 200 rice bags (29,000 THB) and one water transfer draft (BKK backroom to CM backroom).

The purchase and transfer drafts remain unapproved. No approval, release, dispatch, receipt, or replenishment mutation was performed. The live forecast calls used the deployed API/worker; no Bedrock call or deployment was performed as part of this import.

## Verification evidence

The read-only verification was run through the authenticated browser session with the organization header and retry handling for transient staging cold starts. It returned `PASS` at `2026-10-25T15:00:54Z` and rechecked catalog counts, import status/counts, inventory totals and reservations, dashboard movement count, forecasts, risks, recommendations, drafts, transfer routes, and the no-self-approval policy. The machine-readable result is [`verification.json`](../../.local/demo-web-import-20261025/verification.json).

The original import responses and immutable payload hashes are in [`import-BKK-01.json`](../../.local/demo-web-import-20261025/import-BKK-01.json) and [`import-CM-01.json`](../../.local/demo-web-import-20261025/import-CM-01.json). The dashboard screenshot captured after selecting the demo organization is [`dashboard-final.png`](../../.local/demo-web-import-20261025/dashboard-final.png).

The staging release intermittently returned `401` from `/auth/session` while the data endpoints remained readable and verified. A UI route smoke run was therefore recorded as partial (`verification-ui.json`); this does not change the successful persisted-data verification or the imported records.
