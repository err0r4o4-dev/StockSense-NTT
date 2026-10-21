# Worker request boundary checkpoint — October 20, 2026

Scope: local stateless Python forecasting request validation and internal bearer-token comparison. No API contracts, database/schema, Cognito, environment values or infrastructure were changed.

## Reproduced defects and focused fixes

- Valid canonical observations near the end of year 9999 passed request validation but overflowed during forecast-date construction. Three model-level rejection cases failed, and two authenticated HTTP requests returned 500 instead of 400. The request validator now checks that the complete horizon fits the remaining calendar, using the latest sorted observation. The inclusive last supported forecast day remains valid.
- A non-ASCII incorrect authorization header raised `TypeError` in string `hmac.compare_digest`, disconnecting rather than returning the documented 401. Both operands are now UTF-8 bytes; exact constant-time comparison and the nonempty configured-token requirement remain intact. The regression uses a real local HTTP socket, then verifies `/healthz` still responds.

## Actual verification

Commands use the existing bounded runner from the repository root and the installed worker virtual environment; no dependencies were installed.

- RED: `python scripts/verify_local.py command --name worker-boundaries-red --timeout 45 -- services/ai-worker/.venv/Scripts/python.exe -m pytest services/ai-worker/tests/test_forecasting.py services/ai-worker/tests/test_http_server.py -q -k 'calendar or nonascii'`: **6 failed, 6 passed**, exit 1. Evidence: `.local/verify/20261020T222255-65cfc2ee/`. Pytest also reported cache-directory write warnings.
- First full GREEN attempt: **37 passed, 3 setup errors**, exit 1. All three errors were pytest's denied default temporary-directory access, not forecast assertions. Evidence: `.local/verify/20261020T222346-8490d4fa/`.
- Approved bounded rerun with a fresh workspace-local temporary directory: `services/ai-worker/.venv/Scripts/python.exe scripts/verify_local.py command --name worker-boundaries-green --timeout 60 -- services/ai-worker/.venv/Scripts/python.exe -m pytest services/ai-worker/tests -q -p no:cacheprovider --basetemp .local/pytest-worker-boundaries-20261020-2224`: **40 passed**, exit 0. Evidence: `.local/verify/20261020T222422-26b19227/`.
- Independent read-only code review found no blocking issue in these validation/auth changes and tests. Its focused 37-test run passed with a cache-directory warning. The inclusive last-day test uses the fallback path; it is not a separate trained-model boundary acceptance test.

These results do not verify production hosting, load limits, queues, recovery, live Cognito, or new Go/PostgreSQL/race acceptance. Smart App Control was neither retried nor bypassed. Native Excel dependency/resource-bound investigation remains open. No phase is newly completed and production is not ready.
