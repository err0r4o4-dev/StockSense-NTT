# Small AWS staging runbook

Foundation, Bootstrap and Application are deployed to account `163362228763`, region `ap-southeast-1`. After explicit user execution/cost approval, the Application was updated on 2026-10-25: Lambda is Active with reserved concurrency 2; the private worker is HEALTHY on task revision 3 with Bedrock Nova Micro APAC inference enabled; and the worker image scan is COMPLETE with no HIGH/CRITICAL/UNDEFINED findings. The three CloudWatch alarms route to a private SNS topic with no subscriber yet. Public API/auth smoke, database readiness and a private observed-data forecast → Bedrock explanation probe passed without database writes. Foundation/Bootstrap and retained stateful resources are unchanged. Frontend: https://d2j4h8wckxlww0.cloudfront.net. Real signed-session business acceptance remains open because a current Cognito session, designated organization and authorized operational data are still required. See [current deployment and checks](staging-application-2026-10-24.md), [quota/recovery history](staging-quota-recheck-2026-10-24.md), [historical Application attempt](staging-application-2026-10-23.md), [bootstrap evidence](staging-bootstrap-2026-10-23.md), [setup and value sources](staging-setup.md), [cost estimate](staging-costs-2026-10-23.md) and [design](../superpowers/specs/2026-10-23-aws-staging-design.md). Current local frontend changes were not published. Local `.local/staging/` records contain identifiers/check evidence, never complete secret values.

Foundation and the running Application create billable resources. The Foundation HTTP API now has the Application-owned routes and Lambda integration.

