# Prepared Ubuntu race/PostgreSQL gate

Status on October 20, 2026: **PREPARED, NOT EXECUTED**. No runner, service container, WSL distribution or generated Go executable was launched for this preparation. No push, dispatch, deployment or production access is authorized by this document. Windows Smart App Control remains unchanged; see `windows-application-control-review-2026-10-20.md`.

## Scope and approvals

`.github/workflows/ubuntu-race-postgres.yml` is manual-dispatch-only. It reuses CI's checkout/setup actions, PostgreSQL 16 service, migration executable and Go commands without changing the existing automatic jobs. It deliberately has no push, pull-request, schedule or workflow-call trigger. Adding it to the server and dispatching it require separate owner approval for source transfer, Git changes, GitHub-hosted execution, service-container use and any applicable Actions costs. Do not push or dispatch during preparation. Review the exact source revision before execution: remote CI cannot verify uncommitted local changes or ignored CSV drafts.

An authorized repository administrator must provision `STOCKSENSE_CI_POSTGRES_PASSWORD` as a repository Actions secret: a fresh random, test-only password, never a development or production credential. No secret was created here. The service cannot initialize without it; there is no trust-authentication or literal-password fallback. Existing `ci.yml` still has historical literal fixture credentials; this separate workflow does not copy them or authorize running those jobs. Review their credential configuration separately before approving those jobs.

## Toolchain and database

- Runner: `ubuntu-24.04`, native x86-64. Go **1.27.2** matches the recorded local checkpoint; `go.mod` declares the minimum **1.24.0**. This intentionally pins checkpoint parity rather than assuming the module minimum is the locally verified version. Availability through setup-go and dependency/toolchain compatibility remain unverified until an approved run.
- Set `CGO_ENABLED=1`, `CC=gcc`; verify native `linux/amd64`, GCC target `x86_64-linux-gnu`, Go/GCC versions and PostgreSQL client availability. Use the runner's native Linux GCC, **not** Windows WinLibs. No compiler installation is added; missing tools fail closed. Actual compiler compatibility is proved only by executing the race suite.
- Python 3.12 supports URL encoding and evidence validation using only its standard library. GNU `timeout`, Bash, `find`, `sort`, `tail`, `cut`, `tr` and the PostgreSQL client are required. No dependency installer or new project package is introduced.
- PostgreSQL `16-alpine` is a disposable Actions service container, not an AWS resource. It starts with its own empty `stocksense_race` database, no host data mount, and a dynamically assigned runner port. Each job owns its service/data lifecycle. Never substitute the preserved Windows databases or a shared/production endpoint. The Actions service handles cleanup when the job ends.
- The fixture connection is privileged because existing migration and security tests create roles and exercise schema/rollback guards. `TestRuntimeRoleCompletesOperationalWorkflow` creates a separate `NOSUPERUSER NOBYPASSRLS NOINHERIT` role. Privileged fixture setup is not a production runtime-role recommendation and does not replace restricted-role/forced-RLS tests.
- All database URL variables point to that same disposable database: `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `STOCKSENSE_TEST_DATABASE_URL`. `MIGRATIONS_PATH=file://migrations`; commands run from `services/api`. URL-encode the secret, mask the derived URL, use connection timeouts, and keep PostgreSQL command credentials in process environment. `PGOPTIONS` bounds psql statements/locks; it is not a claim that all pgx connections inherit those settings. The suite's Go/outer deadlines bound pgx-based tests.
- Apply all source migrations (currently 1–14) and verify `schema_migrations` equals the highest source version with `dirty=false`. Existing migration/rollback tests still run. Do not force a migration version or downgrade persistent local data. Go build cache is runner-local, with setup-go cache disabled.

## Exact execution contract — after approval only

The workflow is the executable source of truth. Its environment setup derives the masked connection URL from the secret, service port and fixed disposable database; never paste a credential-bearing URL into commands or documentation. With those job-local variables already set, the finite verification commands are:

```bash
# Working directory: services/api; CGO_ENABLED=1; CC=gcc
timeout 10s go version
timeout 10s gcc --version
timeout 10s go env GOOS GOARCH CGO_ENABLED CC
timeout 10s gcc -dumpmachine
timeout 10s psql --version
timeout 15s psql -X -v ON_ERROR_STOP=1 -c 'SELECT current_database(), current_user, version()'
formatting=$(timeout 30s gofmt -l .)
test -z "$formatting"
timeout --kill-after=15s 240s go vet ./...
timeout --kill-after=15s 90s go build ./...
timeout --kill-after=15s 180s go run ./cmd/migrate
timeout 15s psql -X -At -v ON_ERROR_STOP=1 -c 'SELECT version, dirty FROM schema_migrations'
timeout --kill-after=15s 600s go test -race ./... -count=1 -timeout=240s -json >"$RUNNER_TEMP/stocksense-race.jsonl" 2>"$RUNNER_TEMP/stocksense-race.stderr.log"
timeout --kill-after=15s 180s go test -race ./internal/application -run '^TestConcurrentFinalTransferApprovalRecordsOneDecisionAndReservation$' -count=12 -timeout=150s -json >"$RUNNER_TEMP/stocksense-concurrency.jsonl" 2>"$RUNNER_TEMP/stocksense-concurrency.stderr.log"
```

