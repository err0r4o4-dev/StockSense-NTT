# GitHub staging frontend delivery — 2026-10-24

The manual frontend release workflow and its AWS permissions are deployed and verified through a real successful GitHub run. After the initial automatic approval rejection, the user explicitly authorized the exact publication scope. Normal non-force pushes registered the workflow on `main` and published the prepared project on `develop`. [Release 40086740576, attempt 2](https://github.com/err0r4o4-dev/StockSense-NTT/actions/runs/40086740576) successfully deployed frontend source `69ca4ed6a92df84e6f0c6df0644f99c4da31e9c2` to https://d2j4h8wckxlww0.cloudfront.net. Full-system CI browser acceptance remains open.

## Verified source

Source implementation commit: `aec4cffd4e2b348ba7cf35332b41228b8d8d36ce`. Existing completed frontend work is in its parent `bf1d10d58c06cea0b13b6b0bab2f7faa5eccbf27`. Subsequent task changes add publisher verification tests and this evidence only.

New user-owned workspace-theme edits appeared after the full frontend run. They remain uncommitted and are outside the verified frontend snapshot and this task's commits; no claim is made that those newer edits pass the recorded full suite.

| Command/check | Result |
| --- | --- |
| `npm.cmd run test --workspace @stocksense/infra` | 36/36 passed, including exact repository/branch/audience trust, object/distribution scope and manual workflow credential boundaries. |
| `npm.cmd run build --workspace @stocksense/infra` | Passed. |
| `node --test scripts/test_deploy_staging_web.mjs` | Locally 11 passed, 1 Windows symlink test skipped. Covers wrong account/origin denial, missing assets/unsafe files, asset-first publication, failure before index, stored S3 SHA-256 mismatch, live content integrity, positive public verification, AWS-free preview and persisted failure report. The actual Linux/GitHub release subsequently passed 12/12, including symlink rejection, with no skips. |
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

## Initial AWS setup (before the OIDC correction below)

Account `163362228763`, region `ap-southeast-1`, profile `CodeEnd`.

- Stack `StockSenseStagingWebDelivery`: **CREATE_COMPLETE**, stack ID ends `f1082bb0-cf94-11f1-ba2c-0affe4476e79`.
- Frozen template SHA-256: `1fcf369162737db4ac9aab4eff1affa3d9fca1d4e9f36b345ade6caa7adede8f`.
- OIDC provider: `arn:aws:iam::163362228763:oidc-provider/token.actions.githubusercontent.com`.
- Publisher: `arn:aws:iam::163362228763:role/StockSenseStagingWebDeliv-FrontendPublisher9D2B4512-H2GhOMStjict`.
- Initial live trust readback required name-only subject `repo:err0r4o4-dev/StockSense-NTT:ref:refs/heads/develop` and audience `sts.amazonaws.com`. The runtime check below supersedes this subject with GitHub's verified immutable identity.
- Live inline policy readback permits only `s3:GetObject`/`s3:PutObject` on `arn:aws:s3:::stocksensestagingfoundation-frontend23d93c55-te7b3dhs2qia/*`, and `cloudfront:GetDistribution`/`CreateInvalidation`/`GetInvalidation` on `arn:aws:cloudfront::163362228763:distribution/E2QS545PZR8JG2`.
- No managed policies are attached to the publisher role; post-deployment diff of the same frozen assembly reports no differences.
- GitHub repository variable `STAGING_WEB_ROLE_ARN` was set to that ARN and read back successfully. No permanent AWS access key was created or stored.
- At 10:25:22 UTC / 17:25:22 Bangkok, Foundation and Application retained their prior stack IDs, CREATE_COMPLETE status and update timestamps. No application, worker, Cognito or database deployment was performed.

The first local background helper used Windows PowerShell 5, where `Get-FileHash` was unavailable; it exited before contacting AWS. The corrected helper used the project's PowerShell 7 runtime, verified the same frozen hash and completed the IAM-only deployment. Both attempts remain in ignored local logs.

## Publishing authorization and GitHub execution

The private GitHub repository is `err0r4o4-dev/StockSense-NTT`. Both remote branches remained at `507d63105a7320dbc741df0b2be78dd86da99202` (initial README only) after the initial rejection. That command did not execute. The user subsequently approved main's workflow-only commit, develop's prepared project commits, and a real staging workflow run. No alternate publishing route or force push was used.

Published revisions and runs:

1. `main`: `00196f48051862eb2b4d25afa6d8a4fc2052dbbd`, adding only `.github/workflows/deploy-staging-web.yml` to the existing README tree. It registers the manual button; no application or production deployment occurs from this branch.
2. Initial `develop`: `36d46b56f6e50240da1a42a6018c734250066c45`. [CI 40086325413](https://github.com/err0r4o4-dev/StockSense-NTT/actions/runs/40086325413) passed Node, worker and synthetic jobs. API stopped at three unformatted Go sources. Integration ran PostgreSQL/worker/race checks, then browser E2E failed: 8 failed, 1 passed, 55 opt-in skips. Failures include unsaved-change route confirmation, a missing created-product choice, an ambiguous supplier selector and changed conflict text. These are not passing business acceptance.
3. Corrected `develop`/release candidate: `69ca4ed6a92df84e6f0c6df0644f99c4da31e9c2`. The only source change from the initial push is `gofmt` of those three files. All 81 staged Go files were checked against gofmt output; none remained unformatted. No concurrent theme edits were staged. [CI 40086637826](https://github.com/err0r4o4-dev/StockSense-NTT/actions/runs/40086637826) passed API (including `go vet ./...`, `go build ./...`, migrations and `go test -race ./...`), Node, worker and synthetic. The integration job passed PostgreSQL/worker/race checks and then recorded the same browser result: 8 failed, 1 passed, 55 skipped. Overall CI is **failure**, not green.
4. Manual **Deploy staging web** [run 40086740576](https://github.com/err0r4o4-dev/StockSense-NTT/actions/runs/40086740576) was dispatched from `develop` with that complete immutable release SHA. The local dispatch command timed out after GitHub accepted it; a read-only run listing confirmed the existing run, so no duplicate dispatch was sent. This frontend-only release runs its own build/test gates; it does not deploy API/worker code, run migrations or add business data. The broader browser failures remain visible rather than being skipped or weakened.

## Runtime OIDC correction

The first attempt passed the frontend verification/build job, but publication stopped at credential acquisition with `Not authorized to perform sts:AssumeRoleWithWebIdentity`. The publisher step was skipped; this attempt did not upload assets or replace the staging index.

Read-only GitHub API checks established the cause: `actions/oidc/customization/sub` returned `use_default: true`, `use_immutable_subject: true`, and subject prefix `repo:err0r4o4-dev@223836157/StockSense-NTT@1422569729`. The repository API independently confirmed owner ID `223836157` and repository ID `1422569729`. The original name-only AWS subject did not match this identity format.

The delivery stack now requires exactly `repo:err0r4o4-dev@223836157/StockSense-NTT@1422569729:ref:refs/heads/develop` with the same exact STS audience and provider. Permissions and resource scope are unchanged. The existing exact-repository parameter is retained and surfaced as an informational output. No wildcard, static credentials, subject-configuration changes or IAM edits outside CDK were introduced.

- The revised trust regression failed on the original template, then the corrected full infra suite passed **36/36** with `npm.cmd run test --workspace @stocksense/infra -- --maxWorkers=1`; TypeScript build passed. Two default-worker full runs exceeded the existing 5-second first-test deadline during CDK initialization; serial execution passed with the original timeout and all assertions unchanged. An initial strict synth warned about the then-unused repository parameter; referencing it in the informational output resolved the warning without suppression.
- Independent read-only follow-up review found no material issue in the exact immutable identity/branch/audience, unchanged grants or regression.
- Strict synth and diff passed. The diff changed only the role trust and added `PublisherRepository` output; no provider, grant or application resource changed.
- Frozen corrected template SHA-256: `e05caee1ed6e84d4485ef9cfeaf5dd76b80a220de34390e27f830530f3723130`.
- CDK updated the existing `StockSenseStagingWebDelivery` stack to **UPDATE_COMPLETE**, LastUpdatedTime `2026-10-24T10:48:26.855000+00:00`. Live IAM readback confirms the exact immutable subject; role/provider ARNs are unchanged.
- The failed publication job was rerun after this update, retaining the same verified frontend artifact and source SHA. It succeeded; the final live verification follows.

## Verified GitHub release and public delivery

- Run `40086740576`, attempt **2**, completed **success**. Both `Verify and build frontend` and `Publish frontend to AWS staging` are successful. The first job's verified artifact was retained for the failed-job rerun; no duplicate source release was dispatched.
- Build gates passed on Linux: locked `npm ci`, publisher **12/12 with zero skips**, lint, typecheck, frontend **1,310/1,310 in 76 files**, contracts check, production build, bundle regressions **3/3**, and publication-inventory preview. The build job has no AWS/OIDC permission.
- The publication job successfully acquired temporary AWS credentials through OIDC. It uploaded/verified assets, wrote the release manifest, uploaded/verified index last, completed invalidation `I8JB1CIDZ5NY5PUT68ZA8ETV98`, and verified public byte hashes and content/cache headers for **16 objects**, SPA `/inventory`, anonymous API **401**, and direct anonymous S3 **403**.
- Downloaded result artifact `staging-web-result-40086740576` reports `status: verified`, `mode: publish`, and the exact released SHA. Manifest `.releases/69ca4ed6a92df84e6f0c6df0644f99c4da31e9c2.json` records `publishedAt: 2026-10-24T10:50:29.877Z`; every file's SHA-256 and byte length equals the downloaded GitHub build artifact.
- S3 index version `fKz7WldHU_DZk3Kwul1BVxHKsdBu4xTk` has source metadata for the released commit, 439 bytes, SHA-256 `bce9a6610308f1cb41b50791e5e7a5eff5f9b09649f5152e432f72be26f33d43`, correct HTML type and revalidation cache policy. The release-manifest version is `7d1wcfAQcQL15qg7Dm7sVQ4.qDoZhnNn`.
- Independent read-only verification from the operator machine passed with `node scripts/deploy-staging-web.mjs --dist .local/staging/github-verified-web-40086740576 --source-sha 69ca4ed6a92df84e6f0c6df0644f99c4da31e9c2 --verify-only --report .local/staging/github-independent-web-verification-40086740576.json`: the same 16 objects, hashes/headers and SPA/API/S3 boundaries passed.
- Foundation and Application retain their original stack IDs and update timestamps (`2026-10-23T07:44:35.101000+00:00` and `2026-10-24T09:17:32.576000+00:00`). Only the IAM delivery stack was updated. Corrected frozen-assembly post-deployment diff reports **no differences**.

The existing >500 kB bundle warning remains. `npm ci` reported one HIGH dependency advisory; it was not remediated or accepted as resolved by this delivery task. Existing worker image HIGH findings remain separate. Overall CI remains failed at the eight recorded browser cases; no assertion, security control or opt-in guard was weakened. No new signed Cognito session/business acceptance was performed, no synthetic data was added, and no production environment was created. Concurrent user-owned theme/font edits are not in this release.

Use [the operator guide](github-staging-web.md) for the release and recovery procedure. Signed-user business acceptance and production readiness remain unverified. Existing staging worker HIGH findings remain tracked separately.

Ignored evidence is under `.local/staging/github-delivery-*`, `.local/staging/github-*40086740576*`, `.local/staging/github-*-success-20261024.log`, `.local/staging/github-ci-*-failure-20261024.log`, `.local/staging/github-immutable-trust-*`, `.local/github-delivery-cdk-20261024`, `.local/github-delivery-immutable-cdk-20261024`, `.local/github-staging-check-20261024`, `.local/github-legacy-check-20261024`, and `.local/staging/web-publish-plan-20261024.json`. These records contain identifiers and results, not credential values.
