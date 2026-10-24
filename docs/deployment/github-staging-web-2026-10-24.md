# GitHub staging frontend delivery preparation — 2026-10-24

The manual frontend release workflow and its AWS permissions are prepared. AWS setup is deployed, but the workflow has **not** been published or executed on GitHub. Automatic approval review rejected the proposed push to the private repository's `main` and `develop` branches because explicit publishing/push authorization was not established. No alternate publishing method was attempted. This checkpoint does not claim a working GitHub OIDC session or a new frontend release.

## Verified source

Source implementation commit: `aec4cffd4e2b348ba7cf35332b41228b8d8d36ce`. Existing completed frontend work is in its parent `bf1d10d58c06cea0b13b6b0bab2f7faa5eccbf27`. Subsequent task changes add publisher verification tests and this evidence only.

New user-owned workspace-theme edits appeared after the full frontend run. They remain uncommitted and are outside the verified frontend snapshot and this task's commits; no claim is made that those newer edits pass the recorded full suite.

| Command/check | Result |
| --- | --- |
| `npm.cmd run test --workspace @stocksense/infra` | 36/36 passed, including exact repository/branch/audience trust, object/distribution scope and manual workflow credential boundaries. |
| `npm.cmd run build --workspace @stocksense/infra` | Passed. |
| `node --test scripts/test_deploy_staging_web.mjs` | 11 passed, 1 Windows symlink test skipped. Covers wrong account/origin denial, missing assets/unsafe files, asset-first publication, failure before index, stored S3 SHA-256 mismatch, live content integrity, positive public verification, AWS-free preview and persisted failure report. Linux/GitHub run remains pending. |
| `npm.cmd test` | Full frontend suite: 1,310/1,310 passed in 76 files. |
| `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd run build` | Passed; existing >500 kB bundle warning remains. |
| `npm.cmd run contracts -- --check` | Generated OpenAPI artifacts current. |
| `node --test scripts/test_web_bundle.mjs` | 3/3 passed. |
| `node --test scripts/test_setup_staging.mjs` | 8/8 passed. |
| Strict CDK synth of `staging-web-delivery`, `staging`, and legacy/default | All passed into separate ignored assemblies. Existing feature-flag notices remain. |
| Frozen delivery assembly `cdk diff ... --no-change-set` | Only a new OIDC provider, publisher role and inline policy, plus CDK metadata; no existing application or database stack selected. |
| Independent read-only review and follow-up | Initial configurable-repository concern fixed with one allowed repository; regression observed failing then passing. Stored-byte checksum verification also added. Follow-up found no remaining material issue. |
| Local credential-pattern scan | No high-confidence AWS/GitHub token or private-key header patterns in the 35 previously unpublished revisions. This is a limited pattern check, not proof that every form of sensitive information is absent. Only ignored local configuration contains private deployment state. |
| Publisher preview | Built inventory accepted without AWS access; 16 frontend objects with content hashes/types/cache policy recorded locally. No publication executed. |

## AWS setup actually applied

Account `163362228763`, region `ap-southeast-1`, profile `CodeEnd`.

- Stack `StockSenseStagingWebDelivery`: **CREATE_COMPLETE**, stack ID ends `f1082bb0-cf94-11f1-ba2c-0affe4476e79`.
- Frozen template SHA-256: `1fcf369162737db4ac9aab4eff1affa3d9fca1d4e9f36b345ade6caa7adede8f`.
- OIDC provider: `arn:aws:iam::163362228763:oidc-provider/token.actions.githubusercontent.com`.
- Publisher: `arn:aws:iam::163362228763:role/StockSenseStagingWebDeliv-FrontendPublisher9D2B4512-H2GhOMStjict`.
- Live trust readback requires exact subject `repo:err0r4o4-dev/StockSense-NTT:ref:refs/heads/develop` and audience `sts.amazonaws.com`.
- Live inline policy readback permits only `s3:GetObject`/`s3:PutObject` on `arn:aws:s3:::stocksensestagingfoundation-frontend23d93c55-te7b3dhs2qia/*`, and `cloudfront:GetDistribution`/`CreateInvalidation`/`GetInvalidation` on `arn:aws:cloudfront::163362228763:distribution/E2QS545PZR8JG2`.
- No managed policies are attached to the publisher role; post-deployment diff of the same frozen assembly reports no differences.
- GitHub repository variable `STAGING_WEB_ROLE_ARN` was set to that ARN and read back successfully. No permanent AWS access key was created or stored.
- At 10:25:22 UTC / 17:25:22 Bangkok, Foundation and Application retained their prior stack IDs, CREATE_COMPLETE status and update timestamps. No application, worker, Cognito or database deployment was performed.

The first local background helper used Windows PowerShell 5, where `Get-FileHash` was unavailable; it exited before contacting AWS. The corrected helper used the project's PowerShell 7 runtime, verified the same frozen hash and completed the IAM-only deployment. Both attempts remain in ignored local logs.

## Remaining publishing approval

The private GitHub repository is `err0r4o4-dev/StockSense-NTT`. Both remote branches remained at `507d63105a7320dbc741df0b2be78dd86da99202` (initial README only) after the rejection. The rejected shell command did not execute, so it did not create its proposed bootstrap commit or change either remote ref.

The concrete next action needing explicit user approval is:

1. Register `.github/workflows/deploy-staging-web.yml` on the default `main` branch while preserving the existing README; do not merge application changes into `main` or create production resources.
2. Push the existing local project/deployment commits to `develop` using a normal, non-force push. This sends the project source to the user's private GitHub repository and triggers the configured CI.
3. After reviewing actual CI, dispatch **Deploy staging web** from `develop` and verify its AWS OIDC session, build and publication. This will publish the verified frontend version to the existing staging site; it does not run migrations or add business data.

Use [the operator guide](github-staging-web.md) for the release and recovery procedure. No GitHub run success, OIDC role assumption, signed-user business acceptance or production readiness is claimed here. Existing staging worker HIGH findings remain tracked separately.

Ignored evidence is under `.local/staging/github-delivery-*`, `.local/github-delivery-cdk-20261024`, `.local/github-staging-check-20261024`, `.local/github-legacy-check-20261024`, and `.local/staging/web-publish-plan-20261024.json`. These records contain identifiers and results, not credential values.
