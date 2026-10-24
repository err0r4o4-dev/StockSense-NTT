# StockSense Project Closeout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move StockSense from broad local implementation to verified project closeout by closing low-risk local gaps, then completing isolated PostgreSQL, signed Cognito, browser, and deployment acceptance gates.

**Architecture:** Preserve the existing React/Vite frontend, Go/Chi API with PostgreSQL ownership, and stateless Python worker. The browser never becomes authoritative for stock or authorization. Runtime acceptance uses an isolated database and designated identities; staging/AWS remains a separate approval-gated track.

**Tech Stack:** React 19, TypeScript, Vite, Vitest, Playwright, Go 1.24+, Chi, pgx, PostgreSQL 16, Python 3.12+/uv, AWS CDK.

**Spec:** `AGENTS.md`, `docs/architecture/system.md`, `docs/workflows/catalog-archive-readiness.md`, `docs/workflows/sales-import.md`, and `TODO.md`.

## Global Constraints

- Cognito alone issues tokens; verify signature, issuer, expiry, `token_use`, `client_id`, and scopes.
- Scope every query and foreign-key relationship by organization; authorize branches server-side and fail closed.
- Quantities use integer thousandths; money uses integer minor units.
- Stock, movements, audit, and outbox commit together; lock balances and enforce idempotency.
- In-transit stock is not sellable; receipts cannot exceed remaining quantities; simulations never change stock.
- Do not bypass host execution controls, invent identity-provider success, expose secrets, push changes, deploy, or invoke paid services without approval.
- Preserve the existing `TODO.md` evidence and user-owned configuration; do not create commits or branches.

## Review Focus

- A syntactically invalid success JSON response after a committed import must remain recoverable with the original body and idempotency key.
- Existing purchase/transfer drafts must have an explicit archive transition policy without silently repricing, cancelling, or changing reservations.
- Every replay and mutation must recheck current subject, role, organization, branch, and idempotency state.
- Receipt and transfer workflows must keep ledger, audit, outbox, stock, reservation, and rollback effects atomic.
- Browser acceptance must use real Cognito signed sessions; intercepted fixtures and test identity providers remain separate evidence.

### Task 1: Close the immediate local frontend coverage gap

**Files:**
- Modify: `apps/web/src/features/imports/sales-import-recovery.test.tsx`
- Modify only if the new regression exposes a defect: `apps/web/src/features/imports/sales-import.tsx` and its recovery helper files

**Interfaces:** Consume the existing import recovery contract and `success()` response shape. Produce a regression proving malformed successful responses stay unconfirmed and retryable.

- [x] Add a test case where the first response is HTTP 2xx with invalid JSON or an invalid result shape, then assert no confirmed success is shown, the original retry remains available, and the retry uses the same request body and `Idempotency-Key`.
- [x] Run the focused test; it passed immediately because the existing recovery path already retains malformed successful responses.
- [x] Confirm no production correction is required; preserve the existing response validation and retry behavior.
- [x] Run the focused test, full web tests, typecheck, lint, build, contract generation/drift checks, and web bundle checks.

### Task 2: Settle archive behavior for existing purchase and transfer drafts

**Files:**
- Read/modify: `services/api/internal/application/purchasing.go`, `services/api/internal/application/approvals.go`, `services/api/internal/application/transfers.go`
- Test: `services/api/internal/application/approvals_test.go`, `services/api/internal/application/receiving_test.go`, and a focused lifecycle test beside them if needed
- Update: `docs/workflows/catalog-archive-readiness.md`, `docs/workflows/catalog-lifecycle.md`, and the matching `TODO.md` item

**Interfaces:** Use the current lifecycle fields (`archived_at`, `lifecycle_version`), purchase/transfer state machines, policy snapshots, reservation rules, and idempotency wrapper.

- [x] Write regressions for submit/approve/release/dispatch/receive after a referenced product or supplier is archived, covering preserved snapshots and existing state-machine behavior.
- [x] Decide and document that archive gates new references/revisions while preserving existing commitments and their reservations/receiving paths.
- [x] Confirm no business-logic change is required; the existing guards and state handling already implement the decision.
- [x] Run focused Go tests and PostgreSQL-backed tests; disposable native PostgreSQL 16.15 execution passes the six archive cases, restricted-runtime workflow variants, migration rollback checks and the full Go retry. Current shell variables remain unset by design; no shared runtime was used.

### Task 3: Prepare an isolated acceptance runtime

