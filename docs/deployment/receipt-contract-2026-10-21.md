# Receipt contract regeneration correction — 2026-10-21

Status: contract correction COMPLETED_LOCAL; real receipt runtime acceptance EXTERNAL_VERIFICATION_PENDING. No phase completion or production-readiness claim.

`packages/contracts/openapi.json` now defines the actual tenant receipt list operation explicitly: limit/offset/document filters, required nullable next_offset, Receipt resources, and403 for nonempty branch scope. Existing authoritative Receipt/GoodsReceiptItem schemas remain unchanged. Three generator assignments had overwritten this newer contract with nonpaged output and creation LineItem quantities; removing these assignments preserves the authoritative definitions. Generated Swagger JSON/YAML now retain accepted/rejected persisted receipt lines instead of quantity_milli creation lines.

## Evidence

- RED `.local/verify/20261021T023322-d35e24be`:2failed/5passed; `verify_local.py command --name receipt-contract-red --timeout 30 -- node --test scripts/test_generate_contracts.mjs`. Missing next_offset and wrong nested-line reference reproduced.
- GREEN: `verify_local.py command --name receipt-contract-green --timeout 30 -- node --test scripts/test_generate_contracts.mjs scripts/test_receipt_read_contract.mjs scripts/test_inventory_read_contract.mjs`;13passed. Final direct rerun13passed.
- `node scripts/generate-contracts.mjs`: generated both artifacts; `node scripts/generate-contracts.mjs --check`: current artifacts and source-route coverage. Initial PowerShell wildcard matcher errored; corrected literal string matching selected only the intended three generator lines before patches/generation. No source was modified by the failed matcher.
- Semantic delta check against HEAD found only Receipt nested-line reference and receipt operation source/generated fields changed. Independent read-only contract/source/generated review found no blockers; reviewer ran no checks.

No web/worker/Go business logic changed in this contract slice. Runtime Go/PostgreSQL/race receipt authority and response validation remain unexecuted under the known host-policy block. No CI, source transfer, push, deployment, secret read or security bypass. See `receipt-authority-2026-10-21.md` for critical security reacceptance gaps. Next authorized work: replace incomplete receipt-history presentation with validated paginated complete-line inspection using this existing API, without broadening branch access or computing stock.
