# Inventory movement ledger checkpoint — October 20, 2026

Production remains **NOT READY**. This read-only slice does not complete Phase 4 or establish real authenticated stock persistence acceptance.

## Implemented boundary

The existing Inventory page now embeds `inventory-ledger.tsx` instead of the generic first-page movement table. It reuses unchanged Go `GET /inventory/movements`, organization/branch authorization and PostgreSQL append-only persistence. No backend, migration, contract or stock mutation is added. Saved SKU/product/location, exact signed integer thousandths, reason, actor, nullable reference UUID, timestamp and movement ID display explicitly. References are not inferred document links; partial pages are not summed or substituted for balances.

Queries request 21 records, display 20 and use a sentinel for older pages. Tenant/offset keys, abort signals, keyed tenant reset and existing mutation invalidation preserve query ownership. Whole-page validation rejects foreign tenants, malformed/duplicate IDs, invalid timestamps, zero/fractional/unsafe quantities and oversized pages. Fetching/errors/403 conceal cached provenance. Retry preserves offset; Refresh latest fetches offset zero even with fresh cached data. Offset 100,000 is the source guard; concurrent inserts can shift pages. No stable snapshot, total or complete export claim.

## Actual verification

- Missing explicit ledger interface RED: **1 failed**, 10 unselected, `.local/verify/20261020T233114-d6eea99e/`.
- Initial implementation run: **7 failed / 12 passed**, `.local/verify/20261020T233213-7c8f9c62/`. Global alert queries observed unrelated reference-select loading; tests were scoped to the movement region, with no production workaround. Focused **19 passed** at `.local/verify/20261020T233251-1bde7e91/`; tenant/deferred refresh/empty additions **22 passed** including count tests at `.local/verify/20261020T233407-8f0e1fa9/`.
- Browser allowlist RED: **1 failed**, `.local/verify/20261020T233514-2172b6eb/`. Added only the reviewed presentation filename; runner **26 passed**, `.local/verify/20261020T233618-df336e4a/`.
- Added signed safe-integer boundary and existing adjustment-form/invalidation integration coverage. A test-binding mistake caused **2 failed / 16 passed**, `.local/verify/20261020T233616-6bdea5ca/`; corrected bindings produced focused **18 passed**, `.local/verify/20261020T233654-073cea0b/`.
- First browser build failed TypeScript TS2769 on an unsupported Testing Library role-query option; no browser tests ran, `.local/verify/20261020T233657-5be16aa4/`. Removed the unsupported test option. Final full web **229 passed / 28 files**, exit 0, `.local/verify/20261020T233817-60d614d3/`, via bounded `verify_local.py command --name movement-final-web --timeout 65 -- node node_modules/vitest/vitest.mjs run --root apps/web`.
- Production graph **3 passed**, exit 0, `.local/verify/20261020T233831-131ba745/`. TypeScript `node ../../node_modules/typescript/bin/tsc -b --pretty false` and ESLint `node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0` from `apps/web` exited 0.
- Bounded `verify_local.py web-ui --spec inventory-ledger.spec.ts --spec audit-trail.spec.ts --spec login.spec.ts --spec account-settings.spec.ts --spec sales-import.spec.ts --spec dashboard-bundle.spec.ts --timeout 70 --build-timeout 45 --ready-timeout 15`: **15 presentation passed / 1 real CSV skipped**, build/cleanup exit 0, `.local/verify/20261020T233727-4e16e357/`. Desktop/mobile checks cover exact signs, nullable/literal references, offset20, denied refresh concealment/retry, tenant header and no writes. The 390px screenshot was inspected; keyboard ArrowRight scrolls the table region without page overflow. Entry 446.79 kB / gzip135.42 kB; no runtime performance claim.
- Independent source review found no blockers; suggested safe-boundary and mutation-invalidation tests were added and passed. Reviewer ran no tests. Maximum-offset guard was source-reviewed, not traversed through 5,000 UI pages.

## Remaining gates

Browser/intercepted component fixtures do not verify Go authorization, branch/RLS filtering, real adjustment transactions, append-only persistence or acceptance of huge numeric values. Existing operational write controls remain server-owned. Smart App Control still blocks new Go test executables; no retry or bypass. Fresh Go/PostgreSQL/race/real CSV/live Cognito and Ubuntu CI remain pending approved execution and required CI-secret provisioning. No source transfer, push, container, deployment or paid operation was performed. Continue dependency-ready inventory/reference/reporting work; broader roadmap remains active.
