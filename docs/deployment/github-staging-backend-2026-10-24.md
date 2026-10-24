# Staging backend artifact delivery — 2026-10-24

The user approved continuing AWS staging work and costs while excluding deployment of the latest local application changes. This task adds manual backend **artifact preparation**, using the existing source `69ca4ed6a92df84e6f0c6df0644f99c4da31e9c2` for execution checks. It does not update a running Lambda, ECS service, frontend or database. See [operator instructions](github-staging-backend.md).

## Verified infrastructure and controls

- `StockSenseStagingBackendDelivery` deployed successfully using an independently reviewed, frozen IAM-only assembly. Template SHA-256: `98ec10da396a220c524261c422d56c693d92602635abec40aceb1633c65ba3c5`. Stack ID ends `c9751500-cfc0-11f1-9da3-02fffd3e70f1`.
- Its role is `arn:aws:iam::163362228763:role/StockSenseStagingBackendD-BackendArtifactPublisherA-ntPSYEek90g1`. Actual IAM trust and inline policy match the reviewed exact immutable repository/develop identity, STS audience, staging S3 prefix and two ECR repositories. GitHub variable `STAGING_BACKEND_ARTIFACT_ROLE_ARN` is configured. The frontend role is unchanged.
- Before/after snapshots confirm all four existing staging stack IDs, statuses and update times are unchanged. The application remains on the previous immutable Lambda code checksum and ECS task-definition revision 2; worker desired/running=1, pending=0, rollout COMPLETED.
- Public verification passed **19/19**: all 16 frontend objects still match the deployed source-69 manifest hashes/sizes/cache headers; health=200, anonymous identity=401, login=302. No signed user was used and no business data was written.
- Pipeline files only were published from an isolated clone to `develop` commit `a99760f5a302056e5b94cfe73a82182c4afbb879`. Workflow-only registration on `main` is `23a9e97bed33629416f6d1bc22577e32b25f0620`. No application merge was performed. Concurrent local UI changes were preserved; another session updated the repository during this work, so the initial “local ahead 8” observation is historical.

## Commands and observed outcomes

| Check | Actual outcome |
| --- | --- |
| `node --test scripts/test_publish_staging_backend.mjs` | 8/8 PASS after RED/GREEN development. Includes tamper/extra-file/source/run/component rejection, account denial, conditional immutable S3 publication and checksum/version failure, strict image-scan rejection and bounded initialization retries. |
| `npm.cmd run test --workspace @stocksense/infra -- --maxWorkers=1` | 38/38 PASS. |
| `npm.cmd run build --workspace @stocksense/infra` | PASS. |
| `npm.cmd run synth --workspace @stocksense/infra -- --quiet --output ../../.local/staging-backend-delivery-cdk -c deployment=staging-backend-delivery` | Sandbox initially failed in `tsx` Windows `userInfo` with `uv_os_get_passwd ENOMEM`; authorized ordinary execution passed strict synth. Existing CDK feature-flag notice remains. |
| `npm.cmd run cdk --workspace @stocksense/infra -- diff StockSenseStagingBackendDelivery --app ../../.local/staging-backend-delivery-cdk --profile CodeEnd --region ap-southeast-1 --no-change-set` | PASS: one dedicated IAM role and policy only, no existing-stack changes. |
| Ordinary CDK deploy of that assembly with `--exclusively` | Exit 0; actual IAM role/policy read back and checked. |
| Legacy/staging strict synth after adding the entrypoint profile; post-deployment backend delivery diff | PASS: both prior profiles synth; installed delivery stack has zero differences. |
| Independent read-only review, including exact-role and bounded scan-retry deltas | No material findings. Reviewer did not claim live CI/AWS execution. |
| First API preparation run `40108072209` | FAILED before publication: root-owned Go container rejected runner-owned Git checkout (`error obtaining VCS status`, exit 128). No tests were bypassed and the publication job was skipped. |
| Second API preparation run `40108280444` | Formatting, vet, build and PostgreSQL race tests PASSED; ZIP build FAILED with ARM64 `exec format error` on the original amd64 runner. Publication was skipped. |

The VCS ownership issue was corrected in pipeline-only `develop` commit `8d17bcf` by using the runner UID/GID and container-local Go caches. No persistent Git safe-directory configuration or build-verification bypass was introduced. The architecture mismatch was corrected in `89556a6` by selecting a native `ubuntu-24.04-arm` runner for API builds; worker/migration retain amd64. All three artifact paths completed with the final outcomes below.

### Actual API artifact preparation

