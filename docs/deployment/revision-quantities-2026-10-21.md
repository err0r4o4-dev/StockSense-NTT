# Exact purchase revision quantities — 2026-10-21

Status: frontend correction locally verified; signed-session/PostgreSQL reacceptance EXTERNAL_VERIFICATION_PENDING. No phase status change; historical Phase10 COMPLETED_LOCAL is not new evidence for this change. Production NOT READY.

## Change

`apps/web/src/features/approvals/purchase-revisions.tsx` now validates raw digit strings, length at most32, before converting safe integers1..1e12. Saved quantities and appended line defaults are strings; text/numeric-mode inputs do not normalize decimals, exponents or truncate long input. Added/removed lines preserve raw values through field-array reindexing. PATCH bodies still contain numeric quantities, exact saved document version, supplier/location/date and no client-supplied prices. Server repricing, version guards and approval invalidation remain authoritative and unchanged. Conflicts preserve the raw draft for review.

## Evidence

Paths are under `.local/verify/`:

- `20261021T014633-7d4465a7`: RED4/7passed/9unselected. Fractional rounding, quantity above1e12, exponent notation and overlong text reached PATCH. Unsafe integers and zero/negative/blank already failed; those protections remain.
- `20261021T014809-11862781`: focused approvals/workflow85 passed/2files, including append/remove,33-character preservation, original version/tenant and no client prices.
- `20261021T014907-0193a1f6`: full web445 passed/33files, exit0, `verify_local.py command --name revision-quantity-final-web --timeout 85 -- node node_modules/vitest/vitest.mjs run --root apps/web`.
- `20261021T014823-4df29c63`: workflow browser4 passed/build/cleanup0. Final seven-spec browser23 passed/1real CSV skipped/build/cleanup0 at `20261021T014952-489741bb`, `verify_local.py web-ui --spec workflow-quantities.spec.ts --spec inventory-ledger.spec.ts --spec audit-trail.spec.ts --spec login.spec.ts --spec account-settings.spec.ts --spec sales-import.spec.ts --spec dashboard-bundle.spec.ts --timeout 80 --build-timeout 45 --ready-timeout 15`.
- TypeScript/ESLint exit0 from `apps/web`: `node ../../node_modules/typescript/bin/tsc -b --pretty false`; `node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0`.
- `20261021T015043-6107a12b`: graph3 passed, `verify_local.py command --name revision-quantity-final-graph --timeout 45 -- node --test scripts/test_web_bundle.mjs`. Build workflow18.85kB/gzip4.89, entry446.86kB/gzip135.46; not runtime performance evidence.
- `node scripts/generate-contracts.mjs --check`: current artifacts. `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs`:8passed. No contract or backend changes.
- Final mobile screenshot in `20261021T014952-489741bb` inspected: exact leading-zero input and version conflict are visible within viewport. Existing sticky-shell/focus full-page artifacts remain; no full accessibility audit claimed.
- Independent read-only final review reported no blockers. Reviewer ran no tests; main direct RED/GREEN/variants/full regressions are not a formal isolated commit-pinned security campaign.

## Gates and continuation

Browser PATCH responses are explicit409 presentation fixtures, not successful persistence. Real concurrent repricing/version conflict acceptance remains pending approved execution; Go/race/PostgreSQL tests were not retried under the host security block. Remote source transfer/push/CI/service containers and CI-secret confirmation remain unconfirmed. No deployment occurred. Catalog safety stock and intelligence simulation still use early numeric coercion and are next for bounded source-backed investigation; broader role-aware workflows, durable recovery and roadmap scope remain incomplete.
