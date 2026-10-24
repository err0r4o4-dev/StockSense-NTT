# Audit browsing checkpoint — October 20, 2026

Production remains **NOT READY**. No phase newly completed; real signed-session authorization/PostgreSQL acceptance and broader reporting/operations remain pending.

## Implemented boundary

The dedicated lazy `/audit` module replaces the generic first-page-only list without loading purchase/transfer workflow code. It reuses unchanged administrator-authorized tenant-scoped `GET /audit`; no backend, database, event-writing or contract changes. Existing Go `resource_id` values are saved request paths and are displayed literally, not turned into inferred record links. No before/after values, reasons, stock effects, actor profiles, completeness totals, exports or mutations are invented.

The UI requests 21 rows, shows 20 and uses the sentinel for older paging. Queries are tenant/offset-keyed with abort signals and keyed component reset. Full response validation rejects malformed, oversized, duplicate-ID or foreign-tenant pages. Loading/error/403 hide cached rows. Retry stays on the current page; refresh fetches latest offset zero even when cached under the production 20-second stale time. Empty older pages retain a newer-page action. The source stops at server offset 100,000 to avoid the server's out-of-range reset to zero. Concurrent writes can shift offset pages; the UI explicitly does not claim a stable snapshot or complete export.

## Actual verification

- Existing route coupling RED: **1 failed**, four unselected tests skipped, `.local/verify/20261020T232306-9c8aab1c/`. Dedicated Audit routing was absent and the route tried to load the intentionally failed workflow fixture.
- Initial focused GREEN: **17 passed / 2 files**, `.local/verify/20261020T232358-c754786a/`.
- Explicit browser allowlist regression RED: **1 failed**, `.local/verify/20261020T232513-664b6a2a/`; only after review was `audit-trail.spec.ts` added. Full runner suite then **25 passed**, `.local/verify/20261020T232532-aa17e23e/`. Real-only/unknown-file rejection, environment isolation, bounded deadlines and owned-process cleanup remain enforced.
- Independent source review found no blockers. Added its suggested deferred cached-first-page refresh and organization switch after older paging tests, using production `staleTime: 20_000`. Final full web: **211 passed / 27 files**, exit 0, `.local/verify/20261020T232640-0186c177/`, via `services/ai-worker/.venv/Scripts/python.exe scripts/verify_local.py command --name audit-reviewed-web --timeout 60 -- node node_modules/vitest/vitest.mjs run --root apps/web`.
- Production graph: **3 passed**, exit 0, `.local/verify/20261020T232650-f3f2022d/`, bounded `node --test scripts/test_web_bundle.mjs`; audit remains dynamically reachable outside the eager graph.
- Browser: bounded `web-ui --spec audit-trail.spec.ts --spec login.spec.ts --spec account-settings.spec.ts --spec sales-import.spec.ts --spec dashboard-bundle.spec.ts --timeout 60 --build-timeout 45 --ready-timeout 15`: **13 presentation passed / 1 real CSV skipped**, build and cleanup exit 0, `.local/verify/20261020T232536-59044043/`. Audit desktop/mobile cases verify sent limit/offset/tenant header, older/newer pages, forbidden cached-event removal and retry, no writes, no page-width overflow and mobile keyboard horizontal scroll.
- Inspected mobile image: `.local/verify/20261020T232536-59044043/playwright-results/audit-trail-saved-audit-pr-691a7-s-forbidden-events-at-390px-chromium/audit-trail-390.png`. The long table stays inside its horizontal scroll region. This is not a complete accessibility audit.
- `node ../../node_modules/typescript/bin/tsc -b --pretty false` and `node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0`, from `apps/web`: exit 0 after the final test changes. No production source changed after the passing browser build.

## Remaining limits

Browser data is explicitly intercepted fixture data. Go authorizes `/audit` as admin and filters the organization in source, but no fresh signed-session/PostgreSQL audit read was run. Windows Smart App Control still blocks generated Go test binaries. No bypass, source push, remote CI, container, deployment or paid action occurred. The maximum-offset guard was source-reviewed but not exercised by traversing 5,000 UI pages. Offset browsing cannot certify completeness under concurrent writes; do not substitute these results for recovery, regulatory audit, real authentication or full reporting acceptance.
