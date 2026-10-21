# Sales import reference checkpoint — October 20, 2026

## Delivered frontend scope

`apps/web/src/features/imports/product-references.ts` loads exact saved SKU/barcode references through existing tenant-authorized catalog APIs. The CSV workspace consumes the complete bounded index, displays original references and resolved UUIDs, and sends the unchanged real import request only after explicit confirmation. No placeholder business response, stock calculation, backend authorization change, migration or API schema change is introduced.

The loader validates each response's organization, IDs and page size; missing/ambiguous references, late-page errors/malformed data and the 10,000-record cap fail closed. It checks cancellation before requests and before publishing a response. UI tests cover pending/error/empty/retry states, refresh/mode invalidation, reference type changes during file reads, and two valid tenants with overlapping pending lookups. Full limitations, including non-atomic catalog snapshots, are in `docs/workflows/sales-import.md`.

## Test-first and independent review

- New loader tests failed before the module existed; new UI selection tests failed before integration.
- A pending-file/type-switch regression then failed (1 failed / 18 passed) before replacing the captured reference mode with the current selection: `.local/verify/20261020T220029-25beaad9/` RED; `.local/verify/20261020T220112-56d5fed2/` GREEN (26 focused tests).
- Original-code visibility checks failed before adding source codes beside UUIDs in review. The corresponding focused checks then passed.
- Independent read-only review found no residual correctness/authorization/partial-index defect. Its boundary suggestions are covered by later tests: failed/malformed late pages, successful exactly-10,000 terminal paging, final-response cancellation and two valid organization UUID lookups. Final focused tests: 31 passed / 2 files, exit 0 (`.local/verify/20261020T220655-ffa6f26c/`).

## Final verification

Commands from root, with bounded runner invocations using `services/ai-worker/.venv/Scripts/python.exe`:

| Check | Result | Evidence |
| --- | --- | --- |
| `node node_modules/vitest/vitest.mjs run --root apps/web` (45s bound) | 151 passed / 24 files; exit 0 | `.local/verify/20261020T220854-502b42d0/` |
| `python scripts/verify_local.py web-ui --spec login.spec.ts --spec sales-import.spec.ts --spec dashboard-bundle.spec.ts --timeout 60 --build-timeout 45 --ready-timeout 15` | Production build; 9 intercepted presentation tests passed, 1 real CSV test skipped; owned Vite cleanup; exit 0 | `.local/verify/20261020T220904-4bde1038/` |
| Under `apps/web`: direct `node ../../node_modules/typescript/bin/tsc -b --pretty false` and `node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0` | Both exit 0 | Local commands |
| `node --test scripts/test_web_bundle.mjs` (30s bound) | 3 passed; exit 0 | `.local/verify/20261020T220413-19ecead4/` |
| `python -m unittest discover -s scripts -p test_verify_local.py` (30s bound) | 23 passed; exit 0 | `.local/verify/20261020T220512-791f646c/` |
| `node scripts/generate-contracts.mjs --check`; `node --test scripts/test_generate_contracts.mjs` | Current generated artifacts; 5 passed; exit 0 | Local commands |

Desktop SKU and mobile barcode screenshots were inspected from `.local/verify/20261020T220447-c8feb954/playwright-results/`; the browser asserts no document-level horizontal overflow. Review tables scroll horizontally on narrow screens. This is not a full accessibility audit. The final entry remains 445.65 kB / 135.02 kB gzip; the import feature chunk is now 13.71 kB / 5.22 kB gzip.

The prepared real signed-session/PostgreSQL test exercises UUID imports, conflict/duplicate behavior and SKU/barcode duplicate replays, then verifies stock/ledger invariance and stored observations. It remains explicitly skipped under the known Go executable host-policy gate. This checkpoint is frontend/API wiring and presentation evidence, not actual backend persistence or authorization acceptance. No Go retry, remote source transfer, push, CI dispatch, service container, secret read or deployment occurred. Phase 5 remains IN_PROGRESS; native Excel/import lifecycle and backend execution remain open.

A later browser-only rerun also verifies successful presentation-level sign-out while a route module remains failed, not merely an enabled sign-out button: `.local/verify/20261020T221359-4276f4fe/`, 9 passed / 1 real CSV skipped, build/cleanup exit 0. Its intercepted logout does not establish real BFF revocation or live-provider behavior.
