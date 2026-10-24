# Exact absolute-count input — October 21, 2026 (Asia/Bangkok)

Production remains **NOT READY**. No phase newly complete. This checkpoint repairs the existing physical-count form, not the backend count lifecycle or inventory model.

## Verified change

`apps/web/src/features/inventory-counts.tsx` retains raw text before numeric conversion. Digit-only strings of at most32 characters must resolve to a safe integer from0 through1000000000000, matching Go `inventory.MaxQuantity`; zero is a valid absolute count. Empty, fractional, exponent, negative, signed, whitespace-padded, unsafe and overlong strings are rejected without a POST. Leading zeroes are allowed without truncation. The text input has no native length truncation and uses a numeric keyboard hint. Explicit raw-string RHF defaults reset all fields after acceptance. Accessible schema errors replace native number normalization/validation.

The request remains `{location_id, reason, items:[{product_id,counted_milli}]}`. It does not send additive quantity fields or compute authoritative balances. Existing Go role/branch/tenant checks, stale-count/reservation safeguards, idempotency, audit/outbox and database transactions are unchanged.

## Actual checks

Evidence is retained under `.local/verify/`:

- RED `20261021T003506-8b5ad425`: `verify_local.py command --name count-exact-red --timeout 60 -- node node_modules/vitest/vitest.mjs run --root apps/web src/features/inventory-counts.test.tsx` produced10 failures /8 passes. Invalid raw values lacked the exact error contract, some coerced into accepted values; numeric reset also failed the raw-text assertion.
- GREEN `20261021T003558-4531326d`: same focused file passed18. Additional preservation/overlong/signed/whitespace variants are included in the final suite.
- Final `20261021T003743-336b108a`: `verify_local.py command --name count-final-web --timeout 85 -- node node_modules/vitest/vitest.mjs run --root apps/web` passed298 tests /30 files, exit0.
- Browser `20261021T003743-29d4830a`: six reviewed presentation specs (`inventory-ledger`, `audit-trail`, `login`, `account-settings`, `sales-import`, `dashboard-bundle`) passed17 with1 real CSV test intentionally skipped; production build and cleanup exited0. The new390px count scenario preserves fractional/overlong/empty text, blocks writes, then submits numeric zero with tenant/idempotency headers and resets. Responses are intercepted presentation fixtures, not persistent stock acceptance.
- `node ../../node_modules/typescript/bin/tsc -b --pretty false` and `node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0` from `apps/web` exited0. Build entry446.85kB/gzip135.46 and operations26.37kB/gzip6.95 are build measurements, not runtime performance evidence.
- Independent read-only source review found no blockers; reviewer ran no tests. Main-agent final checks cover the reviewed code plus added input variants/browser scenario.
- The retained `inventory-count-exact-390.png` was inspected: blank reset count inputs, labels and button remain visible without horizontal page overflow. Existing full-page shell/focus artifacts are not claimed fixed.

## Still pending

New Go test executables remain blocked by Windows Smart App Control; none were retried. Real signed-session/PostgreSQL count browser reacceptance, backend race/concurrency, remote Ubuntu CI and production recovery/load remain pending. Historical real-count evidence is not reclassified as verification of this change. No source was pushed, no security bypass, dependency installation or deployment occurred. Broader count permission-snapshot validation, reconciliation/retry UX and paginated history remain separate open work. No formal isolated commit-pinned post-patch campaign is claimed.
