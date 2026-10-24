# Staging Application deployment and smoke checks — 2026-10-24

After the user explicitly approved execution and costs in the conversation, `StockSenseStagingApplication` deployed successfully to account `163362228763`, region `ap-southeast-1`. CloudFormation reached `CREATE_COMPLETE` at **09:22:55 UTC / 16:22:55 Bangkok**. This closes the Application deployment and anonymous health/auth-denial gate, not production or signed-user workflow acceptance.

Frontend: https://d2j4h8wckxlww0.cloudfront.net. API: https://ylza85a2pl.execute-api.ap-southeast-1.amazonaws.com/healthz.

## Deployment scope and result

- Effective Lambda concurrency remains 1000. API reserved concurrency remains 2; no limits were weakened.
- Final check at 09:26:12 UTC / 16:26:12 Bangkok: one Lambda function, total concurrency 1000, unreserved 998; the temporary probe is stopped and only the intended steady worker is running.
- Deployed only Application from the reviewed frozen CDK assembly using `--exclusively`. Foundation and Bootstrap stack IDs, statuses and update timestamps are unchanged. Both historical retained log groups still exist.
- New Application stack ID ends `ba866650-cf8b-11f1-91fc-06ffd9c473d9`; all 25 resources report `CREATE_COMPLETE`.
- Lambda `StockSenseStagingApplication-ApiFunction-lSiXvBtvdPP7` is `Active` with successful update status, Linux arm64, `provided.al2023`, 1024 MiB, 29-second timeout and production configuration. Its code checksum matches the reviewed ZIP SHA-256 `0808db42a961d18cbfc1c7e2f540f1cbce088afe47f1d03ae59d45c4b16c0c11`, S3 version `t9osdxOy92JXNoU9BmB45261kGdgClx2`.
- Worker service has desired/running count 1, pending 0, completed rollout and a `HEALTHY` task; public IP is disabled. It uses approved index digest `sha256:95035156dbeaf7d488fe4b3f84d53d62e94feae0109795349ad757c9ac0b7559` and task-definition revision 2.
- Three CloudWatch alarms exist and report `OK` at the recorded check. They have no notification actions; notifications/budgets were not enabled.
- Existing frontend files were verified against the published manifest. Current local UI changes were not built or published by this task.

## Actual commands and checks

| Command/check | Outcome |
| --- | --- |
| `aws sts get-caller-identity` and `aws lambda get-account-settings`, with `--profile CodeEnd --region ap-southeast-1` | PASS: intended account; total/unreserved concurrency 1000 before deployment. |
| `npm.cmd run cdk --workspace @stocksense/infra -- diff StockSenseStagingApplication --app ../../.local/staging/recovery-cdk-20261024 --profile CodeEnd --region ap-southeast-1 --no-change-set` | PASS: intended Application additions only; Foundation unchanged. |
| Frozen template SHA-256 and immutable ZIP/ECR/RDS preflight | PASS: template SHA-256 `4ad0a82aa66cc2c5af44cce68c2666ea55e2ff1e6aefea7930920a9643889b18`; artifact checksum/version match; private RDS available; approved worker scan disposition unchanged. |
| `.local/staging/deploy-application-recovery-20261024.ps1` | Exit 0. Runs `cdk deploy StockSenseStagingApplication --app ../../.local/staging/recovery-cdk-20261024 --exclusively --profile CodeEnd --region ap-southeast-1` with the reviewed private parameter file, immutable artifacts and approval already supplied. Uses ordinary CloudFormation deployment and rollback behavior. |
| `node .local/staging/verify-application-approved-20261024.cjs` | Exit 0: stack/resource stabilization, Lambda checksum/configuration/cap, worker health, 3 alarms, unchanged dependency stacks and historical log retention. Reads only selected non-secret Lambda configuration fields. |
| `node .local/staging/verify-frontend-approved-20261024.mjs` | Exit 0, **18/18**: all 15 published objects match hash/size/type/cache; SPA deep link, HTTP-to-HTTPS redirect and anonymous S3 denial pass. |
| `node .local/staging/smoke-api-approved-20261024.mjs` | Exit 0, **13/13**: API health/headers; direct and CloudFront 401 for missing session, invalid bearer and unknown cookie; fallback JWT denial; both login redirects use Cognito/S256 PKCE and secure HttpOnly SameSite state cookies; both callbacks without state return 400; hosted sign-in returns 200. |
| `aws lambda invoke --function-name StockSenseStagingApplication-ApiFunction-lSiXvBtvdPP7 --payload fileb://.local/staging/lambda-readyz-approved-20261024.json --invocation-type RequestResponse --profile CodeEnd --region ap-southeast-1 .local/staging/lambda-readyz-approved-response-20261024.json` | Exit 0: Lambda readiness handler returns HTTP 200, database ping `ok`, `authentication_configured=true`. This IAM-authorized invocation does not add an HTTP route or establish signed-user acceptance. |
| `node .local/staging/start-worker-probe-approved-20261024.cjs`, then ECS status and CloudWatch log inspection | One private probe task exited **0** and is **STOPPED**. Four assertions pass: worker health 200 via private DNS/API security group, missing token 401, invalid token 401, injected token with empty payload 400. |
| Post-deployment CDK diff using the same frozen assembly and `--no-change-set` | Exit 0: no differences in Application or Foundation. Scoped `git diff --check` for task documentation/TODO also passes. |

