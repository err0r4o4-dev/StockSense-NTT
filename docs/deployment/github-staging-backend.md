# Prepare staging backend artifacts from GitHub

This extends the existing private GitHub/AWS staging setup. The operator selects **API**, **worker** or **migration** and supplies an exact commit already in `develop`. Tests and builds run without AWS credentials. A separate job obtains temporary OIDC credentials and publishes only the verified artifact to the existing staging artifacts bucket or immutable ECR repositories.

This is artifact preparation. It does not update Lambda, ECS services, CloudFormation, Cognito, the frontend or the database. The publisher cannot read secrets, pass roles or execute migrations. This boundary preserves the user's instruction to leave the latest local application changes undeployed, and avoids accidentally applying migration 17 to the live version-16 database.

The implementation choice is a separate IAM-only stack and a manual workflow, following the existing frontend pipeline. Automatic backend deployment is deferred until schema compatibility, recovery and signed-user acceptance have been checked. The artifact report records the exact source, file hashes, immutable S3 version or ECR digest, scan disposition and `deployed: false`. A prepared artifact is not a production release approval.

Worker and migration images require a completed ECR basic scan with no HIGH or CRITICAL findings. Pending, failed, unsupported or malformed scan responses fail closed. ECR basic scanning covers supported operating-system packages; it does not establish Python dependency safety. The current deployed worker's accepted HIGH findings are not waived for newly prepared images.

## Recovery and database boundary

The workflow never replaces existing release artifacts. Every run/attempt has a separate S3 prefix and immutable ECR tag. Partial publications remain unselected and cannot change the running application. Do not retry with a different source under an old release identifier.

Before an operator deploys a prepared API/worker: review the report and exact source/schema requirements, preserve the running Lambda S3 version and worker digest, inspect an ordinary CloudFormation change set using the existing template, and deploy only the reviewed Application changes. A migration artifact requires separate owner-controlled review, a verified recovery point and explicit execution; publishing it never runs its entrypoint. Do not give the runtime or publisher the database owner secret. Do not run repository migrations against staging merely because they passed in an isolated CI database.

## Use the workflow

Open the private repository's **Actions → Prepare staging backend → Run workflow**. Select **develop**, enter a complete lowercase 40-character source SHA already in its history and choose `api`, `worker` or `migration`. There is deliberately no implicit latest-source fallback. A push alone does not publish an artifact or change staging.

The API/migration path runs formatting, vet, build and PostgreSQL race tests, including migrations only on an isolated CI database. API builds use a native ARM64 GitHub runner and the ZIP is checked for an arm64 ELF bootstrap. Worker/migration images use an amd64 runner. The worker path builds the selected Dockerfile, checks installed dependencies and runs its tests in a disposable container without AWS credentials. Dependencies/base tags in the source Dockerfiles are not all pinned; this is a recorded immutable output, not a reproducible-build guarantee. A rebuild may produce different bytes from the same source.

Successful API preparation records its exact S3 object version and SHA-256. Worker/migration preparation records the immutable ECR digest and scan status; scan-on-push initialization is retried for a bounded window and then fails closed. Reports are stored under `staging-releases/<sha>/<run>-<attempt>/<component>/release.json` and retained as GitHub result artifacts. Check both the workflow conclusion and the report; a failed run never establishes a prepared release. Workflow artifacts are retained for 14 days and reports for 30 days. There is no automatic cleanup/deletion of existing AWS artifacts.

## Infrastructure

`StockSenseStagingBackendDelivery` is an independent IAM-only stack selected with `-c deployment=staging-backend-delivery`. It reuses the existing GitHub provider; its exact immutable repository/develop subject matches the frontend role. It adds no cross-stack references or runtime resources. Its role grants only Get/Put of `staging-releases/*` in the existing artifact bucket, ECR upload/scan reads on the two existing repositories and `ecr:GetAuthorizationToken` (which requires wildcard resource). It cannot deploy applications or access the frontend bucket. GitHub variable `STAGING_BACKEND_ARTIFACT_ROLE_ARN` must equal the reviewed role ARN in `infra/aws/staging-backend-target.json`.

```powershell
node --test scripts/test_publish_staging_backend.mjs
npm.cmd run test --workspace @stocksense/infra -- --maxWorkers=1
npm.cmd run build --workspace @stocksense/infra
npm.cmd run synth --workspace @stocksense/infra -- --quiet --output ../../.local/staging-backend-delivery-cdk -c deployment=staging-backend-delivery
npm.cmd run cdk --workspace @stocksense/infra -- diff StockSenseStagingBackendDelivery --app ../../.local/staging-backend-delivery-cdk --profile CodeEnd --region ap-southeast-1 --no-change-set
```

Actual dispatch and verification evidence is recorded separately after the checks run. Signed Cognito/tenant/branch/receipt/forecast acceptance, the existing full-CI browser failures, production and optional interactive RDS administration remain separate gates.
