# Server import-job lifecycle — 2026-10-24

Status: **COMPLETED_LOCAL for the synchronous API lifecycle and saved-history contract; real signed-session/PostgreSQL acceptance remains open.**

Migration `000017_import_job_lifecycle` adds `status`, `submitted_count`, `duplicate_count` and `completed_at` to `import_jobs`. Existing `row_count` remains the inserted-row count for compatibility. A successful new synchronous import commits the job and sales records atomically, with `submitted_count = row_count + duplicate_count`; legacy rows migrated from the old schema retain zeroed reconciliation counts because the original schema did not store them. Validation, authorization or reconciliation failures roll back the job, sales rows, audit event, outbox event and idempotency record together. Duplicate source IDs remain organization-scoped and keep the original sales record and import ID.

`GET /api/v1/imports` now exposes the lifecycle fields. The web history validates tenant ownership, counts, committed status and completion timestamps, and renders submitted, inserted and duplicate counts. The migration down path refuses to remove non-default reconciliation evidence.

Checks run:

- Focused import-history UI tests — **15 passed**.
- `gofmt` on changed Go sources — **passed**.
- `sqlc generate` — **blocked by host Application Control** while writing generated `queries.sql.go`; the generated `ImportJob` model was updated consistently by hand and no query source changed.
- Go/PostgreSQL lifecycle regressions — **blocked by the unavailable disposable test database at `127.0.0.1:55433`**; no shared service was started or changed.

Remaining acceptance: run the full Go sales-import suite, migration rollback guard, race checks and signed-session browser flow against an approved isolated PostgreSQL runtime. Intercepted/browser presentation results do not prove persistence, tenant isolation or exactly-once delivery.