GitHub frontend delivery is operational; [manual release 40086740576, attempt 2](https://github.com/err0r4o4-dev/StockSense-NTT/actions/runs/40086740576) successfully published frontend source `69ca4ed6a92df84e6f0c6df0644f99c4da31e9c2`. Its IAM-only stack trusts the verified immutable GitHub repository identity on `develop`; OIDC, 16 public object hashes/headers, SPA delivery and anonymous API/S3 denial passed. See [the operator guide](github-staging-web.md) and [2026-10-24 release evidence](github-staging-web-2026-10-24.md). Full-system CI still has eight browser E2E failures, and newer uncommitted workspace-theme changes were not published. This frontend release does not deploy backend/worker or change business data.

## Flow and sizing

```mermaid
flowchart TD
  Browser --> CloudFront
  CloudFront -->|frontend| S3
  CloudFront -->|uncached API and auth| Gateway[HTTP API]
  Gateway --> API[Go Lambda]
  API --> RDS[Private PostgreSQL]
  API --> Worker[Private Fargate Python worker]
  API --> NAT
  NAT --> Cognito
  Worker -->|ECR, secrets, logs over HTTPS| NAT
```

Three **new** stacks selected only with `-c deployment=staging`:

| Stack | Owns | Deployment dependency |
| --- | --- | --- |
| `StockSenseStagingFoundation` | VPC, one NAT/EIP, two-AZ subnet groups, Single-AZ private RDS16, retained S3/ECR/secrets, ECS cluster, private Cloud Map namespace, empty HTTP API and CloudFront | First; initially no API routes or frontend assets |
| `StockSenseStagingBootstrap` | On-demand migration task definition, separate owner-secret permissions and logs | Foundation; deploying it does **not** execute migrations |
| `StockSenseStagingApplication` | One private x86 Fargate worker, arm64 Go Lambda, HTTP routes/stage, logs and three alarms | Foundation; operator must finish bootstrap before deploying this stack |

The application and bootstrap have no reverse reference into foundation. The foundation's CloudFront hostname becomes the app origin without a circular Lambda/CloudFront dependency. Do not use `deploy --all`: it does not pause to run/verify migrations. Never deploy these stack definitions under the old `StockSense` stack name.

Sizing: DB `db.t4g.micro`,20 GiB gp3, seven-day backups; worker1 vCPU/2 GiB, desired count1; Lambda1 GiB, reserved concurrency2,29-second timeout and four DB connections per environment. One NAT, Single-AZ DB, single worker and stop-before-start worker updates are staging availability compromises. Existing synchronous forecast performance must be measured against the29-second API boundary. No load-balancer, interface endpoints, SQS, Scheduler or SageMaker is allocated. Default CloudFront HTTPS avoids purchasing a domain or provisioning a public hosted zone/certificate for the first staging.

## Local source checks

From the repository root:

```powershell
npm run test --workspace @stocksense/infra
npm run build --workspace @stocksense/infra
npm run synth --workspace @stocksense/infra -- --quiet --output ../../.local/staging-cdk-20261023 -c deployment=staging
npm run synth --workspace @stocksense/infra -- --quiet --output ../../.local/legacy-cdk-20261023
```

`synth` already uses `--strict`. It writes templates locally; it neither creates resources nor builds/uploads assets. On this Windows sandbox `tsx` account lookup required an approved shell escalation; strict synth also exposed an unset cross-stack-reference feature flag. Staging now explicitly uses producer-protecting `strong` references. No library caches, security policies or legacy source were changed to obtain a passing check.

## Before any live action

Select a named AWS account/profile and region; Singapore is only the price assumption. Review account-specific quotas, RDS16 availability, `cdk diff`, bootstrap/deployment-role permissions and the cost estimate. The chosen CloudFormation execution role needs to resolve the runtime DB URL, session and worker secrets; these dynamic references are resolved during deployment, not fetched by the Go process. ECS task execution roles receive only their respective secret/image/log access. Workload task roles receive no DB/secret access.

Before an Application deployment, run `aws lambda get-account-settings --profile CodeEnd --region ap-southeast-1` and inspect actual concurrency, not only the published default. Pre-deployment on 2026-10-24, effective total/unreserved concurrency was 1000 with zero functions; Application now reserves 2 for its API. The earlier concurrency-10 failure and rejected request for 12 are historical evidence. Keep the reserved concurrency cap and DB limits. Explicit user deployment/cost approval was supplied and this Application deployment completed.

Designate staging Cognito issuer, public PKCE client/domain and test identities. Reusing a pool requires explicit owner acceptance of shared identity users; prefer a dedicated existing staging client and isolated test users. This code never creates/edits a user pool/client/domain or its callback URLs. Do not post credentials, cookies, tokens or full DB URLs in chat.

Alarms exist for Lambda errors, low DB storage and worker memory. They now publish state changes to the private Application SNS topic; no subscription was created because no recipient was designated. Budget alerts do not cap spending or stop resources.

## Approved deployment sequence

1. **Foundation only.** Review its diff, then deploy only `StockSenseStagingFoundation` using the staging profile. Record outputs: frontend origin/bucket/distribution, artifacts bucket, DB endpoint/owner secret/runtime-password secret and both ECR repositories. The generated DB owner secret and other stateful resources are retained. NAT and RDS begin billing immediately.
2. **Build and review artifacts locally in the approved Docker environment.** Existing `scripts/package-lambda.ps1` builds the arm64 zip. It includes `/var/task/rds-ca-bundle.pem` and rejects failed Docker builds even if an old ZIP exists. Build the Python worker from `services/ai-worker` for `linux/amd64`. Build migration from the root with `docker build --platform linux/amd64 --target staging-migration -f services/api/Dockerfile .`. The default Dockerfile target remains the ordinary API runtime. Verify zip/image contents, permissions, version hashes, worker health and actual model execution before any upload. These builds and local worker tests have now run; live worker/API acceptance is still pending.
3. **Publish only after approval.** Upload the reviewed zip to the foundation versioned artifacts bucket; record its object version and SHA-256. Push worker and migration images to their respective ECR repositories, review the basic scan and record digests. Use digest references, never a mutable `latest` tag. Build provenance, dependency pinning and scans remain release gates; source tests do not establish image reproducibility.
4. **Create two complete URL secrets through a private approved operator process.** Read the generated RDS owner credentials and runtime password without printing/logging them. Percent-encode the password when constructing each URI. Owner URL uses `stocksense_admin` and `sslmode=verify-full&sslrootcert=/app/rds-ca-bundle.pem`; runtime URL uses `stocksense_runtime` and `sslmode=verify-full&sslrootcert=/var/task/rds-ca-bundle.pem`. Both point only to the new staging DB. Store the **entire plain URL** as each secret's `SecretString` (not JSON). The runtime password must exactly match `RuntimePasswordSecretArn`; never use the owner URL as a fallback. Keep these separate from local configs. Together with four generated foundation secrets this estimate budgets six secrets.
5. **Bootstrap.** Fill a private copy of `infra/aws/parameters.staging-bootstrap.example.json`, deploy only `StockSenseStagingBootstrap`, then explicitly run its task on the foundation ECS cluster with its migration security group, private application subnet IDs and `assignPublicIp=DISABLED`. Owner credentials are injected by the execution role; do not pass them as command arguments or task overrides. The reviewed `staging-migration` target runs `./migrate` followed by `psql -X --quiet --set ON_ERROR_STOP=1 --file /app/runtime-role.sql "$DATABASE_URL"`. It has no running service and does not execute merely because CloudFormation deployed. Check the task exit code, migration version/dirty state and restricted-role SQL checks using a separate authorized verification process. Do not continue on error.
6. **Verify runtime login before API deployment.** The actual restricted login must be non-owner, NOSUPERUSER/NOBYPASSRLS, without privileged memberships/schema CREATE; receipt grants, FORCE RLS, append-only tables and cross-tenant denial must hold. Owner credentials remain confined to bootstrap/verification. Do not seed production or fabricate stock/forecast metrics. Synthetic fixtures require explicit opt-in and labeling.
7. **Cognito registration.** Register exactly `<FrontendOrigin>/auth/callback` and `<FrontendOrigin>/` in the designated client through a separately approved identity change. Keep authorization-code/S256 PKCE and reviewed scopes. The NAT provides public token/JWKS HTTPS egress; Cognito IDP PrivateLink alone would not provide it.
8. **Application.** Fill a private copy of `infra/aws/parameters.staging.example.json` with existing Cognito values, runtime URL ARN, immutable zip key/version and worker digest. Deploy only `StockSenseStagingApplication`. Keep `APP_ENV=production` for secure cookies/persistent encrypted sessions/startup checks. API and migration can reach5432; worker cannot. Only the API security group can reach worker8090. The shared worker token remains required even on the private network. Internal worker transport is HTTP inside the VPC, not TLS; do not expose this endpoint publicly.
9. **Frontend.** Build the existing web app and upload assets only to the new frontend bucket, with correct content types. Review/invalidate the staging distribution after upload. The CloudFront function rewrites SPA navigation only on the default S3 behavior. API/auth errors remain API/auth responses; no global403/404-to-index rewrite. API/auth have TTL0 and forward cookies, queries and required headers. Use the direct API endpoint for `/healthz`; the CloudFront root `/healthz` is not an API readiness probe.
10. **Accept real behavior.** Fresh Cognito login/callback -> memberships -> reload/refresh -> logout -> protected401; check tenant/branch/role denial, purchase/transfer receipt, over-receipt denial, original-key replay with exactly-once audit/outbox and stock/ledger reconciliation. Use designated test identities, never an existing user's session. Verify an authorized forecast calls the real worker, invalid worker token is denied and failures/timeouts do not fabricate results. Application logout currently revokes the BFF session; it does not establish hosted Cognito SSO logout. Track that separately.

## RDS trust and lifecycle

The artifact build retrieves the official [AWS RDS global bundle](https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem) over verified HTTPS and checks SHA-256 `90a6f1a7978a1b1b096dca6c57511ca48d3b8cf052f8e704baf358f34ea2f21b`, observed2026-10-23 with HTTP Last-Modified 2026-10-14. If AWS rotates the bundle, the build intentionally fails until the new bundle/certificates and hash are reviewed. Do not disable certificate verification or replace `verify-full` with `disable/require` to pass a check. Verify both migration-image and Lambda ZIP trust paths at build/runtime.

Secrets resolved into Lambda environment and ECS containers do not update automatically on secret rotation. Changing only `SecretString` and running a no-change `cdk deploy` is insufficient. Plan a real Lambda configuration refresh and a new worker task deployment, maintaining matching tokens; session-secret changes invalidate/decrypt differently and need a coordinated session policy. Keep owner/runtime-password rotation coordinated with the corresponding database roles and URL secrets. No automatic rotation was enabled.

Rollback: retain the prior zip object version and image digests; restore reviewed application versions only when compatible with the migrated schema. Migrations are not automatically reversed. DB deletion protection/RETAIN, retained buckets/images/secrets/logs preserve evidence and may keep billing after stacks are removed. Review a separate cleanup/backup plan with the owner; do not destroy data or disable protections automatically. Scaling worker to0 outside testing can save compute, but does not stop RDS, NAT, storage or secret charges. No automatic schedule was introduced.

## Source verification status

See TODO.md and the deployment evidence above for current checks. CDK tests cover private networking, owner/runtime isolation, uncached auth, explicit existing Cognito, immutable artifacts, inert bootstrap and one-way stack dependencies. The earlier independent review found no actionable Critical/Important source defects. AWS access, all three staging stack deployments, artifact checksum/configuration, static frontend delivery, anonymous API/auth denial, database readiness and private-worker health/token boundaries are verified within their recorded scope. Real signed Cognito sessions, API-to-worker forecasting, transactional business workflows, backup restore and deployed forecast performance remain unverified. Existing local P0 and Session A acceptance statuses are not closed by this work.
