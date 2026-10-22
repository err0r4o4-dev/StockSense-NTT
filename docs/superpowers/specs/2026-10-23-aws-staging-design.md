# StockSense small AWS staging

Approved scope: the staging flow discussed on 2026-10-23. Prepare reviewable CDK source and an itemized estimate; creating AWS resources remains a separate approval after account, region and cost review. No commits, pushes or changes to private configuration.

## Architecture

Browser -> CloudFront -> private S3 frontend, or uncached `/api/*` and `/auth/*` -> HTTP API -> Go Lambda. Lambda uses a restricted PostgreSQL login and an authenticated private Python HTTP worker. Cognito remains the only token issuer. Lambda reaches Cognito OAuth/JWKS through a single NAT gateway. Worker tasks use NAT for ECR, Secrets Manager and logging. No SQS, Scheduler, SageMaker, public worker, ALB or interface endpoints in this staging profile.

Three new stacks, selected explicitly with CDK context `deployment=staging`, leave the existing `StockSense` stack unchanged:

- **Foundation**: two-AZ VPC with public/NAT, private-egress and isolated DB subnets; one NAT; private encrypted PostgreSQL16 `db.t4g.micro`, Single-AZ, 20 GiB gp3; retained frontend/artifact buckets and ECR repository; HTTP API and CloudFront; private Cloud Map namespace; generated worker/session secrets. Database deletion protection, seven-day backups, encrypted storage, TLS requirement and retention remain enabled.
- **Bootstrap**: on-demand migration task definition and its owner-only secret injection/permissions. No service or automatic task execution. This separate stack makes migration possible before application deployment.
- **Application**: private Fargate service (one Linux x86 task, 1 vCPU/2 GiB) registered as `forecast.staging.stocksense.internal:8090`; Go arm64 Lambda (1 GiB, reserved concurrency2, 29-second timeout); API routes, structured logs and alarms. Worker accepts port8090 only from the API security group. Worker has no DB grants, ingress path or credentials. Use a digest-pinned existing ECR image and an explicit S3 artifact key/version; synth must not build or upload assets.

The foundation owns the HTTP API and CloudFront so its generated HTTPS origin is known before Cognito callbacks and application setup. It initially has no application routes. Application and bootstrap refer only to foundation outputs and resources; no reverse dependency or circular origin/function reference.

## Identity, secrets and bootstrap

Use explicitly selected existing staging Cognito issuer, public PKCE client and managed-login domain; never create or modify a pool/client/domain from this app. Register exact HTTPS callback and sign-out URLs separately with owner approval. Keep `APP_ENV=production` for secure cookies and all production guards. Required scopes remain explicit. Preserve JWT verification, persistent encrypted sessions, tenant RLS and server-side authorization.

Application parameters identify the complete runtime DATABASE_URL secret, real artifacts and existing Cognito values. The runtime URL must use `stocksense_runtime` and TLS with verified RDS trust; the deployment runbook must describe bundling the AWS RDS CA certificate in the Lambda artifact. No migration secret enters Lambda or the worker.

Deployment order after approval: foundation -> build/review/publish artifacts -> isolated migration task using owner credentials -> `infra/local/runtime-role.sql` -> validate restricted actual LOGIN and write runtime URL secret -> application -> frontend upload -> real Cognito/browser and business acceptance. Provide a separate on-demand Fargate migration task definition (no service, no automatic execution), with the API runtime image containing `/app/migrate`, `psql` and the reviewed provisioning SQL. Owner secret and runtime password are read through task secret injection only. Runtime password generation/provisioning and URL-secret creation must be coordinated and audited by the operator, never guessed from local config. No source embedding of secrets.

## Availability, costs and release gates

One NAT, Single-AZ DB and one worker are deliberate staging availability compromises. The task may restart and DNS can be stale briefly; do not promise zero downtime. Initial sizing and forecast latency must be measured against API Gateway/Lambda's29-second bound. Reserved Lambda concurrency2 bounds its connection pools (currently4 connections each); not a substitute for load testing.

Price assumption: Singapore (`ap-southeast-1`),730 hours/month, On-Demand, no credits/free-tier discounts. Record AWS price-list URLs, timestamps, SKU/unit/rates and hand-checkable monthly arithmetic; distinguish base cost from traffic/log/storage/MAU assumptions, tax and currency conversion. Account/region are not selected by this document. No automatic email, alerts subscription or billing configuration without recipient/account approval.

Before deployment: review `cdk diff`, bootstrap permissions, account/region, costs, image/zip hashes and RDS CA trust; supply designated test identities; verify backups/restore and restricted DB bootstrap. After deployment: fresh login/callback, session reload/refresh/logout, denial matrix, receive/replay/rollback/ledger and real worker forecast. Existing application-only logout does not establish Cognito hosted SSO logout. Synth/test success is source evidence, not deployed acceptance.

## Ownership and verification

Main agent owns `infra/aws/lib/staging-*`, staging tests/parameter examples, packaging support and deployment/cost documents. Preserve all pre-existing TODO/environment changes and shared runtimes. Run RED then GREEN CDK tests, entire infra suite, TypeScript build, default and staging strict synth, template-dependency review and independent review. No host Go binaries or Docker builds are needed for source preparation; real image/artifact execution remains a predeployment gate.
