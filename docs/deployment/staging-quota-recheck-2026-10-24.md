# Staging Lambda quota and Application recovery — 2026-10-24

After the user renewed `CodeEnd` SSO, account `163362228763` and effective Lambda concurrency **1000** were verified in `ap-southeast-1`. The quota blocker is resolved. The initial deployment launch was rejected by automatic approval review because prior authorization existed only in repository files. The user subsequently explicitly approved execution and costs in the conversation, and Application deployed successfully with live smoke checks. See [deployment evidence and remaining gates](staging-application-2026-10-24.md). The sections below preserve the earlier recovery checkpoint.

## Initial checks before SSO renewal

| Command | Outcome |
| --- | --- |
| `aws lambda get-account-settings --profile CodeEnd --region ap-southeast-1` | Sandbox could not resolve the profile. Retrying outside the sandbox reached the existing SSO configuration but failed: `Token has expired and refresh failed`. No account limits returned. |
| `aws service-quotas get-service-quota --service-code lambda --quota-code L-B99A9384 --profile CodeEnd --region ap-southeast-1` | Sandbox could not resolve the profile. Applied quota remains unverified. |
| `aws sts get-caller-identity --profile CodeEnd --region ap-southeast-1` | Sandbox could not resolve the profile. Account identity remains unverified in this session. |
| `aws sso login --profile CodeEnd --region ap-southeast-1` | Existing IAM Identity Center workflow attempted outside the sandbox; timed out after approximately 64 seconds without confirmed success. No replacement profile or authentication settings were created. |
| `npm.cmd run test --workspace @stocksense/infra` | PASS: 29 tests in 3 files. |
| `npm.cmd run build --workspace @stocksense/infra` | PASS: TypeScript `tsc --noEmit`. |

No cloud mutation ran during these initial authentication-blocked checks. Local tests do not establish runtime readiness.

## Checks after SSO renewal

| Check | Actual outcome |
| --- | --- |
| `aws sts get-caller-identity --profile CodeEnd --region ap-southeast-1` | PASS: approved staging account `163362228763`. |
| `aws lambda get-account-settings --profile CodeEnd --region ap-southeast-1` | PASS: concurrency 1000, unreserved concurrency 1000, function count 0. Reserved concurrency 2 remains in the template. |
| `aws service-quotas get-service-quota --service-code lambda --quota-code L-B99A9384 --profile CodeEnd --region ap-southeast-1` | PASS: applied quota 1000. |
| `npm.cmd run synth --workspace @stocksense/infra -- --quiet --output ../../.local/staging/recovery-cdk-20261024 -c deployment=staging --profile CodeEnd --region ap-southeast-1` | PASS: strict synth; existing notice about 83 unconfigured feature flags. |
| `npm.cmd run cdk --workspace @stocksense/infra -- diff StockSenseStagingApplication --app ../../.local/staging/recovery-cdk-20261024 --profile CodeEnd --region ap-southeast-1 --no-change-set` | PASS before cleanup: no differences in Foundation/Application. PASS after cleanup: only the intended Application resources are additions; Foundation has no differences. |
| Immutable Lambda ZIP metadata/checksum | PASS: S3 version `t9osdxOy92JXNoU9BmB45261kGdgClx2`, 9,776,773 bytes, SHA-256 `0808db42a961d18cbfc1c7e2f540f1cbce088afe47f1d03ae59d45c4b16c0c11`; parameters match the reviewed artifact record. |
| Worker manifest and ECR scan | PASS within recorded scan scope: approved OCI index `sha256:95035156dbeaf7d488fe4b3f84d53d62e94feae0109795349ad757c9ac0b7559` contains Linux amd64 digest `sha256:f8881e434e3967fcdd803bb81cd2630733a427a32a8e20375f8e20850afb55ef`; completed 2026-10-23 scan has HIGH=3, MEDIUM=9, LOW=3 and no CRITICAL findings. |
| RDS and dependency stacks | PASS: private RDS is `available`; Foundation `CREATE_COMPLETE` and Bootstrap `UPDATE_COMPLETE`, with unchanged stack IDs and update timestamps. |

The HIGH findings remain `CVE-2026-19499`, `CVE-2026-5435` and `CVE-2026-85091`. They are not remediated. Reading scan results against the parent OCI index returned `ScanNotFoundException`; attempting BASIC scan against that index returned `UnsupportedImageTypeException`. Inspection established that the existing completed scan belongs to the Linux amd64 child. No new scan ran, no image was changed, and Enhanced scanning was not enabled.

## Failed-stack cleanup and deployment gate

The old `StockSenseStagingApplication` stack was `ROLLBACK_COMPLETE`. All resources were `DELETE_COMPLETE` except two `AWS::Logs::LogGroup` resources with `DELETE_SKIPPED` and template `DeletionPolicy: Retain`. Its template, events and resource identities were saved before cleanup. A guarded `aws cloudformation delete-stack` targeted only the exact old Application stack ARN; it verified the account, failed status and retained-log identities immediately before execution.

At **2026-10-24 08:48:32 UTC (15:48:32 Bangkok)**:

- Old Application stack is `DELETE_COMPLETE`; both retained log groups still exist.
- Foundation and Bootstrap remain unchanged; RDS, artifacts, secrets and frontend were not modified.
- No replacement Application stack, Lambda function, ECS service or running ECS task exists. Public API `/healthz` returns 404.
- The attempted launch of `.local/staging/deploy-application-recovery-20261024.ps1` was rejected before execution. No deployment process or deployment output log was created.

The prepared command uses the frozen synthesized assembly, existing private parameter file, immutable artifact references and `--exclusively` for `StockSenseStagingApplication`. It creates one private worker, one API Lambda, routes, IAM roles/policies, logs and alarms; it does not redeploy Foundation/Bootstrap. Estimated **total** intended staging cost remains $120–140/month before tax and usage variation, not an actual bill; existing Foundation resources already incur costs. See `staging-costs-2026-10-23.md`.

This checkpoint's approval blocker was subsequently resolved by the user's explicit execution/cost authorization. The prepared assembly deployed successfully; public API/auth 13/13, static delivery 18/18, database readiness and private worker health/token checks pass. Deployed signed-session acceptance, real forecasting, current local source feature acceptance, worker CVE remediation and the Bedrock destination-region policy remain separate open gates. No new artifact or frontend build was published, no user/stock data was mutated, and no inference request ran. The later deployment evidence records the actual running resources and stopped temporary probe.

Ignored evidence under `.local/staging/`: `recovery-preflight-20261024.json`, `failed-application-snapshot-20261024.json`, `worker-index-20261024.json`, `application-recovery-diff-20261024.txt`, `recovery-current-state-20261024.json`, `recovery-cdk-20261024/` and the prepared recovery deployment script. These retain the exact artifact/stack identifiers without complete secret values or session tokens.