**Files:**
- Use existing procedures: `docs/deployment/environment.md`, `docs/deployment/dual-track-real-ai-2026-10-23.md`, `.github/workflows/ubuntu-race-postgres.yml`, `infra/local/compose.test.yml`
- Evidence: create a dated `docs/deployment/session-*-closeout.md` only after execution is authorized and actually run

- [?] Obtain an approved execution path that can run Go tests/race and the repository Python/browser supervisors without bypassing host policy. Native non-race Go/API and worker execution are available; race remains blocked because `gcc` is absent and real browser acceptance needs Cognito identities.
- [x] Create a Session-owned disposable PostgreSQL 16 database with separate migration-owner and restricted runtime credentials.
- [x] Confirm worker access and isolated loopback ports without loading or modifying shared runtime state; the native verifier owns its database URLs and credentials for each run.
- [?] Obtain designated Cognito identities for at least an organization administrator and a branch-restricted user. Resume when the identities and approved browser session are available.
- [x] Stop and report the blocker if any prerequisite is missing; do not substitute SQL-only or intercepted browser evidence.

### Task 4: Run backend and database acceptance

**Files:** Existing Go tests under `services/api/internal/application`, `services/api/internal/platform`, `services/api/tests/e2e`; no source changes unless a failing regression identifies a defect.

- [x] Run migrations and restricted-role startup checks on the disposable database; native owner/restricted runs passed with graceful cleanup.
- [?] Finish final full Go/race acceptance: earlier focused/full non-race runs passed, but the final refresh after sqlc model reconciliation received new Application Control denials on application/server/E2E test executables. Vet/build and database tests passed; resume executable checks only after administrator review. Race also requires an approved C toolchain.
- [x] Run existing PostgreSQL/RLS/RBAC suites for tenant/branch isolation, idempotency, concurrency, ledger, audit, outbox, receiving, rollback, archive lifecycle and exact integer inputs; earlier full native non-race run passed. This does not close race or real Cognito browser gates.
- [x] Run backend CSV import reconciliation and persisted-history checks through real Go handlers/disposable PostgreSQL, including lifecycle counts, duplicate-only/mixed batches, rollback and unchanged stock. Tests supply fixture identities; real Cognito remains Task 5.
- [x] Record exact passes, skips and failures in `docs/deployment/server-import-job-lifecycle-2026-10-24.md`; no source-only completion claim.

### Task 5: Run signed-session browser acceptance

**Files:** Existing Playwright flows under `apps/web/e2e`, browser configuration, and workflow-specific evidence docs.

- [ ] Run fresh Cognito login, callback, HttpOnly session persistence, refresh/expiry, logout, and post-logout denial.
- [ ] Verify administrator and branch-restricted flows for catalog, inventory, imports, forecasts, purchasing, transfers, receipts, audit, and tenant switching.
- [ ] Verify same-key replay after lost/late responses, changed authority, remount, archive transitions, and unchanged stock where required.
- [ ] Keep test-provider/intercepted browser evidence labeled separately from real-provider acceptance.

### Task 6: Resolve staging and worker release gates

**Files:** `infra/aws`, `docs/deployment/staging-application-2026-10-23.md`, worker image/dependency manifests, and a new dated evidence document.

- [ ] Recheck the AWS Lambda regional quota and retained failed Application resources before any redeployment.
- [ ] Remediate `CVE-2026-19499`, `CVE-2026-5435`, and `CVE-2026-85091` when patched dependency versions are available; rebuild and rescan the worker image.
- [ ] Confirm the Bedrock destination-region policy before any additional live request; keep inference disabled by default.
- [ ] Deploy Application only after quota and artifact review gates pass, then run public health and anonymous-auth-denial smoke tests.

### Task 7: Final readiness and remaining product scope

**Files:** `TODO.md`, `docs/deployment/*`, `docs/workflows/*`, and generated contracts only when source contracts change.

- [ ] Reconcile screen, contract, and phase statuses against dated evidence.
- [ ] Run final web, worker, Go, PostgreSQL, browser, CDK, contract-drift, and security checks in the approved environment.
- [ ] Prioritize remaining implementation after acceptance: purchasing/supplier confirmation, settings, simulations, risk alerts, reporting and signed POS/outbox consumers. Native Excel parsing and synchronous import lifecycle/history are implemented with bounded local evidence; final full Go/race, real Cognito and broader background import scope remain open.
- [ ] Perform recovery/load/release review only after all external gates pass; preserve every unresolved limitation in the roadmap.