Probe task `134c113bec8b46249f4783a12037e929` used the existing worker task definition with a read-only Python HTTP probe, 0.25 vCPU / 0.5 GiB, API security group, private subnets and no public IP or database credentials. ECS injected the existing token; no token value was read, printed or persisted by the operator. It ran from 09:23:36 to 09:24:01 UTC. The probe validates the network/auth boundary from a task using the API security group, not an actual signed forecast request from Lambda.

## Limits and remaining gates

- No designated Cognito identity was used. Fresh signed login/callback, persistent session/reload/refresh/logout and tenant/branch/role/receipt/idempotency/forecast workflows remain unrun on staging.
- No stock or business data was written; no synthetic records or model inference were requested. A database ping and anonymous denial do not accept transactional workflows.
- Worker HIGH findings remain `CVE-2026-19499`, `CVE-2026-5435`, `CVE-2026-85091`. The Linux amd64 child scan completed on 2026-10-23 with HIGH=3, MEDIUM=9, LOW=3 and no CRITICAL findings. This task reused the disclosed staging candidate; it did not remediate CVEs or refresh vulnerability intelligence.
- This deployment uses the previously reviewed immutable artifacts, not a rebuild of current working-tree features. Local source suites were not rerun because no production source changed; prior source results retain their original scope. Current frontend work and the latest local worker adapter are not established as deployed features by this run.
- GitHub deployment automation, production deployment, notification recipients and Bedrock destination-region policy remain separate work. No Git commit, branch or push was performed.
- The running worker restores the intended billable staging footprint. The existing estimate is $120–140/month before tax and usage variation, not an actual invoice or spending cap. The one-off probe adds brief task usage. See [cost assumptions](staging-costs-2026-10-23.md).

Ignored evidence under `.local/staging/`: `application-approved-preflight-20261024.json`, `application-approved-diff-20261024.txt`, `application-recovery-20261024.stdout.log`, `application-recovery-20261024.stderr.log`, `application-recovery-exit-20261024.txt`, `application-recovery-outputs-20261024.json`, `application-approved-state-20261024.json`, `application-approved-final-20261024.json`, `application-postdeploy-diff-20261024.txt`, `frontend-approved-verification-20261024.json`, `api-approved-smoke-20261024.json`, `lambda-readyz-approved-response-20261024.json` and `worker-probe-approved-{start,result}-20261024.json`. Historical failed-stack evidence remains separate and preserved.
