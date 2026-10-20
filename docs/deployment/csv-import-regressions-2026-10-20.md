# CSV backend regression preparation — October 20, 2026

Status: **IMPLEMENTED; GO/POSTGRESQL/RACE EXECUTION PENDING**. This is a source-reviewed, statically checked implementation checkpoint, not successful runtime verification. Windows Smart App Control remains unchanged. No Windows Go test execution, PostgreSQL startup/mutation, runner/container/WSL launch, push, CI dispatch or deployment occurred for this task.

## Scope and source-derived defect

The existing `/api/v1/sales/import` endpoint accepts reviewed JSON sales rows, not a raw CSV upload. The frontend CSV mapping/parser draft remains outside active source and is not implemented by this backend change. The existing `SalesRow` OpenAPI contract already requires a non-null integer `quantity_milli` bounded from zero through 1,000,000,000,000; `source_id` is 1–200 characters. No contract or migration change is needed.

Source inspection found that decoding `quantity_milli` into an `int64` treated omitted/null values as zero, even though zero must be an explicit sales observation. `inventory.go` now uses `*int64`, rejects nil before dereferencing, and preserves integer/range checks, deduplication comparisons and stored values. Explicit zero remains accepted. Tenant-scoped queries/composite foreign keys, branch authorization, route transaction/idempotency/audit/outbox infrastructure and stock behavior are reused unchanged.

The two original backend drafts are preserved byte-for-byte in `.local/verify/20261020T194440-2ab4b2f7/pending/`. Their expanded implementation is `services/api/internal/application/sales_import_test.go`, in package `application`, using the existing real-PostgreSQL operational fixture. The draft's absolute expectation of zero inventory movements was incorrect because fixture setup records an opening adjustment; the integrated tests compare full before/after inventory snapshots instead of ignoring that ledger entry.

## Business cases implemented

`TestSalesImportRequiresExplicitExactQuantity` covers:

- Missing/null quantity; strings, decimal/fraction/exponent tokens, boolean, array/object, negative, maximum-plus-one and int64 overflow rejection.
- Mixed valid/invalid rows reject without retaining sales, import jobs, balances/reservations/movements, audit, outbox or idempotency changes.
- Empty and oversized source identifiers, including Unicode character boundaries.
- Explicit zero, one thousandth and maximum supported quantity; exact persistence, leading-zero source identity, 200-character Unicode identifier and no stock/ledger mutation.

`TestSalesImportBatchReconciliationIsAtomic` covers:

- Initial import, exact idempotent replay with no additional effects, changed request/key conflict, duplicate reconciliation and per-job inserted counts.
- Matching counts for committed import jobs, audit, outbox and idempotency effects; original row branch/product/date/quantity preservation.
- Changed quantity/branch/product/date conflicts; foreign tenant product/branch, invalid UUID/date and future-date rejection after an earlier valid row, with full rollback in both tenants.
- Conflicting versus identical repeated source IDs within one batch.
- Independent source ID and idempotency-key reuse in another tenant without cross-tenant mutation or stock changes.
- Viewer/purchasing-manager denial, inventory-operator/branch-manager branch restriction, authorized scoped operator success and missing tenant-membership denial.

These are real database/application regressions, not mock database results. Application-level subject injection follows the existing test-fixture convention only; no production authentication bypass was added. Existing forced-RLS/restricted-runtime-role and signed-session/browser tests remain separate required security coverage, not implied passes from these fixtures.

## Static checks actually performed

- `gofmt -d services/api/internal/application/inventory.go services/api/internal/application/sales_import_test.go`: no differences; both Go files parse. This is not type checking or compilation.
- From `services/api`, offline `go list -mod=readonly -e -json ./internal/application`, with process-local `GOTOOLCHAIN=local`, `GOPROXY=off` and project-local `GOCACHE`: package metadata loads without reported package/dependency errors and discovers `sales_import_test.go` among 23 test files. No test binary was built or executed.
- `node --test scripts/test_generate_contracts.mjs`: five existing contract regressions pass. Additional read-only JSON assertions confirm the source/generated `SalesRow` schema, required quantity, bounds and identifier length remain aligned.
- Installed `js-yaml` 4.3.2 parses the prepared workflow. Static assertions check manual-only trigger, read-only permissions, PostgreSQL 16 isolated service, secret reference, deadlines, migrations/race commands and presence of all 26 required test names. The application package now contains 79 top-level source tests; neither CSV name is missing.
- Original backend/frontend draft SHA-256 hashes remain unchanged; source migrations, historical evidence and the absent root `readme.md` remain preserved. `git diff --check` is required in final review.

Evidence: `.local/verify/20261020-csv-import-static/evidence.json` and `go-package.json`. No prior evidence file is replaced. No new Go test has been observed failing before the fix or passing afterward: the required red/green and regression execution are deferred explicitly because the host blocks generated binaries. Static checks cannot substitute for these gates.

## Approved CI execution still required

`.github/workflows/ubuntu-race-postgres.yml` already executes `go test -race ./...` from `services/api`, then requires both CSV tests to emit passing results from `stocksense/services/api/internal/application`. They are now active source, so the previous missing-test prerequisite is resolved **statically only**. No workflow assertions were removed, skips added or requirements weakened. It still needs its first successful approved runtime execution.

The prepared job uses Ubuntu 24.04 x64, Go 1.27.2, native Linux GCC with `CGO_ENABLED=1`/`CC=gcc`, Python 3.12 and a disposable PostgreSQL 16 service. It migrates the fresh job-only database through the highest source migration (currently 14), requires a clean migration state, and supplies `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `STOCKSENSE_TEST_DATABASE_URL` and `MIGRATIONS_PATH` locally to the job. The existing Windows development databases and data are never targets.

An administrator must provision the dedicated random test-only `STOCKSENSE_CI_POSTGRES_PASSWORD` Actions secret. The owner must separately authorize source transfer/push, execution of the chosen revision on GitHub-hosted runners, service containers and any applicable Actions costs. This task grants none of those permissions. Review existing automatic workflow triggers before a future push; the new manual-only workflow does not disable older automatic jobs. Existing automatic CI's historical literal fixture credentials also require separate review before execution.

After approval and disposable database migration/configuration only, a focused command is:

```bash
timeout --kill-after=15s 180s go test -race ./internal/application -run '^TestSalesImport(RequiresExplicitExactQuantity|BatchReconciliationIsAtomic)$' -count=1 -timeout=150s -json
```

The prepared workflow's full regression command remains:

```bash
timeout --kill-after=15s 600s go test -race ./... -count=1 -timeout=240s -json
```

See `ubuntu-race-postgres.md` for full migration/toolchain commands, masking, summary-only artifacts, concurrency repetition and intentional worker/browser opt-ins. Go compilation/vet/build, both CSV tests, complete PostgreSQL/race/security/concurrency regressions, GitHub/Bash runtime behavior and frontend CSV/browser acceptance remain unverified for this change. Phases 3/5/15 remain `IN_PROGRESS`; phase 10's historical `COMPLETED_LOCAL` status is unchanged. Stop at this implementation checkpoint until execution is approved.
