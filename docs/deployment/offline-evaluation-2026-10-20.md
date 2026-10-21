# Offline forecast evidence checkpoint — October 20, 2026

## Locally implemented scope

`python -m ai_worker.evaluate --input request.json --output report.json --data-kind synthetic` reads one local worker-shaped JSON series, validates it with the existing `ForecastRequest`, and runs the actual `forecast()` pipeline. No alternative model, database path, synthetic ingestion or network integration was introduced.

Reports include exact original-byte SHA-256, caller-declared/unverified data kind, history coverage, chronological seven-day holdout metadata or explicit insufficient-history status, and the existing real model response. Metrics and limits are not invented. Output is exclusively published through a flushed same-directory temporary file and a no-overwrite hard link; normal error handling cleans up temporary output. Existing/competing reports and even the input file cannot be overwritten. Filesystems without hard-link support fail safely. This does not certify crash recovery/durability; an interrupted process can leave an owned temporary file.

Input byte size shares the HTTP worker's 1,000,000-byte cap. Invalid byte sequences, malformed JSON, invalid schema/dates and oversize inputs return safe diagnostics without an output file. JSON exceeding the interpreter recursion limit is now handled at both local CLI and authenticated HTTP parsing boundaries; before the fix the CLI printed a traceback and HTTP disconnected. Existing token/auth, tenant ownership in Go, and operational stock behavior are unchanged.

## Actual tests and evidence

Independent bounded review found no blocking issue. Added its suggested valid-input-at-exactly-1,000,000-bytes and BOM-prefixed hash/decoding cases. Final reviewed full worker suite: **56 passed**, exit 0, `.local/verify/20261020T225259-20702d8a/`, using the same bounded command with name `worker-evaluation-reviewed` and a fresh workspace-local `--basetemp .local/pytest-evaluation-reviewed-20261020`. The reviewer inspected source/evidence but did not independently run the 56-test suite.

Commands used the existing worker virtual environment through the bounded runner from the repository root:

```powershell
services/ai-worker/.venv/Scripts/python.exe scripts/verify_local.py command --name worker-evaluation-final --timeout 90 -- services/ai-worker/.venv/Scripts/python.exe -m pytest services/ai-worker/tests -q -p no:cacheprovider --basetemp .local/pytest-evaluation-final-20261020
```

- Initial RED run had 9 failures plus 2 test-setup errors because an auto-generated oversized parameter ID exceeded Windows's environment-variable limit. Corrected short case IDs, not production code. The large local log is preserved at `.local/verify/20261020T223420-56943bc2/`; attempts to tail it with PowerShell timed out, then a bounded Node excerpt identified the setup cause. No process was terminated based on assumption.
- Clean RED: **10 failed**, exit 1, because `ai_worker.evaluate` did not exist. Evidence `.local/verify/20261020T223648-05d22c6f/`.
- An initial multi-file patch failed before applying; the immediate 10-test rerun remained RED. Evidence `.local/verify/20261020T223802-7746998d/`. The corrected patch then produced **10 passed**, exit 0, `.local/verify/20261020T223855-dca30ad0/`.
- A 2,000-deep invalid array was already safely rejected (**1 passed**); increasing to 20,000 reproduced the intended JSON-decoder boundary failure (**1 failed**) in `.local/verify/20261020T224003-c340fa2b/`. Authenticated HTTP reproduced the same uncaught recursion failure (**1 failed**), `.local/verify/20261020T224025-840f16ba/`.
- Parsing-boundary fixes produced **52 passed**, exit 0, `.local/verify/20261020T224053-0d995bbe/`.
- Added competing-writer/no-overwrite cleanup and private model-failure diagnostics coverage: final full worker suite **54 passed**, exit 0, `.local/verify/20261020T224221-0e9d9e8b/`.

CLI tests execute real Python subprocesses and actual worker models. Measured constant-series forecasts have literal expected points/metrics; short history has null metrics, zero actual demand has undefined/null WAPE, repeat execution preserves digest/points/metrics without requiring equal timestamps. Model failure alone is injected to exercise safe diagnostics. Publication-race testing uses the actual failing exclusive `os.link`, not a successful mock writer. Full suite also retains real local HTTP and three generated-scenario model integrations.

No real observed series was evaluated in this checkpoint. The `observed` test is a caller declaration on a local constructed fixture and is explicitly not real-world evidence. No schedule, registry, queue, stock mutation, service deployment, dependency install, network fetch or production result occurred. Fresh Go/PostgreSQL/race and real authenticated CSV acceptance remain pending. No phase is newly completed.
