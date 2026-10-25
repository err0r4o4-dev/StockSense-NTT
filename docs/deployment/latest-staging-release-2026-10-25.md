# Latest staging release preparation — 2026-10-25

Requested source: `4ba0ca93faf5de44bd43b80a32511b93ae3219f9` on local `develop`. Source directories match the commit; the pre-existing TODO changes and `.playwright-cli/` are excluded. Remote `develop` and the live frontend remain at `9f834bdb60de5399171499d8d6d1ba14bbae9fec`. No commit, branch, push or cloud write was performed.

## Prepared destinations and scope

- AWS account `163362228763`, region `ap-southeast-1`.
- API ZIP bucket: `stocksensestagingfoundation-artifacts82dd59a1-qehbxpbtscw5`.
- Proposed immutable API key: `staging-releases/4ba0ca93faf5de44bd43b80a32511b93ae3219f9/local-20261025-2145/api/bootstrap.zip`.
- API target: `StockSenseStagingApplication`, Lambda `StockSenseStagingApplication-ApiFunction-lSiXvBtvdPP7`. Reuse the current template and previous parameter values except `ApiArtifactKey`/`ApiArtifactVersion`; inspect the change set before execution.
- Frontend bucket: `stocksensestagingfoundation-frontend23d93c55-te7b3dhs2qia`; CloudFront `E2QS545PZR8JG2` at https://d2j4h8wckxlww0.cloudfront.net.
- Publish the API before the matching frontend. This release does not require a new migration: migration files are unchanged from the prior remote revision. Preserve the running worker, existing infrastructure, auth settings, daily schedule and operational data. Do not run imports.

## Verification performed

Evidence: `.local/deploy-latest-20261025/`.

| Command | Result |
| --- | --- |
| `npm.cmd run lint` | PASS |
| `npm.cmd run typecheck` | PASS |
| `npm.cmd run build` | PASS; existing chunk-size advisory |
| `npm.cmd test -- --reporter=dot` | PASS: 1,546 tests, 106 files |
| `node scripts/generate-contracts.mjs --check` | PASS |
| `node --test scripts/test_deploy_staging_web.mjs scripts/test_web_bundle.mjs` | PASS: 15 passed, one intentional skip |
| `go test ./...` under `services/api` | PASS; initial run without integration database |
| `go vet ./...` under `services/api` | PASS |
| `go test -race ./... -count=1 -timeout=300s` through task-local `run_api_psql.py` | PASS against owned disposable PostgreSQL with all migrations and restricted runtime role; database shut down cleanly |
| `go build -trimpath -tags lambda.norpc -o <task>/bootstrap ./cmd/lambda` with `GOOS=linux GOARCH=arm64 CGO_ENABLED=0` | PASS; ELF architecture and executable ZIP entry checked |
| Controlled Chromium runner: `pagination-standard.spec.ts stock-alerts.spec.ts --workers=1 --global-timeout=120000` | PASS: 8/8; EN/TH and desktop/tablet/mobile; intercepted APIs; task-owned Vite cleanup passes |
| Frontend publisher preview with full source SHA | PASS; manifest saved as `web-preview.json` |

The first browser command using Playwright's npm-managed web server stalled during teardown; the controlled runner completed all eight cases and cleaned up its owned server. Plain `python` and `docker` are absent from PATH; the existing project Python and native disposable PostgreSQL were used. Signed Cognito business flows, full browser matrix and new live worker inference were not run.

API ZIP SHA-256: `323237c02ea505f5c38de0444ebd52a47d4f4fca1319f05cccaac21edf7363e4`. Expected Lambda checksum: `MjI3wC6lBfXDjeBETr1SpH1PT8oTGfBczKrCHt9zY+Q=`. The artifact is local only.

## Read-only staging observations

The public frontend responds HTTP 200 with source header `9f834bd`. GitHub run `40185926607` successfully built and published that source. The API is Active with successful last update and checksum `KQkDGkwVUowUt7I9jCTVs356yC6UB6J24i5jKJPYp9s=`. The worker has desired/running 1, pending 0 and completed rollout on task-definition revision 3. Both `stocksense-pre-retail-bulk-20261025` and `stocksense-staging-pre-9f834bd-20261025` snapshots are available. Do not restore an earlier snapshot over subsequent business imports merely to roll back API code.

Previous API artifact: key `staging-releases/9f834bdb60de5399171499d8d6d1ba14bbae9fec/40184594248-1/api/bootstrap.zip`, version `aMLoraMAjEapVC6CnttyjQdds6jyMVgZ`; runtime template and parameter identifiers are retained in task evidence. Recheck the rollback object's existence before uploading. Retain the prior frontend assets and versioned index.

## Deployment result

After explicit user confirmation, the API was uploaded and deployed through two reviewed change sets. The first package omitted `rds-ca-bundle.pem` and failed startup with `invalid database configuration`; it was not left running. The recovery package reused the exact CA bundle from the prior approved artifact and the latest `bootstrap`, then passed readiness. Final API Lambda checksum is `0/VkVstvimdzDbXTx9MkcWJVorVJDMdybRvqGENVHoU=`. The frontend publisher completed with CloudFront invalidation `IAA1V5OO0K5M72HWP9YZNZQ0T0`; 38 objects, SPA deep link, anonymous API denial and anonymous S3 denial passed. Live `index.html` source metadata matches `e2087fb724fdbac25c558df1c897ebe9862526b2`. Worker remains healthy, desired/running 1, task definition revision 3.

Signed Cognito business workflows were not run because no designated organization identity was supplied. No retail import or business data mutation occurred.

## Approval blocker (resolved)

Automatic approval review initially rejected the command that would upload the proprietary API ZIP and create an unexecuted change set. The user subsequently confirmed deployment of the latest source to the staging destinations above, after which the reviewed upload and change sets were executed.

Resume only after explicit user confirmation of this source and the staging destinations above. Then check artifact integrity, inspect and execute the API-only change set, verify API health/readiness and authentication denial, publish the prepared frontend through the existing publisher, and verify all delivered hashes, SPA routing and anonymous API/S3 denial. Do not infer deployment success from these local checks.
