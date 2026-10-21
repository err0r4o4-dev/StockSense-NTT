# Receipt read authority remediation — 2026-10-21

Status: source/build remediation implemented; runtime security acceptance BLOCKED / EXTERNAL_VERIFICATION_PENDING. Production NOT READY. No phase newly completed.

## Finding and root cause

High severity, CWE-862: the production API registered GET `/api/v1/receipts` twice. `api.go` called `inventoryRoutes` before `receiptRoutes`; the first registration denied nonempty branch scopes, but the later registration in `receiving.go` omitted this denial and queried organization-wide receipts including nested accepted/rejected quantities and reasons. Inspected local Chi v5.2.1 `tree.go` updates an existing endpoint handler rather than chaining duplicate routes. Shared read permission loads memberships but does not itself enforce branch restrictions.

This is a source-validated within-organization branch-boundary disclosure, not evidence of cross-tenant access, unauthenticated access or a stock-write bypass. Both queries retain organization scoping. No live exploit or production exposure was tested.

## Minimal remediation

`receiving.go` now denies every nonempty `session.branches` before pagination/filter validation/querying; `inventory.go` no longer registers the obsolete receipt GET. This restores the earlier fail-closed semantics, including denial for branch-restricted administrators, while keeping unrestricted tenant-owned line aggregation, document filters and unique pagination ordering unchanged. Branch-filtered receipt access requires a separate purchase/transfer visibility design; this patch does not infer such access.

## Actual verification

- Source RED `.local/verify/20261021T022826-cb9126d6`:2failed/1passed (duplicate route and missing denial). This is source wiring, not a runtime exploit reproduction.
- Source GREEN `20261021T022921-61af7d97`:6passed with inventory-read assertions; `verify_local.py command --name receipt-authority-source-green --timeout 30 -- node --test scripts/test_receipt_read_contract.mjs scripts/test_inventory_read_contract.mjs`.
- Final source/contract tests11passed: `node --test scripts/test_receipt_read_contract.mjs scripts/test_inventory_read_contract.mjs scripts/test_generate_contracts.mjs`; `node scripts/generate-contracts.mjs --check` current artifacts. Contract generation consistency does not establish response-schema correctness; see next issue below.
- Offline Go vet/build exit0 using repository cache and `GOPROXY=off`: `.local/verify/20261021T023112-38e24ca8` and `20261021T023113-49eb6d0a`; `verify_local.py command --name receipt-authority-final-vet --timeout 90 -- go -C services/api vet ./...`; analogous `receipt-authority-final-build -- go -C services/api build ./...`.
- `gofmt -d` on `receipt_read_authority_test.go`, `receiving_test.go`, `receiving.go`: no diff. Broader preexisting inventory formatting was not rewritten.
- New `TestReceiptReadsDenyBranchScopedMemberships` uses full API Handler for all five roles, query/filter variants and denial precedence, then unrestricted read. Existing `TestReceiptsListEndpoint` now checks actual persisted nested receipt quantities and restricted admin/branch-manager/viewer reads against populated history. These Go/PostgreSQL tests were added and vetted but NOT EXECUTED under the known Smart App Control block. The Ubuntu workflow automatically requires discovered application test names, but was not run.
- Independent read-only investigation confirmed the finding; final diff/source/test review found no remaining blockers within this patch. Reviewer ran no checks.

## Post-patch assessment and limitations

Evidence level: SOURCE + BUILD ONLY. Direct baseline source assertions fail, patched assertions pass; tenant query/filter/pagination preservation assertions pass. New runtime regressions remain unexecuted. Formal isolated commit-pinned post-patch campaign was NOT EXECUTED: no alternate Go executor, sandbox/security bypass, temporary commit/branch or remote CI was used. The working tree is preserved. Runtime exploits/root-cause variants, populated cross-branch/transfer/tenant regression acceptance and full race suite remain validation gaps. Do not report this as runtime-verified or production-ready.

Required external gate: explicit source-transfer/push/CI/service-container authorization plus configured `STOCKSENSE_CI_POSTGRES_PASSWORD`, or another approved execution environment. Secret values were not inspected. Live Cognito and production acceptance remain pending.

Next independent issue discovered: `generate-contracts.mjs` overwrites the earlier paginated Receipt operation and `GoodsReceiptItem` schema with nonpaged/LineItem definitions. Correct that contract drift separately before receipt-history UI expansion. No stock business mutation changed here.
