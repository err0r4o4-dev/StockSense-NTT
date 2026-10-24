# Application Import Acceptance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Safely reconcile uncertain CSV import submissions and record the remaining release acceptance gates without changing Session 1's staging work.

**Architecture:** Keep CSV parsing/review in the existing feature. A feature-owned memory-only recovery hook retains an immutable tenant/subject/body/idempotency-key attempt in the existing QueryClient. Go remains responsible for persistence, authorization and source-row deduplication.

**Tech Stack:** React 19, TypeScript, TanStack Query, Zod, Vitest/Testing Library; existing Go/PostgreSQL business endpoint unchanged.

**Spec:** `docs/workflows/sales-import.md`, `TODO.md`, and the user-approved parallel delivery flow in this conversation.

## Global Constraints

- Session 1 owns staging/AWS/deployment/artifacts/configuration. Do not edit its files or restart shared services.
- Preserve the existing working tree and concurrent TODO edits; no commits, branches, worktrees, dependency downloads or uploads.
- Keep source IDs, exact UUID rows, CSV limits, server authority and stock invariants unchanged.
- Never persist CSV contents, credentials or attempts in browser storage; recovery survives component remounts only while the QueryClient survives.
- Native Go executables remain restricted. Docker CLI is available but the Engine pipe is absent in this session; do not retry restricted Windows binaries or start shared services.
- Backend lifecycle/real-Cognito/browser acceptance remains open until an approved runtime and designated identities are available.

## Review Focus

- A timeout or malformed success response can follow a committed import: all retries must retain the original request body and key.
- A remounted component or two clicks must not send a second command while the first is in flight.
- Queued mutations and late completions must recheck current subject, role, branch and idle authoritative query state.
- A denied response cannot be cleared by rerendering, remounting or changing cached role data; fresh explicit permission recovery is required.
- A first definitive validation/conflict response permits correction; a later rejection cannot resolve an earlier uncertain outcome.

## Task 1: Immutable recovery and current authority

**Files:** Create `apps/web/src/features/imports/sales-import-recovery.ts`, `apps/web/src/features/imports/sales-import-recovery.test.tsx`; modify `apps/web/src/features/imports/sales-import.tsx`, `apps/web/src/features/imports/sales-import.test.tsx` and the existing English/Thai dictionaries as needed.

**Interfaces:** Consume `apiRequest('/sales/import', { body, organizationId, idempotencyKey })`, shared `['me']`/`['organizations']` snapshots and existing `SalesRow[]`. Produce `useSalesImportRecovery(organizationId, onConfirmed)` with submit/retry/refreshAccess, attempt/working/locked, allowed/checking/denied and validated result/error state.

- [x] Write integration regressions for uncertain same-key retry, remount/in-flight/late completion, exact result UUID/count validation, current role/branch/subject checks and sticky denial. Run focused Vitest and observe behavior failures before implementation.
- [x] Implement the feature-owned hook and integrate locked context/review controls plus explicit original-attempt retry/access recovery. Preserve existing exact CSV and reference-review tests; update test job IDs to the authoritative UUID contract.
- [x] Run focused import tests, then the full web suite, typecheck, lint, build, bundle tests and generated-contract drift checks.

## Task 2: Acceptance evidence and independent review

**Files:** Modify `docs/workflows/sales-import.md` and only this session's entries in `TODO.md`; create `docs/deployment/application-import-acceptance-2026-10-23.md`.

**Interfaces:** Consume Task 1 behavior/test output; record exact execution, skipped checks and external resume conditions.

- [x] Verify worker and synthetic tests using task-owned temporary directories; preserve the initial pytest temporary-directory failure in local evidence.
- [x] Obtain an independent read-only review of this session's diff. No Critical/Important findings; defer the invalid-JSON test coverage suggestion with its rationale in acceptance evidence.
- [x] Review final diff/status and record local delivery separately from missing real API/PostgreSQL/Cognito/browser acceptance. Six verified source hashes match; final `git diff --check` passes. Preserve concurrent staging changes and the pre-existing TODO; no phase is closed.

## Execution rulings

- The user authorized development after viewing the parallel flow; continue locally without another plan approval pause. The existing shared checkout is required for session collaboration; project instructions prohibit branches/commits.
- Backend archived-draft submission work cannot follow RED/GREEN until the approved Docker Engine is available. Continue independent application recovery work; archive transition acceptance remains pending.
