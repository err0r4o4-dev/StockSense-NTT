# Exact workflow quantity checkpoint — 2026-10-21

Status: local frontend correction verified. Real signed-session/PostgreSQL acceptance EXTERNAL_VERIFICATION_PENDING. Phases9/11 remain IN_PROGRESS; production NOT READY.

## Scope

`apps/web/src/features/workflows.tsx` now validates complete raw digit strings before numeric conversion for purchase creation, transfer creation, replenishment creation and accepted/rejected receiving inputs. Length is bounded to32 before conversion; integers must be safe and at most1e12. Creation requires at least1; receiving permits zero but retains the existing positive-total and rejection-reason checks. Text inputs with numeric input mode preserve fractional/exponent/overlong input for rejection rather than native normalization or truncation. RHF separates string input and numeric output; receipt defaults/reset use string zero.

Existing route/body contracts and server-side pricing, approval, remaining-receipt quantity, tenant/branch authority and stock transactions are unchanged. Client bounds are input guards, not authoritative stock calculations or proof a saved document can accept that quantity. The exact presentation spec was added to the bounded runner allowlist with a regression test; arbitrary paths and real backend specs remain disallowed.

## Failing evidence

Paths below are under `.local/verify/`:

- `20261021T013459-2f44ea85`: first test harness28 failed/12 passed with15 unhandled errors because list fixtures incorrectly returned reference rows for saved purchase resources. Corrected fixtures to return references only for products/locations/suppliers and empty operational histories.
- `20261021T013525-126f8e69`: corrected RED21/19passed. Fractional text rounded to integer; out-of-bounds/unsafe/exponent/overlong values reached POST instead of being rejected. The fixture returned422, not a fake saved transaction.
- `20261021T013827-3c2af5d2`: new browser spec rejected before process startup by existing runner allowlist, exit2. New runner admission unit test then failed1 before the exact reviewed filename was allowed; it passed afterward. These are preserved setup failures, not browser failures.

## Final checks

- Focused68 passed/2files: `20261021T014028-17b10f12`, `verify_local.py command --name workflow-quantity-final-focused --timeout 65 -- node node_modules/vitest/vitest.mjs run --root apps/web src/features/workflow-quantities.test.tsx src/features/workflows.test.tsx`. Includes all three creation routes, accepted/rejected raw input variants, numeric boundary/leading-zero payloads, zero-total/reason guards and reset/re-entry under explicit component fixtures.
- Full web433 passed/33files: `20261021T014105-11e6490d`, `verify_local.py command --name workflow-quantity-final-web --timeout 85 -- node node_modules/vitest/vitest.mjs run --root apps/web`.
- Runner27 passed: `20261021T014032-c14facf0`, `verify_local.py command --name workflow-runner-final-tests --timeout 60 -- services/ai-worker/.venv/Scripts/python.exe -m unittest discover -s scripts -p test_verify_local.py`.
- Seven presentation specs21 passed/1real CSV skipped, build/cleanup0: `20261021T014154-8999c3ec`, `verify_local.py web-ui --spec workflow-quantities.spec.ts --spec inventory-ledger.spec.ts --spec audit-trail.spec.ts --spec login.spec.ts --spec account-settings.spec.ts --spec sales-import.spec.ts --spec dashboard-bundle.spec.ts --timeout 80 --build-timeout 45 --ready-timeout 15`.
- Review suggested waiting for explicit invalid state on overlong browser text; added that assertion. Final workflow-only browser2 passed/build/cleanup0 at `20261021T014324-8c904559`, `verify_local.py web-ui --spec workflow-quantities.spec.ts --timeout 60 --build-timeout 45 --ready-timeout 15`.
- TypeScript and ESLint exit0 from `apps/web`: `node ../../node_modules/typescript/bin/tsc -b --pretty false`; `node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0`. Final browser build also typechecks after the added assertion.
- Graph3 passed at `20261021T014231-b4fe641b`, `verify_local.py command --name workflow-quantity-final-graph --timeout 45 -- node --test scripts/test_web_bundle.mjs`. Build workflow chunk18.62kB/gzip4.91; entry446.86kB/gzip135.46. Not runtime performance evidence.
- `node scripts/generate-contracts.mjs --check`: artifacts current. `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs`:8passed. Source assertions do not substitute for PostgreSQL acceptance.
- Mobile screenshot from `20261021T014154-8999c3ec` inspected: raw leading zeros, numeric boundary receiving values and explicit fixture rejection remain within viewport. Existing full-page focus/sticky-shell artifacts and broader workflow UX are not claimed fixed. Browser spec checks desktop/mobile overflow, but not complete accessibility.
- Independent read-only source/browser/runner review reported no blockers; reviewer ran no tests. No formal isolated commit-pinned security campaign was executed.

## Remaining work

No Go/race/PostgreSQL re-execution under the known host block; no bypass. Real current-authority receiving, stock persistence, pricing and concurrent approval acceptance remain pending. Remote CI/source transfer/push/service-container authorization and CI secret confirmation are unconfirmed. These input changes do not add full role-aware receiving UX, durable mutation recovery, complete order history or remaining roadmap features. No deployment, paid operation or phase completion occurred. Next inspect catalog and intelligence quantity fields for the same raw-input precision risk, then continue dependency-ready operational scope.