[API run 40108752458](https://github.com/err0r4o4-dev/StockSense-NTT/actions/runs/40108752458) SUCCEEDED: formatting, Go vet/build, isolated PostgreSQL migrations and race tests, native ARM64 ZIP build, bundle validation and OIDC/S3 publication. Report status is `PREPARED`, `deployed: false`. ZIP SHA-256 is `4240e6e681fb6595ae538fac7196031dba305466d77e9bc06f7b0e605cbd192a`, 9,783,354 bytes.

An independent download of S3 object `staging-releases/69ca4ed6a92df84e6f0c6df0644f99c4da31e9c2/40108752458-1/api/bootstrap.zip`, version `hJk_zZi_YGQMh7vweit7K2cdl0wM8s5q`, matches that hash. Its `bootstrap` entry has ELF magic and machine 183 (AArch64); `rds-ca-bundle.pem` is present. The executable was inspected, not executed on Windows. The GitHub result also equals S3 `.../api/release.json`, version `oaKW83_8vkaby.gEu49itrc25kqch8qO`. A final comparison confirms all four original staging stacks still have their initial IDs, statuses and update timestamps.

### Actual worker publication gate

[Worker run 40108136485](https://github.com/err0r4o4-dev/StockSense-NTT/actions/runs/40108136485) completed its credential-free build and **79/79** Python tests; `pip check` found no broken requirements. The separate publication job successfully assumed the new OIDC role, pushed image digest `sha256:f498a112e94278bc2db478608bdc8b10172ee890e2d5f13da4574f4e7d800714` and obtained a completed ECR scan with HIGH=3, MEDIUM=9, LOW=3. The workflow deliberately failed at the image scan gate and wrote `status: REJECTED`, `deployed: false`. This is successful verification of the rejection control, not an accepted worker release.

The downloaded GitHub report exactly matches S3 `staging-releases/69ca4ed6a92df84e6f0c6df0644f99c4da31e9c2/40108136485-1/worker/release.json`, version `67vDXxNsn5p4XWxmtQnV9FXPElRVY._p`. The running worker still uses its original approved digest.

### Actual migration artifact preparation

[Migration run 40108487838](https://github.com/err0r4o4-dev/StockSense-NTT/actions/runs/40108487838) SUCCEEDED: formatting, Go vet/build, isolated PostgreSQL migrations and the Go race suite passed, then the migration image built and was archived through the dedicated OIDC job. Completed ECR basic scan returned empty finding counts for digest `sha256:08aa9b0cb78b76dbc529d7e30df0c82e7b88605898102c201f490c84d01c96e1`. This establishes the basic scan result, not absence of all vulnerabilities or permission to execute migrations.

The GitHub report matches S3 `staging-releases/69ca4ed6a92df84e6f0c6df0644f99c4da31e9c2/40108487838-1/migration/release.json`, version `HFrw18Z0j60LLc.twGEri_OrEf0gNNqU`, with `PREPARED` and `deployed: false`. No migration container was started with RDS credentials. Go's opt-in browser/live-worker fixtures were not enabled; signed staging acceptance is still open.

The actual log exposed an unsupported `allowed-account-ids` input in the inherited pinned credentials action. This ignored input was removed from the new backend workflow. Account enforcement uses the independently tested publisher's real `sts:GetCallerIdentity` check before any artifact write, plus exact account/role equality and the IAM trust boundary. Existing Node-20-action-on-Node-24 deprecation notices remain. Publisher regressions are also added to the normal Node CI job.

## Worker vulnerability disposition

Fresh ECR basic scan on **2026-10-24 15:29:02 UTC / 22:29:02 Bangkok** completed for the deployed Linux amd64 child digest `sha256:f8881e434e3967fcdd803bb81cd2630733a427a32a8e20375f8e20850afb55ef`. Counts remain HIGH=3, MEDIUM=9, LOW=3, CRITICAL=0. HIGH findings remain `CVE-2026-19499`, `CVE-2026-5435` (glibc) and `CVE-2026-85091` (zlib).

A disposable container from the exact deployed index `sha256:95035156dbeaf7d488fe4b3f84d53d62e94feae0109795349ad757c9ac0b7559` ran `apt-get update`, `apt-cache policy` and a simulated package-only upgrade. Installed/candidate versions remain libc6/libc-bin `2.41-12+deb13u4` and zlib1g `1:1.3.dfsg+really1.3.1-1+b1`; zero targeted upgrades are available from its configured Debian trixie repositories. This does not prove that every alternative distribution/runtime lacks fixes. No unreviewed distribution migration or runtime replacement was attempted. The findings remain unresolved, and new image preparation does not inherit the earlier staging exception.

## Remaining acceptance boundaries

Actual API and migration preparation proves the tested build/storage/OIDC paths; the worker rejection proves its image scan gate. The final removal of an ignored action input and additive Node CI regression step were verified locally and independently reviewed; the cited manual runs use controls before that warning-only cleanup. No remote database migration, schema rollback, owner-secret access, paid inference, synthetic seed, production provisioning or interactive RDS access was performed. Signed Cognito/tenant/branch/receipt/idempotency/forecast acceptance still requires designated administrator/restricted identities. Full CI `40108052373` passed its API, Node, worker and synthetic jobs but FAILED browser integration: **8 failed, 1 passed, 55 skipped**, preserving the existing navigation/selector/text failures. It is not a green full-system acceptance. Production recovery/topology, notification/budget destinations and optional private RDS administration remain open; [the concrete next-setup proposal](aws-remaining-setup.md) lists their required inputs without creating resources.

Ignored evidence: `.local/staging/{worker-rescan-20261024.json,worker-package-preflight-20261024.txt,backend-before-stacks-20261024.json,backend-after-stacks-20261024.json,backend-final-stacks-20261024.json,backend-delivery-role-20261024.json,backend-delivery-policy-20261024.json,backend-public-smoke-20261024.json,backend-lambda-state-20261024.json,backend-worker-state-20261024.json,backend-api-first-failure-40108072209.log,backend-api-build-failure-40108280444.log,backend-full-ci-failure-40108052373.log}`. Per-run `backend-{api,worker,migration}-result-*`, `backend-*-run-*.log`, S3 report readbacks and `backend-api-verified-40108752458.zip` retain the final reports/logs/artifact. The frozen assembly is `.local/staging-backend-delivery-cdk/`; isolated publishing checkout is `.local/staging-backend-github-20261024/`.
