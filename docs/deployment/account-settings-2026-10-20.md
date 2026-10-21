# Account settings and session-cache checkpoint — October 20, 2026

Production remains **NOT READY**. No phase is newly complete. This is a read-only surface on the existing persisted `/me` endpoint plus a shared browser cache-boundary correction; it is not profile editing, membership administration, notifications or live identity certification.

## Scope

`/settings` is lazily loaded and appears in authenticated navigation. It shows the server-returned subject, active organization name/ID, stored role and literal branch UUID restrictions. It never infers email/name or treats an empty branch restriction as administrator authority. The Go API remains the authorization authority. Schema validation rejects unknown roles, inconsistent ID aliases, invalid IDs, duplicate organizations/branches, and more than 500 memberships or branch IDs. A missing matching membership hides all account details, not a fallback to a different organization. No backend/schema/OpenAPI mutation or new dependency was needed.

Loading, no selection, missing membership, safe error/403/401, retry and refresh states are explicit. Cached details disappear during fetch/error. Requests use cookies and cancellation without an organization header on `/me`; query/component identity uses the selected organization. Desktop/mobile intercepted tests confirm navigation, read-only behavior, denied-detail removal, retry, organization switching and no page-width overflow. A 390px screenshot with a long subject was inspected at `.local/verify/20261020T231759-59039af0/playwright-results/account-settings-read-only-881fd-des-denied-details-at-390px-chromium/account-settings-390.png`; this is not a full accessibility audit.

## Security finding and correction

Independent review identified **SS-WEB-SESSION-001**: a successful session refresh to a different subject did not clear organization-keyed account/operational caches. A previous user's subject, role and branch snapshot could remain visible after an identity replacement for the same organization. The actual SessionGate + Settings regression reproduced this locally; no production exploit was attempted.

SessionGate now detects a different validated nonempty subject while rendering, withholds the protected subtree before passive cleanup, clears selected/persisted organization, cancels/removes non-`me` queries and clears the mutation cache before the new identity renders. Malformed successful session payloads fail closed. Initial valid hydration and same-subject refresh preserve context. Backend signature, issuer, expiry, scopes, Cognito issuance, RBAC and tenant SQL are unchanged.

## Actual checks

- Route-before-implementation RED: **1 failed / 3 passed**, `.local/verify/20261020T230618-b3051da5/`; `/settings` incorrectly redirected to Dashboard. Focused implementation GREEN: **19 passed**, `.local/verify/20261020T230826-872127be/`.
- Pre-security-followup full web: **190 passed / 26 files**, `.local/verify/20261020T231017-0781390a/`.
- Initial browser attempt was correctly rejected before process startup because the reviewed spec was not allowlisted, exit 2, `.local/verify/20261020T231029-949678c3/`. A runner regression then reproduced this as **1 failed**, `.local/verify/20261020T231139-54df575a/`. Added only the explicit settings filename; unknown/real-only rejection, deadlines, proxy isolation and process cleanup remain enforced. Full runner suite: **24 passed**, `.local/verify/20261020T231225-18c4047c/`.
- Original subject-transition and malformed-success regressions: **4 failed / 1 passed**, `.local/verify/20261020T231442-e890bdab/`. The first patched attempt retained one failure because the test asserted before asynchronous query-observer notification; corrected it to wait for observation. With transition cleanup disabled again, the corrected original regression still failed, `.local/verify/20261020T231643-9f678fe9/`. Restored patch: **28 passed / 4 files**, `.local/verify/20261020T231702-eeb728ce/`.
- Final web: `services/ai-worker/.venv/Scripts/python.exe scripts/verify_local.py command --name settings-final-web --timeout 60 -- node node_modules/vitest/vitest.mjs run --root apps/web`: **196 passed / 26 files**, exit 0, `.local/verify/20261020T231741-a906c715/`. Includes same-subject preservation and whitespace-subject failure variants.
- Final production graph: bounded `node --test scripts/test_web_bundle.mjs`: **3 passed**, exit 0, `.local/verify/20261020T231753-5712b5ec/`; settings remains dynamically reachable outside the eager graph.
- Final browser: bounded `web-ui --spec login.spec.ts --spec account-settings.spec.ts --spec sales-import.spec.ts --spec dashboard-bundle.spec.ts --timeout 60 --build-timeout 45 --ready-timeout 15`: **11 presentation passed / 1 real CSV skipped**, build and cleanup exit 0, `.local/verify/20261020T231759-59039af0/`.
- From `apps/web`, `node ../../node_modules/typescript/bin/tsc -b --pretty false` and `node ../../node_modules/eslint/bin/eslint.js . --max-warnings=0`: exit 0 after the final source changes.
- Independent follow-up source review found no blocking issue in the session fix. Reviewer did not independently execute the test suite.

## Limits and pending verification

These browser cases intercept API fixtures. Existing real `/me` SQL was inspected, not newly exercised through signed-session Go/PostgreSQL acceptance. Fresh generated Go test executables remain blocked by Windows Smart App Control; Ubuntu/source transfer/CI/container authorization and secret provisioning are unconfirmed. No bypass, remote execution, deployment, package installation or paid service occurred.

Post-patch validation has local runtime reproduction, corrected-regression recheck, malformed/same-subject variants, full web regression and independent review. The dedicated post-patch-validation tool's isolated commit-pinned baseline/patched worktree campaign was **not executed**: this entire slice is uncommitted amid preserved user work, and no commit/worktree mutation was authorized. Do not describe this evidence as a complete formal security campaign or proof against every session race. Detection requires `/me` refresh; clearing client caches cannot revoke an already accepted server mutation. Live shared-cookie/account-switch behavior, browser cross-tab timing and real provider acceptance remain open.
