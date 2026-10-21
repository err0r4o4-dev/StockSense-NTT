# Count mutation recovery checkpoint — 2026-10-21

Status: frontend recovery behavior locally verified; real signed-session/PostgreSQL reacceptance EXTERNAL_VERIFICATION_PENDING. Phase4 remains IN_PROGRESS; production NOT READY.

## Implementation

Create/apply/cancel freeze one exact operation and idempotency key per organization. Current membership is rechecked before sends. Shared pending mutation state prevents overlapping sends after navigation; recovered attempts are uncertain. Matching validated server resources alone confirm acceptance. Initial definitive validation/business rejection permits correction, but later rejection after uncertainty never authorizes a replacement. Ambiguous failures retain the body/key. Late acceptance retains a key for explicit reconciliation rather than silently enabling another write.

Shared organization denial state requires explicit access refresh after401/403, including late unmounted responses. Matching cache settlement synchronizes a remounted form after an initial definitive rejection. No backend stock calculation, authorization, idempotency hash, database or API contract changed. Resource validation is shared with saved history, which additionally requires joined display fields. See `docs/workflows/inventory-count-recovery.md`.

## Reproductions and corrections

Evidence paths are under `.local/verify/`:

- Initial recovery RED7: `20261021T010550-34ddeaf8`; first integration4 failed/61 passed at `20261021T010800-2eb689f5` exposed under-specified test success resources. Honest complete resource fixtures produced65 passes at `20261021T010917-bc045fa9`, extended72 at `20261021T011048-0f2e1862`, access75 at `20261021T011241-a7f8559b`.
- Independent remount finding reproduced RED1 at `20261021T011427-d3bf9dde`: original pending send could overlap a remounted retry and later conflict could clear uncertainty. Shared pending guard, recovered uncertainty and late acceptance retention produced76 focused passes at `20261021T011459-b2998399`.
- Follow-up review found late definitive rejection left a remounted form locked and late denial skipped refresh. Four deferred away/back cases failed at `20261021T012125-0f5052a7`; matching settlement subscription and shared denial state produced80 focused recovery/count/history passes at `20261021T012158-23e9afc5`.

## Final verification

- Full web357 passed/32files, exit0: `20261021T012228-99ed3d80`, `verify_local.py command --name count-recovery-settlement-final-web --timeout 85 -- node node_modules/vitest/vitest.mjs run --root apps/web`.
- Six browser presentation specs19 passed/1 real CSV skipped; build and cleanup exit0: `20261021T012319-8725feba`, `verify_local.py web-ui --spec inventory-ledger.spec.ts --spec audit-trail.spec.ts --spec login.spec.ts --spec account-settings.spec.ts --spec sales-import.spec.ts --spec dashboard-bundle.spec.ts --timeout 80 --build-timeout 45 --ready-timeout 15`.
- TypeScript and ESLint exited0: from `apps/web`, `node ../../node_modules/typescript/bin/tsc -b --pretty false` and `node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0`.
- Production graph3 passed: `20261021T012409-158cdaa8`, `verify_local.py command --name count-recovery-settlement-graph --timeout 45 -- node --test scripts/test_web_bundle.mjs`. Build entry446.86kB/gzip135.46; operations35.12kB/gzip8.86. These are build sizes, not runtime performance measurements.
- `node scripts/generate-contracts.mjs --check` confirmed current artifacts; `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs` passed8. SQL assertions remain source-wiring checks, not database acceptance.
- Mobile recovery screenshot from `20261021T011643-fe4f4ca9` inspected: zero retry acceptance clears inputs and remains within viewport. Existing full-page focus/sticky-shell artifacts are not fixed or presented as a complete accessibility audit.
- Independent final read-only review reported no remaining blockers after the two follow-up corrections; reviewer ran no tests. Direct RED/GREEN and variants ran; no formal isolated commit-pinned security campaign occurred.

## Limits and next task

Recovery is QueryClient memory only, not durable across reload, tab close or process loss. After losing details, inspect saved history and reconcile before replacing a count. Permission changes may make replay conflict; retained uncertainty is intentional. Fixtures do not prove persistence or signed backend behavior. Smart App Control still blocks new Go test executables; no bypass or new Go/race/PostgreSQL execution occurred. Remote CI/source transfer/push/service containers and CI secret configuration remain unconfirmed. No deployment occurred. Next: investigate whether adjustment retry/remount handling has the same lifecycle risk; wider roadmap remains open.
