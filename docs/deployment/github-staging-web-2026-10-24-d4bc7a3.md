# Staging frontend release d4bc7a3 — 2026-10-24

The user explicitly requested deployment after the TrueType publication fix was prepared. At execution, the fix and completed UI changes were already committed and pushed to `develop`; no new source commit or push was needed. A new manual workflow was dispatched with the exact source SHA, preserving all existing verification and publication gates.

- Source: `d4bc7a349929bda8d23140fe0a2c411af927b03e`.
- [GitHub run 40111546836](https://github.com/err0r4o4-dev/StockSense-NTT/actions/runs/40111546836): completed, **success**; both build and publication jobs passed.
- Staging: https://d2j4h8wckxlww0.cloudfront.net.
- Published index last modified: `2026-10-24T16:31:57Z` / `23:31:57` Bangkok.
- Completed CloudFront invalidation: `I9P58G3PHUEGOH3C63OWDXAAM8`.

## Verification

| Check | Actual result |
| --- | --- |
| Local `node --test scripts/test_deploy_staging_web.mjs` | 12 passed, one existing Windows symlink skip. |
| Local `npm.cmd run build` and AWS-free publisher preview | Passed; 22 objects including four TrueType fonts. Existing large-chunk warning remains. |
| GitHub publisher regression tests | 13/13 passed; no skips. |
| GitHub `npm test` | 1,330/1,330 passed in 77 files. |
| GitHub lint, typecheck, contracts check and build | All passed. |
| GitHub `node --test scripts/test_web_bundle.mjs` | 3/3 passed. |
| Publication result artifact | `status: verified`, exact approved source, 22 verified objects, successful SPA deep link, anonymous API denial and anonymous S3 denial. |
| Independent public verification | Downloaded this run's `staging-web-d4bc7a349929bda8d23140fe0a2c411af927b03e` artifact and ran the publisher with `--verify-only`; all 22 live object hashes, content types and cache headers match. SPA deep link passed; anonymous API returned 401 and direct S3 returned 403. |
| Independent index response | HTTP 200; `x-amz-meta-source-sha` equals the full approved source SHA. |

All four `fonts/noto-sans-thai-{400,500,600,700}.ttf` objects use `font/ttf` and `no-cache,max-age=0,must-revalidate`. The original `40108109696` inventory rejection is resolved in this actual release.

Ignored local evidence is under `.local/verify/staging-web-ttf/`: `artifact-40111546836/`, `result-40111546836/staging-web-result.json`, `live-40111546836.json`, `live-headers-40111546836.json` and `deploy-40111546836-watch.log`.

## Scope and remaining checks

This release publishes the frontend only. No signed-user browser or business acceptance was performed. The separate full-system CI browser failures and backend/worker delivery gates remain tracked in `TODO.md`.

GitHub emitted existing Node action runtime and Ubuntu runner migration notices, plus an ignored `allowed-account-ids` action-input warning. The publisher independently checks the exact STS account and CloudFront distribution/origin before S3 writes; those checks and publication passed. Action versions and workflow controls were not changed during this release.
