# Saved-count history checkpoint — October 21, 2026 (Asia/Bangkok)

Production remains **NOT READY**. No phase newly complete. Existing Go/PostgreSQL count routes and migrations are unchanged; this frontend slice integrates their existing tenant/branch-scoped paginated read and lifecycle actions.

## Implemented

`inventory-count-history.tsx` replaces first-item-only/default-list rendering with validated21-request/20-display pages, origin/offset cache keys, cancellation, safe concealment states, retry/latest refresh and full native product disclosures. It displays server count/line provenance and quantities without deriving authoritative balances. `inventory-counts.tsx` retains exact raw input and current membership guards. Existing create/adjustment invalidation prefixes refresh history; component action integration verifies refreshed applied/cancelled terminal rows.

Scoped CSS keeps expanded tables in a keyboard-scrollable region on mobile. The real count lifecycle spec now targets immutable count IDs rather than the old first-product summary; that real-only spec was updated but **not executed**. No real Go/PostgreSQL acceptance is inferred from presentation fixtures.

## Preserved failing and passing evidence

All run paths are under `.local/verify/`:

| Run | Actual result |
| --- | --- |
| `20261021T004939-4197683c` | History RED12: missing complete-line/provenance display, pagination, validation and tenant reset. |
| `20261021T005228-03acb1ac` | First integration1 failed /46 passed; exact text matcher ignored appended product UUID. Replaced it with accessible cell-name matching. |
| `20261021T005327-31c7eacb` | Focused47 passed; extended validation/cancellation variants55 passed at `20261021T005401-d7895be9`. |
| `20261021T005534-58800539` | Interim full web332 passed; separate TypeScript/build checks caught unsupported Testing Library `exact` role options. Browser run `20261021T005534-581321fb` stopped at build failure; no browser pass claimed. Removed unsupported test options. |
| `20261021T005733-b8ce7c7e` | Browser18 passed /1 failed /1 real CSV skipped. Expanded mobile table exceeded viewport due to grid min-content width. Scoped minmax/min-width correction produced19 presentation passes /1 real CSV skipped at `20261021T005825-809c2dbe`. |
| `20261021T010011-92366241` | Focused lifecycle57 passed, including apply/cancel history invalidation and terminal controls. |
| `20261021T010041-37f0f2b2` | Independent review paused-cache finding reproduced RED1 /22 unselected. Paused refresh could expose cached rows/actions. Concealing every non-idle fetch state produced history23 passed at `20261021T010057-fb32f82a`. |

## Final checks

- Full web335 passed /31files, exit0, `20261021T010128-31eef900`: `verify_local.py command --name count-history-final-verified-web --timeout 85 -- node node_modules/vitest/vitest.mjs run --root apps/web`.
- Six reviewed browser presentation specs19 passed /1 real CSV skipped, production build/cleanup exit0, `20261021T010128-4a67433a`. Coverage includes1280px/390px history paging, sentinel concealment, all lines, keyboard disclosure/scroll focus, viewer read-only controls, denied-cache concealment and zero/precision count entry. New lifecycle mutation tests are component fixtures, not database writes.
- TypeScript `node ../../node_modules/typescript/bin/tsc -b --pretty false` and ESLint `node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0` exited0 from `apps/web` after final changes.
- Production graph3 passed at `20261021T010222-2aaf1c8a`. Final build entry446.85kB/gzip135.45, operations31.60kB/gzip7.94; no runtime performance claim.
- `node scripts/generate-contracts.mjs --check` confirmed current artifacts; `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs` passed8. New count SQL test is explicitly source wiring only, not branch/RLS/database acceptance.
- Desktop/mobile screenshots at `20261021T005825-809c2dbe` were inspected: expanded counts remain usable and do not create horizontal page overflow. Existing sticky-shell/focus full-page screenshot artifacts are not claimed fixed. No complete WCAG audit is claimed.
- `git diff --check` and a separate untracked-text trailing-whitespace scan passed before documentation completion; standard LF/CRLF/global-ignore access warnings were retained, not fixed globally.

## Limits

Independent source review identified the paused-cache issue, addressed with direct RED/GREEN regressions; final read-only follow-up reported no remaining blockers in the paused-state correction or scoped CSS. Reviewers ran no tests. No formal commit-pinned isolated security campaign was run. Smart App Control still blocks newly generated Go test executables, so no new backend/race/PostgreSQL run was attempted. Real signed-session/browser reacceptance, remote Ubuntu CI/source-transfer/service-container approval and CI secret confirmation remain pending. Native Excel, count retry reconciliation, wider catalog/procurement/reporting/POS/outbox/model operations and production recovery/load remain open. No push, deployment or security bypass occurred.
