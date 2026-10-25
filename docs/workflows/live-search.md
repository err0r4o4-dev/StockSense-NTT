# Live search

Phase one extends the existing inventory search behavior to `/catalog/products`, `/catalog/suppliers`, `/catalog/supplier-terms`, `/locations/storage`, `/inventory/movements` and `/inventory/count-history`.

Text search applies after 350 ms without another edit. Enter applies immediately; committed dropdown choices apply immediately. Clear and unmount cancel pending timers. IME composition waits for the completed word. History pages have dropdown filters only. Selected suppliers and unsaved terms/location drafts survive search; filtering never submits a mutation.

The shared `useLiveSearch` hook owns timing only. Features retain validation, pagination resets, tenant query keys, cancellation signals and server search semantics. Product searches preserve spaces and SQL wildcard behavior; supplier/location search remains trimmed with a 200 Unicode code-point limit. Search inside reference dropdowns still covers loaded choices; server-search expansion and new API filters are outside phase one.

## Local verification

- Test-first baseline: 134 affected tests passed; new automatic-search cases failed before implementation.
- `npm test`: 1,454 tests passed across 97 files.
- `npm run lint`: passed with zero warnings.
- `npm run typecheck --workspace @stocksense/web`: passed after adding the browser spec.
- `npm run build`: passed; existing main-bundle size advisory remains.
- `node .local/verify/live-search-phase-one/run.cjs`: Chromium 24/24 passed (six routes × EN/TH × desktop/mobile). Thai product screenshots were visually inspected at both widths. Task-scoped `git diff --check` passed.
- Hook regressions verify 349/350 ms timing, latest callback, Enter, clear/unmount cancellation and IME composition. Feature regressions cover pagination, immediate filters and retained drafts.

Browser evidence is recorded under `.local/verify/live-search-phase-one/`. `apps/web/e2e/live-search-phase-one.spec.ts` covers six routes in EN/TH at 1440/390 px with intercepted APIs. It checks request timing, committed dropdowns, Enter, clear, focus, no automatic writes, page errors and horizontal overflow. Initial browser failures came from assuming the native location-kind select used the shared popup, then assuming Playwright's `selectOption` focused it; the test now focuses that native control explicitly.

These checks do not verify real Cognito sessions, PostgreSQL or production load. No deployment or database changes were performed.
