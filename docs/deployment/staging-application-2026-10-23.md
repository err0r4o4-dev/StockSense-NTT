# AWS staging Application attempt and frontend — 2026-10-23

The user explicitly authorized deploying Application and frontend while accepting the worker image's three HIGH findings for this staging attempt. Deployment used profile `CodeEnd`, account `163362228763`, region `ap-southeast-1`; the existing Cognito issuer/client remain in `us-east-1`. The earlier authorization blocker is resolved. The current blocker is an AWS Lambda account quota, not deployment permission.

## Current outcome

- Foundation remains `CREATE_COMPLETE`; the fresh CDK diff showed no changes to it. Bootstrap remains the previously verified revision 3 checkpoint.
- Application creation failed at `ApiFunction` and reached `ROLLBACK_COMPLETE` at 2026-10-23 10:43:25 UTC (17:43:25 Bangkok). No Lambda function or running ECS task remains at the latest check. No manual deletion or cleanup of retained resources was performed.
- Worker task `8d53797ac4c949928eda169b0fdc75cb` reached `RUNNING`/`HEALTHY` with the approved digest before rollback. This establishes container health only, not API-to-worker integration or forecasting acceptance.
- Frontend is published at https://d2j4h8wckxlww0.cloudfront.net. All 15 files match the reviewed local build; static verification passed 18/18 including SPA deep link, HTTPS redirect and private S3 origin.
- API health, auth and application routes return 404 after rollback. Login and application workflows are unavailable. This is a frontend preview, not an accepted working staging application.

## Root cause and quota request

CloudFormation reported:

```text
Specified ReservedConcurrentExecutions for function decreases account's
UnreservedConcurrentExecution below its minimum value of [10].
```

`aws lambda get-account-settings --profile CodeEnd --region ap-southeast-1` returned total concurrency 10, unreserved concurrency 10 and zero functions. The reviewed function reserves 2. That cannot coexist with AWS's enforced unreserved minimum of 10.

A minimal request was attempted:

```powershell
aws service-quotas request-service-quota-increase --service-code lambda --quota-code L-B99A9384 --desired-value 12 --profile CodeEnd --region ap-southeast-1
```

AWS rejected it with `IllegalArgumentException`: `You must provide a quota value greater than the default quota value of 1000.0`. The applied account value is still 10. Quota request history is empty; **there is no pending increase request**. No larger arbitrary quota request or support message was sent. Reserved concurrency remains 2 in source; no authentication, database/network limit or other function reservation was changed.

The account administrator must resolve this reduced regional quota through [Lambda Service Quotas](https://ap-southeast-1.console.aws.amazon.com/servicequotas/home/services/lambda/quotas/L-B99A9384) or [AWS Support](https://support.console.aws.amazon.com/support/home#/case/create). Request restoration of the normal regional Lambda concurrency allowance, sufficient for a function reservation of 2 while preserving AWS's required unreserved minimum. Service Quotas' published default is not evidence of this account's applied limit. See [Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html) and [reserved concurrency](https://docs.aws.amazon.com/lambda/latest/dg/configuration-concurrency.html).

## Frontend publication and verification

The existing reviewed `apps/web/dist` build was reused; source timestamps precede the build and the working tree was clean before this attempt. No frontend source/configuration change was needed.

- Bucket: `stocksensestagingfoundation-frontend23d93c55-te7b3dhs2qia`, private behind CloudFront OAC.
- JavaScript/CSS assets uploaded first with explicit content types and `public,max-age=31536000,immutable`; `index.html` uploaded last with `no-cache,max-age=0,must-revalidate`. SSE-S3 remained enabled. No old object was deleted.
- Index version: `hEhU0ZmS4pfZkaMGQaNUO_ziE6tkuzpH`.
- Index SHA-256: `0bc2a8fed5268bb8c6131a8fb7845c507ad1f92148629d0343224993ee9a1b71`.
- Distribution: `E2QS545PZR8JG2`; invalidation `I9UDAE0LLGWBXUCMK8BQ2Y72PK` is `Completed`.

Actual commands/outcomes:

| Check | Outcome |
| --- | --- |
| `npm run cdk --workspace @stocksense/infra -- diff StockSenseStagingApplication -c deployment=staging --profile CodeEnd --region ap-southeast-1 --no-change-set` with dedicated output directory | Exit 0; only new Application resources, Foundation unchanged |
| CDK Application deploy with reviewed private parameters and immutable ZIP version/image digest | Failed on Lambda quota; automatic rollback |
| `node .local/staging/smoke-public.mjs` | Exit 1; 5 static checks passed, 11 backend/auth-chain checks failed or could not establish their prerequisites because routes return 404 |
| `node .local/staging/verify-frontend.mjs` | Exit 0; 18/18 static-delivery checks passed, including hashes/sizes/types/cache for all 15 objects |
| Temporary worker network/token probe | Did not run its assertions: initialization failed after rollback removed the execution role's secret-read policy. Task is STOPPED. No token-enforcement or network-path pass is claimed |

The temporary probe task was `78e6ddac9b4845aa9d96280f7dfe56ee`. It had no public IP or database credentials. Its intended checks were private DNS/health, missing/invalid-token rejection and authenticated invalid-input rejection; none establishes actual forecasting. No application/user/stock records or synthetic fixtures were inserted.

## Remaining gates and recovery

1. Resolve the applied Lambda account quota; verify the effective value and free unreserved capacity again. Keep the function cap of 2.
2. Application rollback is complete; inspect retained resources and preserve failure evidence. A `ROLLBACK_COMPLETE` stack cannot simply be updated; review recovery of this failed Application stack before retry. Do not delete Foundation, Bootstrap, retained logs/data or shared resources.
3. Reuse the reviewed private Application parameter file and immutable artifacts; re-diff and deploy. Confirm Lambda, routes, worker and alarms stabilize.
4. Re-run public API/auth checks and the worker probe only after the Application execution policy/service are stable. Frontend need not be uploaded again unless its build changes.
5. Use a designated Cognito identity/manual login for signed-session, tenant/branch/role, receipt/idempotency/stock and actual forecast acceptance. No existing user's session was used. Browser/signed workflow acceptance remains unrun; production readiness and prior P0 gates remain open.

Worker HIGH findings remain `CVE-2026-19499`, `CVE-2026-5435` (glibc) and `CVE-2026-85091` (zlib). Approved digest remains `sha256:95035156dbeaf7d488fe4b3f84d53d62e94feae0109795349ad757c9ac0b7559`; acceptance for this attempt is not remediation. Baseline costs remain about $71/month equivalent before usage while Application is absent; complete intended staging is estimated at $120–140/month before tax, not an actual bill. See [cost assumptions](staging-costs-2026-10-23.md).

Ignored local evidence is under `.local/staging/`: `application-diff-approved.txt`, deployment stdout/stderr, `application-failed-events.json`, `application-current-state.json`, `lambda-concurrency-quota-current.json`, `worker-network-smoke-result.json`, `frontend-deployed-manifest.json`, `frontend-index-object.json`, `frontend-invalidation.json`, `public-smoke-results.json` and `frontend-verification.json`. These records contain status/identifiers and no complete secrets, cookies or token values.
