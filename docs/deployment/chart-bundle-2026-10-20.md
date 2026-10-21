# Optional dashboard chart checkpoint — October 20, 2026

Scope: frontend delivery and accessible presentation only. The dashboard consumes the existing organization-keyed API response. It does not invent historical sales, derive inventory metrics, change backend contracts or establish backend acceptance.

## Implementation

- `apps/web/src/features/dashboard/sales-trend.tsx` loads the chart only for nonempty server observations. Suspense announces loading; a local error boundary preserves the raw observations if the optional module fails.
- `sales-trend-chart.tsx` owns the Recharts dependency. Native keyboard-operable disclosure exposes the server observations in a table, with explicit thousandths labeling.
- Pending-import tests replace observations before module resolution and ensure only current props render. Empty subsequent history removes the entire panel. No observations are retained in chart state.
- `scripts/test_web_bundle.mjs` builds the real production graph in memory: static entry dependencies exclude both Recharts and the chart module; dynamic dependencies still reach the working chart and its library. Browser tests separately verify no module request for empty history, actual module loading, keyboard disclosure and failed-module fallback.

## Measured artifacts

The CSV checkpoint's production entry was 882.44 kB (252.97 kB gzip). After extracting the chart, Vite emits a 507.25 kB entry (148.88 kB gzip) and an optional 375.73 kB chart chunk (104.18 kB gzip). CSS is 13.20 kB. The entry still triggers Vite's 500 kB advisory; further route isolation remains open. This is an artifact-size and module-loading measurement, not measured Core Web Vitals, latency, user speed or business impact.

## Actual verification

From the repository root unless stated otherwise:

| Command | Result | Evidence |
| --- | --- | --- |
| `node --test scripts/test_web_bundle.mjs` (bounded runner, 30s) | 2 passed; exit 0 | `.local/verify/20261020T213906-5f22a161/` |
| `node node_modules/vitest/vitest.mjs run --root apps/web` (bounded runner, 45s) | 129 passed / 22 files; exit 0 | `.local/verify/20261020T213911-44574565/` |
| `python scripts/verify_local.py web-ui --spec login.spec.ts --spec sales-import.spec.ts --spec dashboard-bundle.spec.ts --timeout 45 --build-timeout 45 --ready-timeout 15` | Production build passed; 6 presentation tests passed, 1 real CSV test skipped; owned Vite cleanup passed; exit 0 | `.local/verify/20261020T213918-8eafe979/` |
| Under `apps/web`: `node ../../node_modules/typescript/bin/tsc -b --pretty false` | exit 0 | Local command |
| Under `apps/web`: `node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0` | exit 0 | Local command |
| `python -m unittest discover -s scripts -p test_verify_local.py` | 23 passed; exit 0 | `.local/verify/20261020T213348-45d22a96/` |

Python runner invocations use `services/ai-worker/.venv/Scripts/python.exe`. Independent read-only review found no blocking chart defects; its production-graph, pending-observation and keyboard coverage suggestions are now covered by the checks above. No Go test executable was retried, no security control bypassed, no source transferred, no CI dispatched and no deployment performed. All backend/external gates remain as recorded in `TODO.md`.
