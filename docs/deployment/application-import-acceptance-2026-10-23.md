# Application import recovery acceptance — 2026-10-23

**LOCAL SLICE VERIFIED; project, Phase 5 and real-provider/backend acceptance remain open.** Session 1 retains staging/AWS/deployment/artifact/configuration ownership. This session changed only the sales-import feature, its translation/test fixtures, its plan/workflow evidence and its own TODO entries. No deployment, shared-service restart, database mutation, dependency installation, branch or commit was performed.

## Delivered behavior

- Each reviewed import freezes source, exact UUID rows, actor subject and one idempotency key. Retry reuses the original body/key after uncertainty instead of submitting a new command.
- Context/file/mapping edits lock until reconciliation; current QueryClient mutation state and a synchronous guard prevent double-click and remount duplication.
- Send, queued HTTP and success confirmation check idle successful identity/organization snapshots, validated unique memberships, same subject/matching stock role and all branches.
- 401/403 denial survives remount and cache restoration. Explicit fresh identity plus organization permission reads are required to clear it.
- Successful responses require a saved UUID and exact safe integer reconciliation totals. Lost/invalid responses, late success after unmount/permission change and rejection after uncertainty retain the original attempt.
- A first definitive API conflict/validation rejection permits correction. The existing backend/API contract and stock semantics are unchanged.
- Recovery controls and diagnostics have Thai translations. Exact CSV bytes/IDs, review/reference resolution, paging and existing history behavior remain covered.

## Executed checks

Commands below ran from repository root except the explicitly stated Python working directories. Full local logs are in ignored `.local/verify/application-closeout-20261023/`; browser evidence is `.local/verify/20261023T175605-4f23cff7/`.

| Command | Actual outcome |
| --- | --- |
| `npm test` before changes | 1,234 passed / 69 files |
| `npm test --workspace @stocksense/web -- src/features/imports/sales-import-recovery.test.tsx` against old implementation | RED: 15 failed / 2 passed; missing original-attempt recovery, stale authority sent HTTP and double clicks sent twice. Initial fixture-option timing error was corrected before this behavior baseline. |
| `npm test --workspace @stocksense/web -- src/features/imports/sales-import-recovery.test.tsx -t 'permission changed before a late success'` before final result guard | RED: a retained late result was displayed after authority returned without reconciliation. |
| `npm test --workspace @stocksense/web -- src/features/imports` | GREEN: 89 passed / 5 files, including 18 new recovery regressions |
| `npm test` after changes | 1,252 passed / 70 files |
| `npm run typecheck` | Passed |
| `npm run lint` | Passed |
| `services/ai-worker/.venv/Scripts/python.exe scripts/verify_local.py web-ui --spec sales-import.spec.ts --timeout 90 --build-timeout 120 --ready-timeout 20` | Exit 0: web build passed; Chromium 6 passed / 1 opt-in real test skipped. Runner closed its owned Vite/process job; evidence has no cleanup error. No Go/worker/database fixture started. |
| `node scripts/generate-contracts.mjs --check` | Generated artifacts current |
| `node --test scripts/test_web_bundle.mjs` | 3 passed |
| Under `services/ai-worker`: `.venv/Scripts/python.exe -m pytest -q --basetemp ../../.local/verify/application-closeout-20261023/worker-tmp` | 56 passed; one pytest cache-directory permission warning |
| Under `data/synthetic`: `../../services/ai-worker/.venv/Scripts/python.exe -m pytest -q --basetemp ../../.local/verify/application-closeout-20261023/synthetic-tmp -o cache_dir=../../.local/verify/application-closeout-20261023/synthetic-cache` | 8 passed |
| `git diff --check` | Passed |

The first worker baseline without `--basetemp` produced **38 passed / 18 setup errors**: pytest could not access the existing global temporary directory (`WinError 5`). A task-owned temporary directory resolved all setup errors without changing application/tests or bypassing executable policy. Its initial log is preserved. The remaining default pytest cache warning does not fail tests. Web build retains the existing >500 kB chunk warning; entry/route/chart bundle regressions pass. Intermediate TypeScript missing-translation errors were fixed by adding the actual Thai dictionary entries; final typecheck/build passed.

The source SHA-256 manifest for this session's six application/test/translation files is in `.local/verify/application-closeout-20261023/source-manifest.json`. Final comparison matched all six verified files; the owned diff and working-tree status were reviewed, and `git diff --check` passed. Concurrent staging edits were preserved. New local web output is not a staging release; Session 1 must select/build any later deployment artifact explicitly.

## Independent review

A separate read-only `code-reviewer` on `cx/gpt-6-luna` inspected this session's working-tree changes, the recovery plan, HTTP helper and server idempotency behavior. It made no edits and ran no tests. **No Critical/Important defect found.** Parent-owned checks above supply test evidence.

Minor deferred: add a syntactically invalid JSON success-response case. Transport failures, malformed structured responses and inconsistent totals already have regressions; invalid JSON rejects through the same retention path, and no implementation defect was identified. This coverage improvement remains visible rather than being reported as fixed.

## Execution rulings and limits

- Continue implementation under the user-approved parallel flow in the existing shared checkout, preserving Session 1 edits. No extra plan-selection pause, branch, commit or staging change. Cost if wrong: ownership/artifact coordination must be rechecked before integration.
- Memory-only recovery is intentional and follows existing application recovery patterns. Cost: full reload/logout/QueryClient teardown cannot replay the lost original key; inspect saved history before resubmitting an unknown outcome. Durable server import-job delivery remains separate pending work.
- Real API/PostgreSQL/Cognito acceptance stays open. The approved Docker CLI was reached, but `desktop-linux` returned a missing `dockerDesktopLinuxEngine` pipe; Windows Go binaries were not retried and shared services were not started. Cost: these frontend checks cannot establish actual atomic commit/replay, authorization, RLS or stock invariance.
- SKU/barcode resolution remains the documented client snapshot; the API revalidates UUID ownership rather than catalog-version equality. Cost: a catalog mapping changed after review requires refreshing references and reviewing the displayed UUIDs.

## Resume conditions

1. Provide an approved isolated Go/PostgreSQL execution environment or coordinate Docker Engine availability. Reproduce archived-reference submission eligibility with failing integration tests before backend implementation; preserve existing submitted commitments, receipts and reservation release.
2. Reaccept this new import recovery against real BFF/API/PostgreSQL, including committed-but-lost response, same-key replay with one import/audit/outbox transaction, source-row conflict/deduplication, revoked roles/branches and unchanged stock/ledger. The current six browser passes explicitly intercept API responses.
3. Designate actual Cognito test identities/manual login for fresh provider/browser session lifecycle and restricted-role/branch acceptance. Do not borrow existing user sessions or invent accounts.
4. Session 1 owns the separate staging handoff and any later artifact deployment. Its current status remains authoritative in its own TODO section/documents.

Native Excel, full server import-job lifecycle, remaining procurement/operations/AI/reporting/integrations and final release gates remain in `TODO.md`. This local milestone does not mark those delivered or close P0/any phase.
