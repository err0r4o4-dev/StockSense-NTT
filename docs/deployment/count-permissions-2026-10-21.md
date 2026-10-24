# Count permission snapshot follow-up — October 21, 2026

Production remains **NOT READY**; no phase newly complete. This is frontend defense in depth, not a replacement for server authorization or evidence of a backend authorization bypass.

## Finding and change

Count controls accepted cached successful membership during fetching/paused states and chose the first duplicate membership. Queued create/apply/cancel callbacks used rendered state rather than current query-cache authority. These stale controls could send requests that the Go API still independently authorizes or denies.

`inventory-counts.tsx` now requires successful, idle, validated membership to display mutation controls and independently repeats the check inside each mutation function before the request. Invalid or duplicate UUID identities, missing/unknown/non-string roles, malformed items and oversized snapshots fail closed. Existing query errors also hide controls despite cached data. The existing adjustment validator moved to feature-local `inventory-access.ts`, used by both inventory write surfaces; its role allowlist and validation semantics are preserved. No API/RLS/session/token/branch checks changed, and no browser role check is treated as authoritative.

## Actual verification

- RED `.local/verify/20261021T004130-ddddc320/`: focused count tests6 failed /21 passed. Failing variants covered fetching, paused, duplicate memberships and queued create/apply/cancel after role downgrade.
- GREEN `.local/verify/20261021T004235-dd68d873/`: count and adjustment tests61 passed after the fix.
- Final `.local/verify/20261021T004449-d496b70a/`: `verify_local.py command --name count-permissions-final-web --timeout 85 -- node node_modules/vitest/vitest.mjs run --root apps/web` passed312 /30files after malformed/error variants were added.
- Browser `.local/verify/20261021T004449-5767b632/`: six reviewed presentation specs passed17 /1 real CSV skipped; build/cleanup exit0. These browser fixtures cover viewer write concealment and operator count/adjustment interactions, not real revocation, paused membership, persistence or branch authority. Those new variants are component-tested.
- TypeScript `node ../../node_modules/typescript/bin/tsc -b --pretty false` and ESLint `node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0` from `apps/web` exited0.
- Independent read-only follow-up review found no blockers; reviewer ran no tests. Because adjustment source is untracked, Git cannot prove extraction against an earlier committed baseline. Main retained the earlier workspace context and reran adjustment regressions. No formal isolated commit-pinned post-patch campaign was executed.

## Remaining limits

Checks do not establish immediate revocation outside a fetched membership snapshot, authorize a branch, cancel an already accepted write or prove Go/PostgreSQL behavior. Smart App Control still blocks newly generated Go test executables; none were retried or bypassed. Remote source transfer/CI execution/service containers and CI-secret provisioning remain unconfirmed. Real signed-session backend/browser reacceptance, reliable count retry reconciliation, validated paginated count history and production recovery/load remain open. No push, deployment or external service activation occurred.
