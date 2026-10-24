# Saved import history checkpoint — October 20, 2026

Production remains **NOT READY**. This checkpoint implements a read-only UI over an existing API; it does not complete Phase 5 or verify live authentication/persistence.

## Implementation and boundaries

`apps/web/src/features/imports/import-history.tsx` uses existing `GET /imports`, which returns at most the latest 100 tenant-scoped committed `import_jobs`. The unchanged Go handler requires read authority and rejects branch-restricted memberships rather than exposing a potentially cross-branch batch. Resolved read-only members can inspect history without receiving import permission.

The UI validates UUIDs, organization ownership, inserted counts, timestamps, list bounds and duplicate job IDs. Twenty-row local pagination exposes every returned record, with truthful latest-100 coverage wording. Source, job ID, actor, original server timestamp and inserted rows are displayed. `row_count` is newly inserted observations, not submitted rows or duplicates. No queued/failed status, deletion, replay, cancellation, export or background lifecycle is invented.

Queries are tenant-keyed and cancellable; the parent keys the component by organization. Loading and errors hide cached rows. Refresh/retry reset paging; a successful existing import response invalidates history. The table is a named keyboard-focusable horizontal scroll region for narrow screens. This is not a complete accessibility audit.

## Verification evidence

All commands used existing local dependencies and the bounded `scripts/verify_local.py` runner unless noted. Evidence directories retain command arguments, logs, exit status and cleanup outcomes.

- Missing-module RED: `.local/verify/20261020T224754-65e05527/`; Vitest could not import the not-yet-implemented history module. No test cases ran.
- Initial implementation: 31 passed / 1 failed due to a case-sensitive test matcher; corrected the matcher, not production behavior. Focused GREEN: 32 passed / 2 files, `.local/verify/20261020T224946-74d11ef8/`.
- Removing successful-import invalidation reproduced one failing regression, `.local/verify/20261020T225111-e4cc3c79/`; restored invalidation before subsequent passing runs.
- Final full web suite: **171 passed / 25 files**, exit 0, `.local/verify/20261020T225815-d63c5466/`. Eleven history tests cover loading/empty states, paging, refresh, cached-row removal on 403/503, retry, malformed/foreign/duplicate/over-cap responses and a late previous-tenant response. Integrated import coverage checks refreshed history after success.
- Final bounded browser command: `services/ai-worker/.venv/Scripts/python.exe scripts/verify_local.py web-ui --spec login.spec.ts --spec sales-import.spec.ts --spec dashboard-bundle.spec.ts --timeout 60 --build-timeout 45 --ready-timeout 15`. **9 presentation tests passed / 1 real CSV test skipped**, build and owned-process cleanup exit 0, `.local/verify/20261020T225741-d5ff159d/`. Import cases cover desktop/mobile UUID, desktop SKU and mobile barcode; intercepted saved history appears after submission and disappears on a subsequent 403. Mobile keyboard scrolling is asserted.
- Keyboard-region RED before the markup enhancement: `.local/verify/20261020T225620-c9da1d92/`; one mobile case timed out waiting for the missing region and the whole bounded run terminated before completing the other mobile case. This was not a passing suite.
- TypeScript `node ../../node_modules/typescript/bin/tsc -b --pretty false` and full ESLint `node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0` exited 0 from `apps/web` after the final source changes.
- Production graph regression: **3 passed**, `.local/verify/20261020T225155-dacec6b1/`, before the final keyboard-region-only markup change. The later production build succeeded; this is not a measured runtime-performance result.
- Independent bounded review found no blocking issue. Its suggested browser 403 integration coverage was added and passed; the reviewer did not independently execute the final suites.

## Remaining acceptance

Browser presentation uses explicitly intercepted API fixtures; it does not prove Cognito, Go authorization, PostgreSQL writes or persisted history. The prepared real CSV browser case now checks the saved job but was skipped. Fresh generated Go test binaries remain blocked by Windows Smart App Control; do not bypass it. Ubuntu CI/source transfer/container authorization and CI-secret provisioning are unconfirmed. No remote run, push, container, deployment, dependency installation or paid service occurred.

Native Excel, full import lifecycle, complete historical export and broader catalog/procurement/reporting scope remain open. No phase is newly marked complete.
