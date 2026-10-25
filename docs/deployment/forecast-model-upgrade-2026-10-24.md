# Forecast model upgrade checkpoint — 2026-10-24

## Implemented

The Python worker now uses rolling-origin chronological evaluation for model selection. It compares the existing seven-day Seasonal Naive baseline with the existing deterministic LightGBM candidate at up to three recent origins, aggregates the holdout errors, selects strictly lower MAE, and refits the selected candidate on all observations. A short history still uses the existing last-observation fallback. Holdout observations never enter feature construction or recursive predictions.

Offline evaluation reports identify the method as `rolling_origin_recursive_holdout` and include the number of folds. The public forecast response keeps the existing contract and records that metrics are retrospective rolling holdouts.

The worker example environment is prepared with the metadata-verified Bedrock inference profile `global.amazon.nova-2-lite-v1:0` for Amazon Nova 2 Lite. `AI_EXPLANATION_PROVIDER=disabled` and `BEDROCK_LIVE_INFERENCE_ENABLED=false` remain the defaults. No Bedrock request, AWS deployment, model-access change or pricing-rate entry was made in this change. Global routing may use multiple AWS Regions; the competition destination-region policy is still unresolved.

## Verification

The isolated worker test command completed **80 passed**:

```powershell
docker run --rm --network none --read-only ... python -m pytest tests -q -p no:cacheprovider
```

The source was mounted read-only, the container had no network, and temporary pytest files used an in-memory filesystem. The native Windows worker environment was not used because its Python socket policy remains blocked in this workspace.

## Still required before choosing Chronos-2

Chronos-2 is a benchmark candidate, not an activated production dependency. Its official package/model path supports zero-shot univariate, multivariate and covariate-informed forecasting ([repository](https://github.com/amazon-science/chronos-forecasting), [model package](https://pypi.org/project/chronos-forecasting/)). StockSense still supplies one product-location series and does not send promotion, stockout or lead-time covariates. A fair decision needs representative authorized sales history, the same rolling folds and metrics, and an approved CPU/GPU or SageMaker runtime. No model weights were downloaded automatically.
