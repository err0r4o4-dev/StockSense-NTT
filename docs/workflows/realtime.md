# Workspace live data

The workspace automatically refreshes authorized server reads when their revision changes. Routine table and reference-list refresh controls are suppressed inside the workspace, including before an organization is selected. This includes category choices, approved dispatch transfers, saved purchase orders and sales-import product references. Explicit error retry, permission recovery and conflict-detail reload remain available.

## Delivery

`GET /api/v1/realtime` uses the existing Cognito/BFF authentication and requires `X-Organization-ID`. JSON returns `{ "revision": "<hex64>", "scope": "<hex64>" }`. With `Accept: text/event-stream`, the native HTTP server emits `event: revision` with the same JSON every two seconds and renews the stream after twenty seconds. These are revision checks, rather than database push subscriptions; updates also depend on network and subsequent authorized reads.

The current Lambda HTTP adapter buffers responses and cannot stream. It returns 501 `stream_unavailable` for SSE; the client then checks JSON every five seconds and displays **Updates every 5 seconds**. It does not label this fallback as an SSE connection. Requests use cookies and the organization header, with no token or revision cursor in the URL.

Each stream frame revalidates the authenticated subject and current membership using short database transactions. A midstream denial emits only `event: access-denied` with `{ "status": 401 }` or `{ "status": 403 }`. HTTP or streamed denials stop automatic retries. Transient failures use exponential backoff up to thirty seconds. Scope probes have a separate ten-second timeout. Hidden tabs and offline workspaces stop their connection and resynchronize on return.

## Data and authorization

Migration `000018_realtime_revisions` adds tenant-scoped audience revisions with enabled and forced RLS. The outbox INSERT trigger advances revisions in the same transaction as the business mutation, audit and idempotency record. A rollback advances nothing; an idempotent replay does not insert another event. The trigger uses invoker privileges. The runtime role needs explicit SELECT, INSERT and UPDATE privileges on `realtime_audience_revisions`, supplied by the migration for existing roles and by `infra/local/runtime-role.sql` for bootstrap.

The API derives audiences from validated inputs and saved resource references: authorized branch UUIDs, shared `catalog`, administrator `administration`, and unrestricted-reader `all`. Branch-restricted readers never include `all`, so another branch's write cannot disclose its timing through their revision. Unknown mutation routes advance only `all`; future writers must explicitly classify their audiences in `realtime_audience.go`. Frames contain no business values, resource IDs, actor identities or event payloads. Existing authorized API reads remain authoritative for stock and money.

One workspace connection batches known organization query families. Local attempts, recovery records and denial quarantines are excluded. Open dialogs, drafts, pending mutations and retained attempts defer ordinary data replacement. Older pages display a new-data action and retain their offset and filters. Updates never replay a mutation.

A changed authorization scope immediately suspends and conceals route content before clearing active and inactive server caches. Suspension preserves mounted form state and closes native modal layout effects while checking `/me` and `/organizations`. The content resumes only after validating the same subject, current membership, organization choices and replacement reads. Denied content stays concealed; a 401 also invokes existing session cleanup. Draft retention is in memory only and does not survive logout, session replacement, reload, or a feature becoming unavailable under newly verified permissions.

## Release preparation

Apply migration 18 and verify restricted-role grants before releasing the API and web changes. Preserve existing Cognito, tenant and branch checks. The paired down migration removes revision state and its trigger; it is an operator action requiring the normal approval and recovery process. No deployment or operational migration was performed for this task.

Each connected native workspace samples authorization and revisions every two seconds; buffered delivery makes one check every five seconds. Assess connection and database load in the target environment before claiming production scale or end-to-end latency. No new paid infrastructure is provisioned.

## Local verification, 2026-10-25

| Check | Observed result |
| --- | --- |
| `npm test` | 1,400 passed in 89 files. New coverage includes framing, bounded chunked JSON, timeout/cancellation, tenant-source abort, burst coalescing, retained attempts, scope concealment, mounted forms, paging and refresh suppression before organization selection. |
| `npm run typecheck`, `npm run lint`, `npm run build` | Passed. Existing Vite chunk-size advisory remains (entry approximately 836 kB). |
| `node .local/verify/realtime/browser.cjs --grep 'all routes live'` | 128/128 Chromium route checks passed: all 32 navigation routes in EN/TH at 1440/390 px. Populated fixtures changed after a revision, active reads revalidated, action dialogs opened without routine refresh controls, and no unexpected writes or page errors. APIs are intercepted fixtures, not signed-session or database acceptance. |
| `npx playwright test e2e/realtime.spec.ts --workers=2 --reporter=line` | Eight Chromium tests passed using a task-owned Vite server on port 42893, `PLAYWRIGHT_SKIP_WEBSERVER=1` and its matching base URL. EN/TH at 1440/390 px verifies automatic product/category reads, absence of routine refresh controls, populated native dialog concealment/restoration, retained input and no horizontal document overflow. Further cases verify labelled polling/offline recovery and absent refresh controls in purchase orders, dispatch and import reference forms. APIs are intercepted fixtures, not signed-session acceptance. |
| PostgreSQL application regressions | 107 top-level tests passed using a new disposable PostgreSQL 16.15 cluster migrated through 18, real runtime provisioning and `.local/realtime-application.test.exe -test.v -test.timeout=180s`, run from `services/api/internal/application`. One opt-in live-worker test skipped because worker configuration was absent. Cluster gracefully stopped. |
| Other Go tests | Compiled database, Lambda adapter, server, inventory and purchasing test binaries passed from their package directories. The latest auth and e2e binaries were blocked by Windows Application Control (4551); the complete Go suite and race checks are not accepted as passing. Host controls were preserved. |
| Go static checks | `go vet ./...` and `go build ./...` passed with repository-local `GOCACHE`. |
| Contracts and bundle | `node scripts/generate-contracts.mjs --check`, `node --test scripts/test_web_bundle.mjs` (3/3), and `git diff --check` passed. |
| Independent review | Fixed the omitted `dispatch-transfers` query family. Browser regression caught and verified the mounted-form preservation fix. Follow-up review found no confirmed defect; its hanging-probe concern is covered by timeout/cancellation tests. |

Evidence is under `.local/verify/realtime/` and `.local/realtime-*.log`. Initial browser checks failed because scope concealment unmounted permission-gated inputs; the suspended boundary passes the regression. The follow-up refresh-control checks reproduced four missed routine buttons and the no-organization fallback before the fix; the final eight-test browser run and 1,400-test web suite pass. Focused follow-up logs use `.local/realtime-controls-*`. Initial database execution exposed a missing SQL parameter cast in the new test and the test executable's incorrect working directory; both were corrected before the final application regression passes. Initial Go test execution restrictions prevented a meaningful backend RED run; final PostgreSQL regressions provide GREEN evidence only. Real Cognito sessions, deployed Lambda fallback, multi-instance load and worker integration remain unverified.
