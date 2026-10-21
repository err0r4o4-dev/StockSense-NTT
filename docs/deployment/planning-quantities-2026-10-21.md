# Exact catalog and simulation inputs — 2026-10-21

Status: frontend correction locally verified; real signed-session/PostgreSQL/worker reacceptance EXTERNAL_VERIFICATION_PENDING. No new phase completion; production NOT READY.

## Scope and authority

Product creation safety stock, supplier creation lead time, hypothetical transfer/purchase quantities and simulation arrival day now preserve raw text until digit/length validation. `lib/integer-text.ts` bounds raw length to32, then transforms safe nonnegative integers under the specified maximum. Input modes are numeric without native number normalization or truncation. Blank is invalid; explicit zero is valid. Bounds match existing authority: migration1 safety0..1e12 and supplier lead0..365; `services/api/internal/application/simulation.go` quantity0..1e12/day0..89.

`CreateForm`/`ApiForm` use `noValidate` so Zod handles errors consistently. Existing schemas still validate all their fields; no native-only constraint was removed from inspected callers. Browser mutations receive numeric output. Optional simulation context, server feasibility/cost/projections and non-mutation-of-stock guarantees are unchanged. No backend/API contract/database changes or fabricated business results were added.

## Actual evidence

Run paths are under `.local/verify/`:

- `20261021T015340-9a0359be`: RED20/11passed. Raw fractional rounding, missing bounds, exponent notation and blank-to-zero coercion reached POST. Existing rejected cases retained coverage.
- Focused GREEN/variants verified catalog zero/max/leading-zero numeric payloads, supplier reset blank-versus-zero, simulation day89/zero/max quantities, unsafe/overlong rejection. The successful reset case is explicitly an intercepted component fixture, not saved database acceptance.
- `20261021T015755-8e66b637`: full web491 passed/34files, exit0; `verify_local.py command --name planning-quantity-final-web --timeout 85 -- node node_modules/vitest/vitest.mjs run --root apps/web`.
- `20261021T015646-14106b2a`: workflow browser6 passed/build/cleanup0. Final seven-spec presentation25 passed/1real CSV skipped/build/cleanup0 at `20261021T015847-e0f8e83a`; `verify_local.py web-ui --spec workflow-quantities.spec.ts --spec inventory-ledger.spec.ts --spec audit-trail.spec.ts --spec login.spec.ts --spec account-settings.spec.ts --spec sales-import.spec.ts --spec dashboard-bundle.spec.ts --timeout 80 --build-timeout 45 --ready-timeout 15`. Catalog/simulation POST fixtures always return422 with an explicit no-saved-result message. Desktop/mobile cases await validation errors before negative write assertions and check numeric serialization and overflow.
- TypeScript/ESLint exit0 from `apps/web`: `node ../../node_modules/typescript/bin/tsc -b --pretty false`; `node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0`.
- `20261021T015931-d98e3ffe`: graph3 passed; `verify_local.py command --name planning-quantity-final-graph --timeout 45 -- node --test scripts/test_web_bundle.mjs`. Build entry447.04kB/gzip135.54; operations36.07kB/gzip9.02; no runtime performance claim.
- `node scripts/generate-contracts.mjs --check`: current artifacts. `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs`:8passed. Source assertions are not database acceptance.
- Independent read-only source/final-test review reported no blockers; reviewer ran no tests. Direct RED/GREEN/variants/full regressions are not a formal isolated commit-pinned security campaign.

## Remaining gates

No Go/race/PostgreSQL/worker rerun for these UI changes under the host execution blocker. Smart App Control was not bypassed. Remote source transfer/push/CI/service-container authorization and CI-secret configuration remain unconfirmed. Real Cognito, current authority, planning persistence, recovery/load and production readiness remain pending; no deployment occurred. Product unit conversion metadata still has early coercion and is next for focused inspection. Broader catalog lifecycle, permissions, operational histories and roadmap requirements remain open.
