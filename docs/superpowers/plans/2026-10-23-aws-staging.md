# AWS Staging Implementation Plan

> **For agentic workers:** Use `superpowers:executing-plans` to implement this approved flow in the current workspace. No commits, branches, deployments or paid resources. Track acceptance in the existing TODO.md.

**Goal:** Prepare a small, explicitly selected AWS staging profile and a sourced cost estimate.

**Architecture:** Three new stacks separate stateful foundation, on-demand bootstrap and runtime. Existing `StockSense` synthesis stays unchanged. Private DB/worker, NAT egress, Cognito and production guards remain explicit.

**Tech Stack:** TypeScript, AWS CDK, Vitest; existing Go/Python container artifacts.

**Spec:** `docs/superpowers/specs/2026-10-23-aws-staging-design.md`; user-approved conversation flow.

## Global constraints and rulings

- Work in the current `develop` workspace; user prohibits creating branches/commits and has authorized preparation here. Preserve user-owned TODO.md and docs/deployment/environment.md changes.
- User approval covers implementation of the displayed flow. Continue locally without another plan-selection pause; account/region, real resources, uploads and billing changes await approval.
- No new app auth, authoritative browser calculations, mock integration claims, primary DB access by worker, or enabled asynchronous forecasts.
- Public AWS pricing is read-only; no account credentials are required or printed. Use Singapore solely as an estimate assumption.
- Ruling: use a separate bootstrap stack rather than a task definition inside application. Otherwise operator migration would depend on deploying the API/worker first, contradicting the approved flow. Both bootstrap and application depend only on foundation.

## Review focus

No circular stack dependencies; no secrets in outputs/plain environment; no public DB/worker or worker->DB access; no lost auth/cookie behavior under CloudFront; no staging changes to legacy template.

## Task1 — Foundation and network

Files: create `infra/aws/lib/staging-foundation-stack.ts`, `infra/aws/test/staging-stack.test.ts`; update bin selection later.

- [x] Write/run failing template tests: one NAT, routed private-egress workloads, isolated private DB with TLS/backups, retained state, no queue/identity resources, same-origin CloudFront without API/auth caching.
- [x] Implement `StagingFoundationStack` exposing VPC, DB, API, distribution, artifacts, worker repository/namespace/secrets, and security groups; establish no reverse application dependency.
- [x] Run focused tests then infra build.

## Task2 — Runtime, bootstrap and packaging

Files: create `infra/aws/lib/staging-application-stack.ts`, `infra/aws/parameters.staging.example.json`; extend staging tests and `infra/aws/bin/stocksense.ts`; update packaging only where needed.

- [x] Write/run RED tests for private digest-pinned Fargate worker, task-role isolation, restricted runtime-only Lambda secrets, concurrency, existing Cognito, explicit authenticated fallback, and migration task with separated credentials/no automatic execution.
- [x] Implement application resources and explicit `-c deployment=staging` selection. Derive origin and worker URL from foundation. No synth-time Docker/asset uploads.
- [x] Prepare RDS trust/owner bootstrap artifact requirements without running blocked executables; document any unexecuted image checks.
- [x] Run focused tests, entire infra suite and TypeScript build; strict synth both profiles and inspect dependencies.

## Task3 — Price and operator handoff

Files: create `docs/deployment/staging.md`, `docs/deployment/staging-costs-2026-10-23.md`; link from aws.md; update only task-owned TODO section.

- [x] Retrieve current AWS public rates, record source/rate assumptions and730-hour formulas. Include NAT/public IPv4, worker, RDS/storage, secrets, Cloud Map/DNS, logs/alarms, artifacts/frontend and low-traffic API/Cognito estimate; document tax/credits/overage exclusions.
- [x] Document ordered foundation/migration/runtime/frontend rollout, private credential handling, runtime TLS, identities, alarms, rollback/retention and postdeployment gates.
- [x] Fresh independent review of changed source/templates and documents, fix substantive findings, rerun affected checks; final diff/status review. Report exact checks and approval-dependent gates.
