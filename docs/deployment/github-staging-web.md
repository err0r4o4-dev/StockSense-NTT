# Deploy the staging frontend from GitHub

The private repository is `err0r4o4-dev/StockSense-NTT`. The manual **Deploy staging web** workflow publishes only the React frontend to the existing staging S3 bucket and CloudFront distribution. It does not deploy Go, the Python worker, database migrations, Cognito or production. Data is not needed to deploy the frontend.

Current checkpoint: [run 40111546836](https://github.com/err0r4o4-dev/StockSense-NTT/actions/runs/40111546836) successfully published source `d4bc7a349929bda8d23140fe0a2c411af927b03e` after the user explicitly approved staging deployment. All 22 published frontend objects, including four TrueType fonts, match the verified GitHub artifact; the live index source header independently matches this commit. GitHub frontend tests passed 1,330/1,330 and publisher tests passed 13/13 without skips. See [the current deployment evidence](github-staging-web-2026-10-24-d4bc7a3.md). The manual workflow is registered on `main`, with release sources on `develop`. Signed-user business acceptance and the separate full-system browser CI failures remain open. The [initial release evidence](github-staging-web-2026-10-24.md) records the earlier `69ca4ed` release.

## Deploy a change

1. Commit and push the intended frontend changes to `develop`. A push runs the existing CI; it does not publish the website. Review its results before releasing.
2. Open **Actions → Deploy staging web → Run workflow** and select **develop**. Keep `source_sha` blank to release the revision selected by GitHub, or enter a complete lowercase 40-character commit SHA already in `develop` history.
3. The workflow independently installs locked dependencies and runs publisher regressions, lint, typecheck, the full frontend unit suite, contracts, build and bundle-boundary checks. Build/test runs without AWS credentials.
4. A separate job downloads that run's verified build and obtains short-lived AWS credentials with OIDC. It checks the AWS account, distribution and S3 origin, uploads and verifies assets before replacing `index.html`, then waits for CloudFront invalidation and checks public delivery hashes, cache/type headers, the SPA deep link and anonymous API/S3 denial.
5. Open https://d2j4h8wckxlww0.cloudfront.net and test the signed session and affected screens. The workflow's anonymous checks do not establish signed-user business acceptance.

The successful run summary records the source commit and staging URL. Artifacts retain the verified frontend for 14 days and the deployment result for 30 days. `.releases/<source-sha>.json` in the versioned frontend bucket records the file hashes and publication time. The `main` workflow file registers the manual button; dispatches from `main` fail before building or acquiring AWS access. Production requires separate infrastructure and a separate role/workflow.

## One-time AWS setup

`StockSenseStagingWebDelivery` is an independent IAM-only CDK stack, selected with `-c deployment=staging-web-delivery`. Existing Foundation, Bootstrap, Application and legacy definitions are unchanged. Review tests, strict synth and diff before applying it:

```powershell
npm.cmd run test --workspace @stocksense/infra
npm.cmd run build --workspace @stocksense/infra
npm.cmd run synth --workspace @stocksense/infra -- --quiet --output ../../.local/staging-web-delivery-cdk -c deployment=staging-web-delivery
npm.cmd run cdk --workspace @stocksense/infra -- diff StockSenseStagingWebDelivery --app ../../.local/staging-web-delivery-cdk --profile CodeEnd --region ap-southeast-1 --no-change-set
```

After reviewing the IAM-only change, deploy the same assembly with the existing staging identifiers:

```powershell
npm.cmd run cdk --workspace @stocksense/infra -- deploy StockSenseStagingWebDelivery --app ../../.local/staging-web-delivery-cdk --exclusively --profile CodeEnd --region ap-southeast-1 --parameters GitHubRepository=err0r4o4-dev/StockSense-NTT --parameters FrontendBucketName=stocksensestagingfoundation-frontend23d93c55-te7b3dhs2qia --parameters FrontendDistributionId=E2QS545PZR8JG2
```

Set the GitHub repository **variable** `STAGING_WEB_ROLE_ARN` to the `FrontendPublisherRoleArn` output. This ARN is an identifier, not a secret. No AWS access-key or secret-access-key repository secret is needed. Targets are recorded in `infra/aws/staging-web-target.json`.

The role trusts audience `sts.amazonaws.com` and exactly `repo:err0r4o4-dev@223836157/StockSense-NTT@1422569729:ref:refs/heads/develop`. GitHub's OIDC customization API reports `use_immutable_subject: true`; the owner/repository IDs are verified against the repository API. A name-only subject fails for this repository. Recheck this configuration after repository transfers/recreation or OIDC configuration changes; do not replace exact matching with a wildcard. No GitHub environment is attached to the job because that would change the OIDC subject; do not add one without coordinating the trust policy. The role permits only GetObject/PutObject in the named frontend bucket and GetDistribution/CreateInvalidation/GetInvalidation on the named distribution. It cannot delete assets, change bucket/distribution settings, pass roles, modify IAM or access application/database secrets. GitHub actions are pinned to commit hashes and AWS credentials are acquired only in the publication job.

If the account already has a GitHub OIDC provider managed elsewhere, supply `-c githubOidcProviderArn=arn:aws:iam::163362228763:oidc-provider/token.actions.githubusercontent.com` during synth. Do not create a duplicate provider or silently take ownership of an existing provider. For this account, the read-only setup check on 2026-10-24 found no existing provider.

## Preview and recovery

After building locally, this validates files and prints the inventory without using AWS:

```powershell
node scripts/deploy-staging-web.mjs --source-sha <full-commit-sha>
```

Publication requires explicit `--execute`. `.env`, source maps, symlinks, unrecognized file types and missing entrypoint references are rejected. Only hashed files under `assets/` receive immutable caching; index and mutable branding revalidate. Old assets are never deleted, preserving files referenced by open browser tabs and earlier releases. Deployment runs are serialized and an active run is never canceled by a later dispatch.

Self-hosted `.ttf` fonts are published as `font/ttf`. Fonts under stable `fonts/` paths revalidate on every request so a later font revision cannot be trapped in an immutable cache. Run `40108109696` stopped before AWS publication because the publisher did not yet support TrueType fonts. After the publisher fix is committed and pushed to `develop`, start a new **Run workflow** from `develop`; rerunning the old run uses its old release-control revision and repeats the rejection. The source SHA may still select an earlier application revision because release controls come from the new dispatch revision.

If an asset upload or its S3 verification fails, the existing index remains in place. A failure after index publication may have made the new version visible; inspect the job/result and website before retrying. To restore an earlier frontend, dispatch from the current `develop` branch and enter the earlier known-good source SHA. It is rebuilt and rechecked using that commit's lockfile, so this is a rebuild, not a byte-identical artifact restore. Retained verified artifacts and S3 object versions provide evidence for an operator-controlled artifact restore if needed. These steps do not roll back a database or backend.

Workflow configuration/tests alone do not prove GitHub dispatch, AWS OIDC assumption or live publication. Record the actual run and deployment evidence separately after execution.
