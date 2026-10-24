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

The request accepts 1--3,660 observations and a 1--90 day horizon. Dates are normalized into ascending order, must be unique contiguous ISO `YYYY-MM-DD` days, and quantities must be integer thousandths between 0 and 1,000,000,000,000 inclusive. Compact dates (`20261018`), ISO week dates (`2026-W42-7`), timestamps and impossible calendar dates are rejected rather than silently reinterpreted. Unknown fields, out-of-range values, invalid JSON, and type coercion are rejected with `400 {"error":"invalid_request"}`. Missing or bad tokens produce `401 {"error":"unauthorized"}`; bodies over 1 MB produce `413 {"error":"payload_too_large"}`. Forecast execution errors return `500 {"error":"internal_error"}` without exposing exception messages or dropping the connection before a response.

The entire requested forecast horizon must fit within Python's supported calendar (through `9999-12-31` inclusive). Requests that would overflow return the same safe 400 validation response before model execution. Non-ASCII incorrect authorization headers return the safe 401 response instead of disconnecting. Token comparison remains exact and constant-time over UTF-8 bytes. Local regression and independent review evidence: `docs/deployment/worker-boundaries-2026-10-20.md`.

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

With at least 28 daily observations, the worker evaluates a seven-day seasonal-naive baseline and a deterministic single-threaded LightGBM model at up to three recent rolling chronological origins. Each origin is fitted only on observations before its holdout; the candidate with the lower aggregate MAE is selected, then refit over all supplied observations before emitting future points. `mae` and `wape` are therefore retrospective rolling-holdout metrics, not claims about future performance. A zero holdout total has `wape: null`.

LightGBM uses lag 1/7/14, rolling means over the previous 7/28 observations, and target-date calendar features (weekday, month, day-of-year, weekend). Supervised rows start after 14 past observations; the 28-observation mean uses only available past values when fewer than 28 exist. Feature construction excludes the target observation. Multi-day holdout and future forecasts recursively append predictions, never held-out actual values. Ties select the seasonal baseline. The LightGBM version label includes `features-v2` to distinguish this feature definition.

With fewer than 28 observations, the worker returns `model: "fallback_last_observation"`, repeats the last observed quantity, sets both metrics to `null`, and states the limitation. It does not invent accuracy values.

## Offline evaluation reports

From `services/ai-worker`, use the same installed runtime and the existing worker JSON request shape:

```powershell
uv run --frozen python -m ai_worker.evaluate --input request.json --output report.json --data-kind observed
```

Use `--data-kind synthetic` for generated/test observations. This required label is a caller declaration, never independent provenance verification. Input is a local UTF-8 JSON file (optional BOM), at most 1,000,000 bytes, with the same strict `ForecastRequest` dates, contiguous daily observations, integer quantities and horizon bounds as HTTP. It is one series, not a multi-product CSV import. Export only authorized series locally; the command does not query databases, fetch data, contact the worker server or upload files.

The report includes the SHA-256 of the exact original input bytes, history dates/count, caller-declared data kind and limitations, evaluation holdout/training dates/counts and rolling-fold count, and the real `forecast()` result (model/version, measured metrics, dated predictions, generated timestamp and limitations). Insufficient history is explicitly unmeasured with null metrics and no holdout dates; all-zero actuals leave WAPE null. The final forecast refits on all observations; evaluation training counts describe only the earlier holdout fit, not the final refit. Reports are not byte-identical across runs because the generated timestamp changes; the input digest identifies unchanged source bytes.

Output must name a new file in an existing writable directory on a filesystem supporting hard links. A complete temporary file in that directory is flushed, then published with an exclusive hard link; an existing destination (including a competing writer) is never overwritten. There is no destructive overwrite flag or fallback to partial in-place writes. Temporary output is removed after publication/error during ordinary execution. Power loss/process termination can leave a temporary file; clean up only an identified owned leftover. File/directory durability after a crash is not certified. Reports contain forecasts and metrics derived from potentially private data: keep their destination private and do not publish them automatically.

Exit codes: `0` report created; `2` invalid arguments/input or output creation refused; `1` model evaluation failed. Errors omit raw input/model exception details and stdout does not print the report. Malformed excessively nested JSON is rejected safely at both CLI and HTTP boundaries. Run through the bounded local verification runner when evaluating untrusted inputs; the CLI itself is not an execution sandbox or hard model-runtime limiter. It adds no schedule, model registry, business savings or multi-cohort real-data effectiveness claim. Evidence: `docs/deployment/offline-evaluation-2026-10-20.md`.

## Synthetic CSV data

Generation is explicit and opt-in. From `data/synthetic`:

```powershell
$env:UV_CACHE_DIR = "$PWD\.uv-cache"
uv run --python 3.12 python -m synthetic_data.generate --output .\out --seed 20261019 --end-date 2026-10-18
```

