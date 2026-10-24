# Server import-job lifecycle — 2026-10-24

Status: **Synchronous lifecycle implemented with native PostgreSQL evidence; final full Go refresh encountered new Application Control denials. Real Cognito signed-session browser and race acceptance remain open.** Phase 5 and the broader import roadmap remain in progress.

Migration `000017_import_job_lifecycle` adds `status`, `submitted_count`, `duplicate_count` and `completed_at` to `import_jobs`. Existing `row_count` remains the inserted-row count. New imports insert a `processing` job and finalize it as `committed` inside the same transaction, with `submitted_count = row_count + duplicate_count` and database-clock completion time. The intermediate state is not a durable background queue. Legacy jobs remain committed but keep null submitted/duplicate counts and completion time; the original schema did not record those values, so the migration does not infer them.

Validation, authorization or reconciliation failures roll back the job, sales rows, audit, outbox and idempotency record together. Duplicate source IDs remain organization-scoped and retain the original observation/import ID. Import observations never mutate balances or movements. The response to `POST /sales/import` remains `{id, inserted, duplicates}`.

`GET /api/v1/imports` exposes the lifecycle fields without broadening organization or branch access. History remains capped at the latest 100 committed jobs, ordered by `created_at DESC, id DESC`. The web validates tenant ownership, count sums, committed status and completion chronology; legacy unknowns render as “Not recorded”. The down migration takes a table lock and refuses to discard new lifecycle evidence, while permitting an empty schema or untouched legacy jobs.

Verification uses task-owned fresh loopback PostgreSQL 16 clusters, separate random migration-owner/restricted runtime credentials and no shared `.env` files or services. The first focused runs exposed invalid initial processing constraints; a later regression exposed invented legacy totals. Both failures were reproduced before correction.

The focused sales-import fixture uses the migration-owner pool with injected test subjects; it checks real handlers and persistence but does not establish the full import matrix under a restricted database login or real JWT/BFF authentication. Separate restricted-runtime tests in the earlier full suite exercise database-role controls. Those boundaries remain distinct from designated Cognito acceptance.

Earlier focused and full native PostgreSQL evidence:

- `go test ./internal/application -run TestSalesImport -count=1 -v`: both top-level tests and 25 subtests passed, including reconciliation, rollback, deduplication, current authority, tenant isolation, replay, history and stock invariance.
- `go test ./internal/platform/database -run 'Test(ImportLifecycle|MigrationsDownUp)' -count=1 -v`: three top-level tests passed, covering legacy upgrade, guarded downgrade and migration round-trip.
- `go test ./... -count=1`, `go vet ./...`, `go build ./...`: passed against the owned database. Focused evidence: `.local/verify/native-sql-46de23b00ac547838679c992d94912cd/`; full evidence: `.local/verify/native-sql-9ea9f2ca47184918a502eded700af6c5/`. Both clusters stopped gracefully and closed their owned processes.
- Import-history tests: 19/19 passed, including nullable legacy history and malformed count/time rejection.
- `sqlc generate -f .local/verify/import-job-sqlc/sqlc.yaml`: passed into a task-owned output directory. `db.go`, `models.go` and `queries.sql.go` match the repository byte for byte. Regeneration also restores existing product/supplier archive fields omitted from the earlier generated models; no query source changed. A direct write attempt previously returned “Access is denied”; no execution-policy cause was established.

The earlier unavailable database on port 55433 and native startup failure are superseded by these fresh disposable runs. Shared clusters and data were left untouched.

Final refresh after generated-model reconciliation:

- `npm run test --workspace @stocksense/web -- --reporter=dot`: **1266/1266 passed in 71 files** against the tested working-tree snapshot at 15:30, including the login changes present then. Later concurrent login/index/public-asset edits were preserved and were not re-tested by this import check. Existing duplicate-key, undefined-query-data and React act warnings remain outside this change.
- `npm run typecheck`, `npm run lint`, `npm run build`: **passed**; build retains the existing entry-chunk warning above 500 kB.
- `node scripts/generate-contracts.mjs --check`: **passed**. `node --test scripts/test_web_bundle.mjs`: **3/3 passed**. sqlc generated files match byte for byte.
- `git diff --check`: **passed**; unrelated concurrent login changes were preserved.
- `services/ai-worker/.venv/Scripts/python.exe -m unittest discover -s scripts -p 'test_*.py'`: **61/61 passed**, including three RED-to-GREEN port-selection regressions. Focused verification-runner suite: **38/38 passed**.
- `services/ai-worker/.venv/Scripts/python.exe scripts/verify_local.py web-ui --spec sales-import.spec.ts --port 49175`: **6 intercepted presentation cases passed; 1 real-session case skipped**. The default port 4175 was occupied, so the runner now accepts an explicitly validated loopback port; occupied ports are still refused and only the owned Vite process is closed. No existing service was stopped or reused. Evidence: `.local/verify/20261024T153323-02dda73a/`.
- `go test ./... -count=1`: **not a full pass**. Application Control blocked `application.test.exe`, `server.test.exe` and `e2e.test.exe`. Database and other executed package tests passed; `go vet ./...` and `go build ./...` passed. The disposable cluster stopped gracefully with its process closed. Evidence: `.local/verify/native-sql-abf50deb723f4927a02e61bb6ac46509/` (its inherited `sql_only_owned_native_database` label is narrower than the actual command logs). No blocked executable was retried.

Independent read-only review found no Critical/Important defect in the migration, API, history, contracts or tests; documentation contradictions were corrected. A subsequent local diff review covers the small verification-port change. No commit, deployment or push was performed by this agent; concurrent repository updates were preserved.

Remaining gates: race execution requires an approved C compiler/toolchain (the earlier attempt reported missing `gcc`); no blocked executable was retried or substitute compiler installed. Real Cognito administrator and branch-restricted identities are unavailable, so the signed-session browser test remains unrun. Intercepted presentation tests exercise rendering/recovery only. Background scheduling, durable failed-job history, job cancellation/detail/export and POS/outbox consumer delivery are outside this synchronous change and remain open roadmap scope.
