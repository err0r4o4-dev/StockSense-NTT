# StockSense Local Runtime and Cognito Verification Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Verify the existing StockSense local runtime against the configured PostgreSQL and real Cognito User Pool, and safely adapt CDK to reference an existing pool without deployment.

**Architecture:** Preserve the React SPA, Go BFF/API, PostgreSQL, Python worker, and existing Cognito authorization-code + PKCE flow. Runtime checks use the repository's Compose and verification scripts; only infrastructure source configuration may change, and only if CDK tests/synth prove the change.

**Tech Stack:** Docker Compose, PostgreSQL 16, Go/Chi, React/Vite, Python worker, AWS CDK/TypeScript, Cognito Hosted UI.

**Spec:** User request in the active conversation and `AGENTS.md`.

## Global Constraints

- Do not print or commit secrets.
- Do not reset/delete database data, volumes, or AWS resources.
- Do not deploy or change live AWS resources.
- Do not add a second authentication implementation or mock real-login evidence.
- Separate source/unit results from real runtime evidence.

## Review Focus

- Missing/invalid Cognito values must fail closed and be reported as blocked.
- Existing-user-pool CDK mode must not synthesize a new pool.
- Compose migration startup must preserve existing database state.
- Protected API access must require a real signed Cognito session/token.

### Task 1: Repository and preflight evidence

- [x] Inspect repository instructions, architecture, deployment docs, Git status, and effective environment status without secrets.
- [x] Check Docker/Compose, ports, containers, DNS, HTTPS, Cognito issuer/JWKS/domain/token endpoints, and AWS CLI independently.

### Task 2: Local runtime

- [?] Start only the existing Compose services needed by the architecture. Blocked until Docker CLI/Engine is available.
- [?] Verify PostgreSQL health/connectivity, migration state, API/worker/web health, and container logs without destructive operations. Blocked by unavailable Docker/PostgreSQL.

### Task 3: Real Cognito flow

- [?] Exercise Hosted UI login, PKCE callback, session, refresh/logout, and protected API/RBAC only if the configured provider and approved test user are reachable. The Hosted UI is reachable, but no approved test user was supplied and the configured issuer JWKS returns HTTP 404.
- [x] If any required external condition is missing, record the exact endpoint/error and mark the flow BLOCKED/FAIL rather than claiming PASS.

### Task 4: CDK existing pool compatibility

- [x] Inspect and modify `infra/aws/lib/stocksense-stack.ts` to reference an existing pool/client/domain through parameters while preserving auth architecture.
- [x] Run infra unit tests and synth; do not deploy.

### Task 5: Final verification and evidence

- [x] Run focused Go, web, worker, and CDK source checks; browser E2E remains blocked by missing local runtime and real test-user prerequisites.
- [x] Review diff/status and update the runtime acceptance section in `TODO.md` only with evidence.
