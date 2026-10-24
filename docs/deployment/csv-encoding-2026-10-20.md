# CSV byte-integrity checkpoint — October 20, 2026

## Scope and behavior

The browser previously used `File.text()`, whose replacement decoding could silently change malformed UTF-8 bytes in an otherwise accepted exact source identifier. The real component regression failed before the fix: no encoding alert appeared and the malformed file proceeded to mapping. This is a data-integrity defect, not an authorization bypass.

`parseSalesCSVBytes` now checks the original byte count and decodes using `TextDecoder("utf-8", { fatal: true })` before the existing CSV parser/review. `SalesImport` reads `File.arrayBuffer()` instead of lossy text. Existing file-size checks, tenant/read-sequence invalidation, exact reference resolution, explicit confirmation and unchanged Go persistence contract remain intact. No dependency, database, API or stock mutation change was added.

Tests cover invalid leading/continuation bytes, truncated sequences, overlong sequences, encoded surrogates, UTF-16 BOMs, original-byte size limits, UTF-8 BOMs, Thai text and legitimate literal U+FFFD. The component replaces an existing review with an invalid file, verifies no confirm/post is possible, then recovers using a valid file. Existing deferred-read/tenant-switch tests still run with byte reads.

## Verification

All commands ran from the repository root through `services/ai-worker/.venv/Scripts/python.exe scripts/verify_local.py command --name NAME --timeout SECONDS -- COMMAND` unless noted.

| Check | Actual result | Evidence |
| --- | --- | --- |
| RED component, `node node_modules/vitest/vitest.mjs run --root apps/web src/features/imports/sales-import.test.tsx -t 'malformed UTF-8'` | 1 failed, 20 skipped; exit 1 | `.local/verify/20261020T222808-1fbe7e21/` |
| Focused CSV/component tests | 49 passed / 2 files; exit 0 | `.local/verify/20261020T222907-76456b21/` |
| Full web unit suite, `node node_modules/vitest/vitest.mjs run --root apps/web` | 160 passed / 24 files; exit 0 | `.local/verify/20261020T222954-9b50b580/` |
| Production graph, `node --test scripts/test_web_bundle.mjs` | 3 passed; exit 0 | `.local/verify/20261020T222954-18b12486/` |
| `web-ui --spec login.spec.ts --spec sales-import.spec.ts --spec dashboard-bundle.spec.ts --timeout 60 --build-timeout 45 --ready-timeout 15` | Production build passed; 9 browser presentation tests passed, 1 real CSV test skipped; cleanup exit 0 | `.local/verify/20261020T222954-eeecf3d5/` |

From `apps/web`, direct TypeScript (`node ../../node_modules/typescript/bin/tsc -b --pretty false`) and full ESLint (`node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0`) completed without diagnostics. A separate attempted evidence-log read in that command used the wrong relative directory and failed; corrected root-level evidence reads supplied the results above.

The four real-Chromium import presentation cases reject malformed file bytes before any POST, then recover with BOM-prefixed Thai-containing source IDs preserved exactly through mapping, review and the intercepted confirmation request. Desktop/mobile UUID, desktop SKU and mobile barcode variants are covered. Those interceptions do not verify database persistence or real authenticated Go behavior.

Production entry remains 445.65 kB / 135.02 kB gzip. Import chunk is 14.01 kB / 5.33 kB gzip; no chunk-size advisory appeared. Artifact sizes are not runtime-performance measurements. Native Excel parsing, import lifecycle, fresh Go/PostgreSQL/race and real CSV browser acceptance remain pending. No phase is newly completed.
