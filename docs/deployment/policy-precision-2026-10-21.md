# Exact approval policy amounts and expiry — 2026-10-21

Status: frontend correction COMPLETED_LOCAL; real signed-session/PostgreSQL policy reacceptance EXTERNAL_VERIFICATION_PENDING. No new phase completion. Production NOT READY.

## Scope

`approval-policies.tsx` now validates threshold and expiry raw text before Number conversion. Threshold uses the existing bounded digit-only nonnegative helper0..9e15; expiry bounds1..720 and raw length32. Both check safe integers. These match `services/api/internal/application/approvals.go`. RHF input/output types and string defaults preserve exact saved/create values. Numeric text inputs and schema-owned validation reject exponent notation, blanks, fractional rounding and overlong input. Policy version, ordered approvers, role/scopes, distinct/self-approval settings, snapshot authority and server business persistence are unchanged. No backend/API/database changes.

## Evidence

Run directories under `.local/verify/`:

- RED `20261021T021114-16f487fe`:6failed/24passed. Threshold rounding/exponent/blank/overlong and expiry rounding/exponent cases failed expected raw validation.
- GREEN `20261021T021219-21c0a404`:43passed/4files; expanded variants `20261021T021254-c57343ff`:51passed/4files; `verify_local.py command --name policy-precision-variants --timeout 60 -- node node_modules/vitest/vitest.mjs run --root apps/web src/features/approvals`. Covers bounds/zero/unsafe/blank/overlong, exact numeric payloads, and edit conflict preserving leading-zero text plus reviewed version/steps/branch.
- Build `20261021T021351-4382b9cc` failed because new RTL assertions used unsupported `exact`; corrected test options. Rerun `20261021T021418-4d6eef9e`:build/cleanup0, browser10passed.
- Full web `20261021T021507-638a1d43`:518passed/34files; `verify_local.py command --name policy-precision-full-web --timeout 85 -- node node_modules/vitest/vitest.mjs run --root apps/web`.
- Final presentation `20261021T021536-7daf0a5b`:29passed/1real CSV skipped/build/cleanup0; `verify_local.py web-ui --spec workflow-quantities.spec.ts --spec inventory-ledger.spec.ts --spec audit-trail.spec.ts --spec login.spec.ts --spec account-settings.spec.ts --spec sales-import.spec.ts --spec dashboard-bundle.spec.ts --timeout 80 --build-timeout 45 --ready-timeout 15`. Policy desktop/mobile POST always422, checks raw input and complete numeric body/no false success/overflow only. Not a persistence or authorization acceptance run.
- TypeScript/ESLint exit0 from `apps/web`: `node ../../node_modules/typescript/bin/tsc -b --pretty false`; `node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0`.
- Graph `20261021T021507-29e6a931`:3passed; `verify_local.py command --name policy-precision-graph --timeout 45 -- node --test scripts/test_web_bundle.mjs`.
- Contracts current: `node scripts/generate-contracts.mjs --check`; source checks8passed: `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs`.
- Independent read-only source/test/browser review found no blockers; reviewer ran no checks.

## Remaining gates and next work

No Go/race/PostgreSQL reruns under known Smart App Control block. Remote source-transfer/push/CI/service-container authorization and secret configuration unconfirmed. No live Cognito, approval snapshot persistence, policy concurrency or production acceptance claimed. Native-number maintenance/terms fields retain strict digit schemas but lack bounded raw length and can erase invalid raw text; inspect these next. Broader roadmap remains incomplete.