The workflow also runs bounded standard-library Python blocks for environment setup (10 seconds) and JSON acceptance validation (30 seconds). Every step and the job have explicit deadlines. It rejects missing/nonpassing required tests, unexpected skipped tests, failures and anything other than twelve passing concurrency repetitions. The full suite covers existing application tests and pins critical inventory, approval, transfer, tenant/RLS/runtime-role regressions by name. The only permitted skips are `TestLiveWorkerForecastRiskAndSimulation` and `TestBrowserFixture`, qualified by package: these require separate opt-in worker/browser execution in the existing integration job. They are not marked passed. No HTTP authentication bypass or production session/provider settings are introduced.

Only the credential-free JSON acceptance summary is uploaded (seven-day retention). Raw test stdout/stderr remain runner-temporary because failures may contain database URLs, fixture data or tokens; no `.local`, `.env`, database dump or historical verification evidence is uploaded. If diagnostics are needed, obtain approval for a redacted diagnostic collection change; do not indiscriminately publish raw logs. The summary contains failed/missing test names and repetition counts, not race stack traces. Read-only token permissions and checkout without persisted credentials limit write access; existing action major-version conventions are reused, not a claim of immutable supply-chain pinning.

## CSV acceptance stays pending

The two backend regressions `TestSalesImportRequiresExplicitExactQuantity` and `TestSalesImportBatchReconciliationIsAtomic` are now integrated in `services/api/internal/application/sales_import_test.go`, with explicit quantity-presence handling in the existing import route. Original drafts under `.local/verify/20261020T194440-2ab4b2f7/pending/` remain unchanged. All 26 workflow-required names now exist in active source, but the tests have **not** been executed or counted as passing. The workflow still requires actual passing JSON results; no acceptance requirement was removed. See `csv-import-regressions-2026-10-20.md` for expanded cases, static evidence and pending runtime gates. Existing `TestPostgresOperationalWorkflow` coverage alone does not establish these new CSV criteria.

Frontend CSV mapping/quality/parser drafts, Excel import, full CSV browser acceptance, live forecasting, live Cognito, production recovery/load and all external gates remain outside this focused job and unverified. Existing frontend/browser/worker jobs and historical local results remain intact; this workflow does not replace their acceptance criteria. A future successful focused run alone cannot complete phase 5, 15 or release readiness.

## Checkpoint and static review

Transfer approval integration is historically locally verified through migration 14; do not restart it. Phases 3 and 5 remain `IN_PROGRESS`; phase 10 remains `COMPLETED_LOCAL`. The latest product-maintenance local race evidence is `.local/verify/20261020T193521-af8e9721/`; it is historical, not evidence for Ubuntu or pending CSV behavior. Preserve local data, prior evidence, pending drafts and the user-deleted root `readme.md`.

Local static review can parse YAML, inspect triggers/secret references/deadlines, compile embedded Python without executing it, reconcile pinned tests with source, and check diffs. It cannot establish GitHub expression/service semantics, Bash/runtime behavior, image/tool availability, CGO compatibility, migration success, concurrency correctness or test results. No Actions run URL or successful remote result exists for this prepared gate. Stop here until the owner authorizes the environment and execution.

Preparation checks on October 20, 2026: the installed `js-yaml` 4.3.2 parsed the workflow; static assertions checked manual-only triggering, read-only permissions, secret references, explicit step/job deadlines, race commands, migration version checks and restricted artifact selection. Both embedded Python blocks parsed/compiled without execution. Of 26 pinned acceptance names, only the two documented CSV drafts are absent from active source; 77 application source tests were discovered and migration pairs 1–14 reconciled. These are configuration checks, not test passes. Local preparation evidence is `.local/verify/20261020-ubuntu-ci-static/static-review.json`; it is not uploaded by the workflow. Bash syntax and GitHub-specific runtime validation remain pending.

Subsequent CSV integration static review: both CSV tests now exist in active source; all 26 pinned names are present and 79 application source tests are discovered. Evidence is `.local/verify/20261020-csv-import-static/evidence.json`; the earlier preparation report remains unchanged as historical evidence. Workflow, PostgreSQL and Go race execution are still pending.