The generator writes deterministic UTF-8 CSV files for exactly three branches (`BKK-01`, `CNX-01`, `KKN-01`), 100 products, and 365 days ending on the inclusive `--end-date`: `sales.csv`, `products.csv`, `opening_stock.csv`, and `suppliers.csv`. If omitted, the end date defaults to yesterday according to the machine's local date. For the October 19, 2026 run above, coverage is October 19, 2025 through October 18, 2026. Use a recent explicit end date when feeding demo sales to the Go API's stale-sales checks.

Reproducibility requires both a pinned seed and end date (and the same locked runtime/dependencies). The seed alone does not freeze a default date that changes each day. `provenance.json` records the resolved start/end dates, seed, generator version, scenario parameters, and an explicit synthetic-data warning; no wall-clock generation timestamp is included. All quantities are integer thousandths. Generator version `1.2` supports explicit `--scenario` selection:

| Scenario | Exact transformation |
| --- | --- |
| `baseline_weekly_seasonality` (default) | Existing weekly variation, small seeded noise and mild product trends. Sales/reference CSV values remain unchanged for the same seed and end date. |
| `intermittent_weekly` | Keep baseline demand only when `(day_index + product_index + branch_index) % 7 == 0`; other daily rows contain explicit zero, not missing observations. Indices start at zero from the dataset start. |
| `promotion_last_28_days` | Double integer baseline quantities for the final 28 inclusive sales dates; preceding dates remain unchanged. |

Append `--scenario intermittent_weekly` or `--scenario promotion_last_28_days` to the generation command. Each selected scenario covers all generated series, is recorded per sales row, and leaves product/supplier/opening-stock CSVs unchanged. Unknown names are rejected before files are written. These fixtures do not simulate receipts, inventory conservation, stockout-censored demand, supplier disruptions or measured business effects. Generation writes only the explicitly selected local output directory; it neither imports sales nor seeds a database.

Generator tests verify exact transforms, full coverage, deterministic bytes, provenance and invalid-name safety. Worker tests read each scenario's generated CSV into the real request/model pipeline and verify dated nonnegative forecasts, measured metrics and holdout isolation. The generator source path is added only to pytest configuration, not worker runtime imports or dependencies. Evidence: `docs/deployment/forecast-fixtures-2026-10-20.md`.

Never treat this output as observed inventory, sales, model evidence, or an integration test fixture for production behavior.

## Verification and operational limits

```powershell
Set-Location services/ai-worker; uv run --python 3.12 pytest
Set-Location ../../data/synthetic; uv run --python 3.12 pytest
```

This service is HTTP-only. It is not SQS-ready: no queue polling, message acknowledgement, retry/dead-letter policy, tenant routing, or asynchronous worker behavior has been implemented. No production deployment, external model registry, database access, or monitoring integration is included.

HTTP integration tests exercise real local sockets for authenticated measured success, wrong/missing tokens, gapped dates, oversized bodies, numeric limits, and safe 500 responses. The bind-config test intercepts `create_server(address)` so `main()` can be checked without occupying a fixed port. Go can launch the module with `HOST=127.0.0.1 PORT=8090` and the same shared token; Go cross-service verification belongs to the API suite, not this Python suite.

## Optional Bedrock explanations

`POST /explain` is a private, authenticated decision-support endpoint. It is disabled unless `AI_EXPLANATION_PROVIDER=bedrock` and `BEDROCK_LIVE_INFERENCE_ENABLED=true` are explicitly configured. The request contains only a bounded `facts` object with integer aggregates already computed by Go; customer names, free text, stock commands and raw sales records are not accepted. The model may select existing `fact_ids` and `caveat_codes` only. Unknown fields, invented values, duplicate selections and non-JSON output are rejected.

The adapter uses the Bedrock Runtime Converse API with an explicit `maxTokens` limit, short timeout, standard retries and a local rate limit. The worker image installs the bounded `boto3>=1.35,<2` range; a native local live-inference environment must install that range privately before enabling the provider. It uses the normal boto3 credential chain (AWS SSO/profile locally or an IAM task role in AWS); no access keys are stored in source. Responses include model/prompt provenance, input digest, latency, token usage and an estimated cost. Numerical forecasts, purchase/transfer quantities, approval and stock mutations remain deterministic Go behavior. Provider failure is reported as an error; the worker does not silently fall back to mock inference.

One approved local live request succeeded on 2026-10-23 with Nova Micro after verifying the then-current model/profile, IAM permission and published Singapore rates. The example environment is now prepared for the metadata-verified `global.amazon.nova-2-lite-v1:0`; this is configuration only and has not been invoked. Evidence, observed tokens/cost/response, retry count and environment cleanup are recorded in [bedrock-live-inference-2026-10-23.md](../deployment/bedrock-live-inference-2026-10-23.md). The competition's permitted destination-region set is not included in the supplied material, so that policy gate remains open and no additional request should be sent until it is confirmed. This verifies one local worker call only; it does not establish ECS/Fargate, AWS Application, Cognito/browser, or full Track B acceptance. Local forecasting tests do not call AWS.
