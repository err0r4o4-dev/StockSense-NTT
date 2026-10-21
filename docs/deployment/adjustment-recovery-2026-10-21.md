# Adjustment recovery follow-up — 2026-10-21

Status: locally verified frontend follow-up; real signed-session/PostgreSQL acceptance EXTERNAL_VERIFICATION_PENDING. No phase newly complete; production NOT READY.

## Risk and implementation

Following the count lifecycle review, direct deferred-response regressions confirmed adjustment navigation could expose a retry while its original send was pending, a later422 could unlock an uncertain operation, late denial failed to propagate after remount, and late accepted writes silently removed recovery details. `inventory-adjustment.tsx` now preserves recovered/live-cache uncertainty, uses an exact organization mutation key for synchronous and rendered pending guards, retains late acceptance for explicit replay, propagates organization denial regardless of mount status and synchronizes matching definitive rejection with remounted forms. Both send paths check current idle stock membership. Paused permission snapshots conceal controls.

Only an initial422 `validation_error` or409 `conflict` permits correction. An ambiguous outcome, unknown error code, `retry_required`, malformed/mismatched success or later conflict/validation failure retains the frozen body/key. Explicit access refresh is required after401/403. Existing Go validation, row locks, tenant/branch authority and atomic stock/ledger/audit/outbox/idempotency transactions remain unchanged.

## Actual evidence

All run paths below are under `.local/verify/`:

- `20261021T012631-4626fefe`: RED5/1pass/34unselected reproduced the lifecycle defects; later409 retention already passed. Final evidence below includes the corrected behavior and expanded variants.
- `20261021T012904-b0f1e6ae`: RED2/2pass/42unselected reproduced initial409 unnecessarily locking both mounted and remounted input. Restricting correction to initial definitive error codes produced focused103 passes/3files at `20261021T012930-7a0887f0`.
- `20261021T013032-81b63ebd`: full web369 passed/32files, exit0, `verify_local.py command --name adjustment-recovery-final-web --timeout 85 -- node node_modules/vitest/vitest.mjs run --root apps/web`.
- `20261021T013128-58bd0f13`: six presentation specs19 passed/1real CSV skipped, build/cleanup exit0; `verify_local.py web-ui --spec inventory-ledger.spec.ts --spec audit-trail.spec.ts --spec login.spec.ts --spec account-settings.spec.ts --spec sales-import.spec.ts --spec dashboard-bundle.spec.ts --timeout 80 --build-timeout 45 --ready-timeout 15`. Existing mobile scenario verifies identical body/key after ambiguous503. Deferred remount/denial cases are component regressions, not browser/backend acceptance.
- TypeScript and ESLint exit0 from `apps/web`: `node ../../node_modules/typescript/bin/tsc -b --pretty false`; `node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0`.
- `20261021T013223-6f85ae04`: graph3 passed with `verify_local.py command --name adjustment-recovery-final-graph --timeout 45 -- node --test scripts/test_web_bundle.mjs`. Production entry446.86kB/gzip135.46, operations36.09kB/gzip9.03; no runtime performance claim.
- `node scripts/generate-contracts.mjs --check`: artifacts current. `node --test scripts/test_generate_contracts.mjs scripts/test_inventory_read_contract.mjs`:8 passed. These are contract/source assertions, not database execution.
- Independent final read-only review found no blockers; reviewer inspected variants but ran no tests. Main performed direct RED/GREEN/variants/full regressions, not a formal isolated commit-pinned security campaign.

## Limits

Attempt/denial state is organization-keyed QueryClient memory, cleared by session teardown/subject transition, not durable reload/tab-close recovery. Do not replace an unconfirmed adjustment; inspect saved ledger with an authorized operator if details are lost. A changed authorization scope can make same-key replay conflict without proving the original did not commit. No new Go/race/PostgreSQL test was attempted under the known host security block. Remote source transfer/push/CI/service-container authorization and CI secret provisioning remain unconfirmed; live Cognito, recovery/load and production readiness remain pending. No deployment or security bypass occurred. Next inspect remaining procurement/transfer raw quantity input for precision loss before conversion.
