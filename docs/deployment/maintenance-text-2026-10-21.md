# Bounded raw catalog maintenance input — 2026-10-21

Status: frontend correction COMPLETED_LOCAL; real signed-session/PostgreSQL reacceptance EXTERNAL_VERIFICATION_PENDING. No phase newly completed; production NOT READY.

## Scope

Product safety stock, supplier lead time and supplier-product cost/MOQ/pack fields retain raw text with numeric input mode instead of native number normalization. Existing digit/range schemas now bound raw length to32 without truncation. Numeric serialization, original product/supplier expected snapshots, base-unit immutability, tenant isolation, current role controls, pending guards and conflict retention remain unchanged. No backend/API/database changes or browser business calculations added.

## Evidence

Run directories under `.local/verify/`:

- RED `20261021T021823-5c4695ba`:8failed/22passed, including7 new input-loss/length cases and1 updated text-presentation expectation. Invalid exponent fragments disappeared from number fields; overlong leading-zero maintenance values reached PATCH.
- GREEN `20261021T021927-4a3488ab`:58passed/4files. Expanded valid bounds/leadingzero/original-snapshot/conflict variants `20261021T022018-7df15716`:67passed/4files; `verify_local.py command --name maintenance-text-variants --timeout 60 -- node node_modules/vitest/vitest.mjs run --root apps/web src/features/products`. New valid variant writes deliberately return409; existing success fixtures remain component tests only.
- Browser `20261021T022123-99f43f77`:12passed/build/cleanup0. Final seven-spec presentation `20261021T022236-62f54829`:31passed/1real CSV skipped/build/cleanup0; `verify_local.py web-ui --spec workflow-quantities.spec.ts --spec inventory-ledger.spec.ts --spec audit-trail.spec.ts --spec login.spec.ts --spec account-settings.spec.ts --spec sales-import.spec.ts --spec dashboard-bundle.spec.ts --timeout 80 --build-timeout 45 --ready-timeout 15`. Desktop/mobile maintenance writes always422; checks raw input, exact numeric snapshots/terms and overflow, not persistence.
- Full web `20261021T022206-342f4f77`:534passed/34files; `verify_local.py command --name maintenance-text-full-web --timeout 85 -- node node_modules/vitest/vitest.mjs run --root apps/web`.
- TypeScript/ESLint exit0 from `apps/web`: `node ../../node_modules/typescript/bin/tsc -b --pretty false`; `node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0`.
- Graph `20261021T022207-c94d9a20`:3passed; `verify_local.py command --name maintenance-text-graph --timeout 45 -- node --test scripts/test_web_bundle.mjs`.
- `node scripts/generate-contracts.mjs --check`: artifacts current. `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs`:8passed/source assertions only.
- Independent read-only source/test/browser review found no blockers; reviewer ran no checks.

## Remaining gates and next inspection

No Go/race/PostgreSQL runs under known Smart App Control block. Remote source-transfer/push/CI/service-container authorization and secret provisioning remain unconfirmed. No live Cognito, catalog concurrency/persistence or production acceptance claimed. Inspect goods receipt read authority/history next: source discovery found duplicate GET registrations; effective registration and branch restrictions need investigation before expanding its UI. Broader roadmap remains incomplete.
