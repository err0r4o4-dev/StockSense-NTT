# AI worker and synthetic data

`services/ai-worker` is a stateless internal HTTP service. It has no database client, queue consumer, or stock mutation capability.

## Local worker

From `services/ai-worker`:

```powershell
$env:AI_WORKER_TOKEN = "replace-with-a-long-random-shared-secret"
$env:HOST = "127.0.0.1"
$env:PORT = "8090"
$env:UV_CACHE_DIR = "$PWD\.uv-cache"
uv run --python 3.12 python -m ai_worker.server
```

`python -m ai_worker.server` reads `HOST` and `PORT` at startup. Defaults are `0.0.0.0:8090` for container compatibility; set `HOST=127.0.0.1` for local-only access. `PORT` must be an integer from 1 to 65535. Build the container from that directory with:

```powershell
docker build -t stocksense-ai-worker .
docker run --rm -p 127.0.0.1:8090:8090 -e AI_WORKER_TOKEN="replace-with-a-long-random-shared-secret" stocksense-ai-worker
```

`GET /healthz` is intentionally unauthenticated for container health checks. `POST /forecast` fails closed unless `Authorization: Bearer <AI_WORKER_TOKEN>` exactly matches the configured nonempty token. Unknown routes return 404. Forecast request bodies must be JSON and are bounded to 1 MB.

## Forecast contract

The Go API is the only intended caller. It supplies one already-authorized product-location daily series; it must not expose this endpoint publicly.

```http
POST /forecast
Authorization: Bearer <AI_WORKER_TOKEN>
Content-Type: application/json

{
  "series": [
    {"date": "2025-01-01", "quantity_milli": 12000},
    {"date": "2025-01-02", "quantity_milli": 13500}
  ],
  "horizon_days": 7
}
```

The request accepts 1--3,660 observations and a 1--90 day horizon. Dates are normalized into ascending order, must be unique contiguous ISO `YYYY-MM-DD` days, and quantities must be integer thousandths between 0 and 1,000,000,000,000 inclusive. Unknown fields, out-of-range values, invalid JSON, and type coercion are rejected with `400 {"error":"invalid_request"}`. Missing or bad tokens produce `401 {"error":"unauthorized"}`; bodies over 1 MB produce `413 {"error":"payload_too_large"}`. Forecast execution errors return `500 {"error":"internal_error"}` without exposing exception messages or dropping the connection before a response.

Successful responses always have this shape:

```json
{
  "model": "seasonal_naive",
  "model_version": "seasonal-naive-v1",
  "metrics": {"mae": 1000.0, "wape": 0.08},
  "points": [{"date": "2025-02-01", "quantity_milli": 12000}],
  "training_rows": 31,
  "generated_at": "2026-10-19T00:00:00Z",
  "limitations": ["..."]
}
```

With at least 28 daily observations, the worker holds out the final seven days, fits a seven-day seasonal-naive baseline and a deterministic single-threaded LightGBM model using only earlier observations, then selects the lower measured MAE. It refits the selected candidate over all supplied observations before emitting future points. `mae` and `wape` are therefore holdout metrics, not claims about future performance. A zero holdout total has `wape: null`.

LightGBM uses lag 1/7/14, rolling means over the previous 7/28 observations, and target-date calendar features (weekday, month, day-of-year, weekend). Supervised rows start after 14 past observations; the 28-observation mean uses only available past values when fewer than 28 exist. Feature construction excludes the target observation. Multi-day holdout and future forecasts recursively append predictions, never held-out actual values. Ties select the seasonal baseline. The LightGBM version label includes `features-v2` to distinguish this feature definition.

With fewer than 28 observations, the worker returns `model: "fallback_last_observation"`, repeats the last observed quantity, sets both metrics to `null`, and states the limitation. It does not invent accuracy values.

## Synthetic CSV data

Generation is explicit and opt-in. From `data/synthetic`:

```powershell
$env:UV_CACHE_DIR = "$PWD\.uv-cache"
uv run --python 3.12 python -m synthetic_data.generate --output .\out --seed 20261019 --end-date 2026-10-18
```

The generator writes deterministic UTF-8 CSV files for exactly three branches (`BKK-01`, `CNX-01`, `KKN-01`), 100 products, and 365 days ending on the inclusive `--end-date`: `sales.csv`, `products.csv`, `opening_stock.csv`, and `suppliers.csv`. If omitted, the end date defaults to yesterday according to the machine's local date. For the October 19, 2026 run above, coverage is October 19, 2025 through October 18, 2026. Use a recent explicit end date when feeding demo sales to the Go API's stale-sales checks.

Reproducibility requires both a pinned seed and end date (and the same locked runtime/dependencies). The seed alone does not freeze a default date that changes each day. `provenance.json` records the resolved start/end dates, seed, generator version, scenario, and an explicit synthetic-data warning; no wall-clock generation timestamp is included. All quantities are integer thousandths. The sole current scenario is `baseline_weekly_seasonality`, included per sales row; it models weekly variation, small seeded noise, and mild product trends.

Never treat this output as observed inventory, sales, model evidence, or an integration test fixture for production behavior.

## Verification and operational limits

```powershell
Set-Location services/ai-worker; uv run --python 3.12 pytest
Set-Location ../../data/synthetic; uv run --python 3.12 pytest
```

This service is HTTP-only. It is not SQS-ready: no queue polling, message acknowledgement, retry/dead-letter policy, tenant routing, or asynchronous worker behavior has been implemented. No production deployment, external model registry, database access, or monitoring integration is included.

HTTP integration tests exercise real local sockets for authenticated measured success, wrong/missing tokens, gapped dates, oversized bodies, numeric limits, and safe 500 responses. The bind-config test intercepts `create_server(address)` so `main()` can be checked without occupying a fixed port. Go can launch the module with `HOST=127.0.0.1 PORT=8090` and the same shared token; Go cross-service verification belongs to the API suite, not this Python suite.
