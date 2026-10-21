# Saved receipt history — 2026-10-21

Status: frontend correction COMPLETED_LOCAL; signed-session/PostgreSQL receipt reacceptance EXTERNAL_VERIFICATION_PENDING. No phase newly complete; production NOT READY.

The existing purchase/transfer receipt-history surface now delegates to `apps/web/src/features/goods-receipt-history.tsx`. It reads the existing Go-owned endpoint with limit20/offset and preserves the receipts query invalidation prefix. The response must contain required nullable next_offset, bounded quantities, complete receipt/document/product identities, valid timestamps and tenant/parent-consistent optional line identities. Invalid snapshots never become displayed stock or substituted zeroes. Historical empty line arrays remain explicit. Saved accepted/rejected values are shown as exact integer thousandths, without creation-payload fallback or browser stock calculations.

Organization-keyed workspace remounts reset pagination; AbortSignal reaches the request. Fetching/paused/error states conceal cached rows. Branch403 uses a generic permission explanation, not server diagnostics. Refresh returns to the first page; older/newer navigation follows validated server pagination through the existing100000 offset cap. Native details/summary provides complete-line inspection; focusable horizontal table regions and scoped identity/text wrapping preserve existing visual conventions. This is not a complete export, stable snapshot, new access policy or persistence feature.

## Verification

- RED: `.local/verify/20261021T024111-5c6e8366`,21failed on the old receipt UI. An earlier invocation at024055 had an accidentally short outer timeout and was interrupted, not counted as RED evidence.
- Focused GREEN: `.local/verify/20261021T024302-89c541d0`,85passed across receipt-history and workflow-quantity suites. Four further malformed identity/pagination variants were subsequently added.
- Full web initially2failed/553passed then2failed/557passed: legacy workflows.test.tsx fixtures omitted next_offset and expected the replaced uppercase/comma formatting. Updated those fixtures to the actual pagination contract and retained explicit expanded-line/value assertions. Final `.local/verify/20261021T024917-81c07a52`:559passed/35files, via `verify_local.py command --name receipt-history-web-final --timeout 85 -- node node_modules/vitest/vitest.mjs run --root apps/web`.
- Browser initial2failed/12passed: duplicate receiver fixture text made an unscoped locator ambiguous; scoped it to the open details element. `.local/verify/20261021T024517-96dc78ba`:14passed. Final seven-spec `.local/verify/20261021T024704-f2664e73`:33passed/1intentional real-CSV skip; production build and supervised cleanup exit0. Desktop1280/mobile390 screenshots inspected, column widths refined once and confirmed. Browser routes are intercepted GET fixtures; no write/persistence acceptance is claimed.
- `node ../../node_modules/typescript/bin/tsc -b --pretty false` and `node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0` from apps/web: exit0 after final test-fixture update.
- `node --test scripts/test_web_bundle.mjs scripts/test_generate_contracts.mjs scripts/test_receipt_read_contract.mjs scripts/test_inventory_read_contract.mjs`:16passed. `node scripts/generate-contracts.mjs --check`: current artifacts. No API contract changed in this slice.
- Impeccable existing-surface context loaded; detector returned no findings. This is not a full accessibility audit. `git diff --check`: exit0 with existing line-ending warnings. Independent read-only review covered schema/source alignment, query/tenant/cache behavior, styles and browser/tests; no blockers found.

No Go test executables, PostgreSQL/race tests, live Cognito, remote CI, source transfer, push, installation, deployment or security bypass occurred. The receipt branch-authority runtime/formal post-patch gates in receipt-authority-2026-10-21.md remain open. Preserve all prior work, evidence and the user-deleted root readme.md.

Next: inspect ambiguous receipt-mutation retry handling; ensure transport failures cannot silently turn a retry into a fresh receipt operation.
