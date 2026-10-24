# Exact descriptive unit conversion — 2026-10-21

Status: frontend correction COMPLETED_LOCAL; signed-session/PostgreSQL reacceptance EXTERNAL_VERIFICATION_PENDING. No new phase completion; production NOT READY.

## Scope

`apps/web/src/features/products/product-metadata.tsx` validates raw conversion text (maximum32 characters, digits only) before Number conversion and checks safe integer1..1e12. This matches `services/api/internal/application/catalog_metadata.go` bounds. Blank and zero are invalid; leading zeros serialize to the exact numeric conversion. RHF input/output types, blank reset, text numeric input mode and schema-owned validation preserve raw invalid text. Existing tenant/product selection, role controls and descriptive-only semantics remain unchanged: no stock conversion, pricing or backend contract change.

## Evidence

Evidence directories are under `.local/verify/`.

- RED `20261021T020418-4ea4dae5`:3failed/25passed. Fractional rounding, exponent notation and overlong leading-zero text incorrectly reached POST.
- GREEN `20261021T020516-a8e1c4ba`:28passed. `verify_local.py command --name unit-conversion-green --timeout 50 -- node node_modules/vitest/vitest.mjs run --root apps/web src/features/products/product-metadata.test.tsx`. Invalid bounds/unsafe values, exact1/max/leadingzero payloads and reset blank covered. Success/reset is an intercepted component fixture, not database acceptance.
- Full web `20261021T020657-d7df6052`:501passed/34files; `verify_local.py command --name unit-conversion-full-web --timeout 85 -- node node_modules/vitest/vitest.mjs run --root apps/web`.
- Browser `20261021T020619-ef12ff68`: workflow8passed. Final `20261021T020727-54888f16`:27passed/1real CSV skipped/build/cleanup0; `verify_local.py web-ui --spec workflow-quantities.spec.ts --spec inventory-ledger.spec.ts --spec audit-trail.spec.ts --spec login.spec.ts --spec account-settings.spec.ts --spec sales-import.spec.ts --spec dashboard-bundle.spec.ts --timeout 80 --build-timeout 45 --ready-timeout 15`. Desktop/mobile unit POST always422; validation awaited before no-write assertions; exact serialization, retained input, no false success and overflow checked. No live persistence claimed.
- TypeScript and ESLint exit0 from `apps/web`: `node ../../node_modules/typescript/bin/tsc -b --pretty false`; `node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0`.
- Graph `20261021T020658-ec23aa2f`:3passed; `verify_local.py command --name unit-conversion-graph --timeout 45 -- node --test scripts/test_web_bundle.mjs`.
- `node scripts/generate-contracts.mjs --check`: artifacts current. `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs`:8passed, source assertions only.
- Independent read-only source/test/browser review found no blockers; reviewer ran no checks.

## Remaining gates

No Go/race/PostgreSQL rerun under the known host-policy block. Smart App Control not bypassed. Remote source-transfer/push/CI/service-container authorization and secret provisioning remain unconfirmed. Production, live Cognito and database acceptance remain pending. Approval policy amount/expiry inputs still coerce raw numeric text and are next for inspection; broader roadmap remains incomplete.
