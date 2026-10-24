# Forecast fixture and date-validation checkpoint — October 20, 2026

## Opt-in synthetic acceptance

Generator version 1.2 adds named intermittent-weekly and final-28-day promotion fixtures without changing baseline sales values, reference data or CSV shape. Dates remain daily/contiguous, including explicit zeros, with integer thousandths and explicit scenario provenance. No database access, automatic seed, inventory mutation, new production model or fake successful business response is introduced. Exact transforms and limitations are in `docs/ai/worker.md`.

The new generator tests first failed because scenario selection was unsupported (5 failed / 3 existing passed), then passed after implementation (8 passed). Evidence: `.local/verify/20261020T214629-ef6f45b6/` and `.local/verify/20261020T214705-a06ddc64/`. Commands use the synthetic virtualenv and bounded `scripts/verify_local.py command --timeout 30`, running `pytest -q data/synthetic/tests/test_generate.py -p no:cacheprovider` with unique workspace-local `--basetemp` directories.

Generated CSVs from each of the three scenarios feed the actual worker request/model implementation, not mocked predictions. The integration tests check seven correctly dated nonnegative integer predictions, finite measured holdout errors, and unchanged candidate predictions when held-out actuals change. Focused run: 3 passed, exit 0 (`.local/verify/20261020T214755-8d649854/`). These are synthetic test results, not real-data accuracy, savings or production effectiveness evidence.

Baseline compatibility was additionally measured against the pre-change generator read from repository HEAD: all four generated CSV files are byte-identical for seed 17 and end date October 18, 2026 (`.local/verify/20261020T221146-6e46dfd8/`, exit 0). Their SHA-256 values are now pinned in the existing deterministic test, and scenario tests assert exact version/parameter provenance. The strengthened generator suite still passes all 8 tests (`.local/verify/20261020T221235-da36713e/`, exit 0). Reproducibility remains tied to the locked runtime/dependencies. Provenance JSON intentionally changes for generator version/parameters.

## Canonical worker dates

Investigation found that `date.fromisoformat` accepted compact and ISO-week dates despite the documented `YYYY-MM-DD` contract. New unit/HTTP regressions reproduced this: 4 failed, 2 already-invalid forms passed, 24 unrelated tests deselected (`.local/verify/20261020T215010-344a9c2e/`). The validator now compares the parsed date's canonical ISO representation with the supplied string before any forecasting. HTTP tests require a safe 400 response and continued health availability.

Final command from root:

```powershell
& services/ai-worker/.venv/Scripts/python.exe scripts/verify_local.py command --name worker-full --timeout 45 -- services/ai-worker/.venv/Scripts/python.exe -m pytest -q services/ai-worker/tests -p no:cacheprovider --basetemp=.local/pytest-worker-canonical-green
```

Result: 33 passed in 8.98s, exit 0; includes real loopback authenticated HTTP integration, numeric limits, safe failures, chronological evaluation and generated-fixture/model integration. Evidence `.local/verify/20261020T215038-3a84d329/`. An initial integration command used an incorrect relative executable path and did not start; the focused/final runs above used corrected paths. No Go executable, PostgreSQL integration, live Cognito, remote CI or production deployment was run for this slice. Model operations, scheduled consumers and real-data effectiveness remain pending; no phase is newly completed.
