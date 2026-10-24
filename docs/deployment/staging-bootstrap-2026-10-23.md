# AWS staging bootstrap evidence — 2026-10-23

Foundation and Bootstrap are deployed in account `163362228763`, `ap-southeast-1`. This document records the bootstrap checkpoint. Since that checkpoint, the user explicitly authorized Application/frontend deployment accepting the worker's three HIGH findings. Application creation failed on Lambda account concurrency and reached `ROLLBACK_COMPLETE`; frontend publication and 18/18 static-delivery checks succeeded. See [Application attempt and recovery](staging-application-2026-10-23.md) for current state. RDS, NAT, storage and secrets incur charges; see the [cost estimate](staging-costs-2026-10-23.md).

## Verified AWS state

- Foundation: `CREATE_COMPLETE`; CDK diff showed no Foundation changes.
- Bootstrap: `UPDATE_COMPLETE`, task-definition revision 3.
- Migration task `082246b9981345a79a919427e27f79df`: exited 0; log `database migrations are current`.
- Read-only verification task `b770b72d7ddd48c7ac3728e9d378894d`: `STOPPED`, exited 0; `schema_migrations=16|false`. Actual `stocksense_runtime` login over verified TLS passed the production startup privilege query, restricted flags, receipt SELECT/INSERT and mutation denials, append-only grants and FORCE RLS checks.
- Both tasks used private application subnets and the migration security group, with public IP disabled. Secrets were injected by ECS, not passed in overrides.
- Owner URL and runtime URL use separate Secrets Manager secrets. Runtime URL was created only after actual restricted login passed. Parameter files contain ARNs only; complete URLs/passwords are not written into repository configuration.
- Existing public Cognito code-flow client in `us-east-1` now includes `https://d2j4h8wckxlww0.cloudfront.net/auth/callback` and logout URL `https://d2j4h8wckxlww0.cloudfront.net/`. The localhost callback and existing client settings/scopes were preserved. No user was created or password changed.
- At this bootstrap checkpoint, `StockSenseStagingApplication` did not exist and ECS `list-services` returned an empty list. The later authorized deployment attempt and rollback are recorded separately above.

## Artifact records

| Artifact | Immutable identifier | Verification |
| --- | --- | --- |
| Migration image | `sha256:c3892260db0e424aecc7409e68d8c74898a7cfb6d5cfacec598ba65dac7313a0` | Linux amd64; non-root runtime; 16 migrations; ECR basic scan COMPLETE with no findings |
| Worker candidate | `sha256:95035156dbeaf7d488fe4b3f84d53d62e94feae0109795349ad757c9ac0b7559` | Linux amd64; 56 tests passed against installed image dependencies; not running on AWS |
| Lambda ZIP | SHA-256 `0808db42a961d18cbfc1c7e2f540f1cbce088afe47f1d03ae59d45c4b16c0c11`; S3 version `t9osdxOy92JXNoU9BmB45261kGdgClx2` | Root `bootstrap` executable is Linux arm64 ELF; ZIP contains the pinned RDS CA bundle; S3 checksum recorded |

Worker basic scan: HIGH=3, MEDIUM=9, LOW=3. The HIGH findings are `CVE-2026-19499` and `CVE-2026-5435` in glibc, plus `CVE-2026-85091` in zlib. No fix newer than the installed packages was available from the candidate's configured Debian repositories. This is an OS-package scan; Python/application dependency vulnerability coverage and exploitability are not established by it. A bookworm candidate was built/tested but produced HIGH=7/MEDIUM=4/LOW=2, so its Dockerfile change was reverted and it is not selected. Both images remain retained; no unapproved resource cleanup was performed.

## Deployment defects fixed and checked

1. CDK treated unresolved digest parameters as tags, yielding `repository:sha256:...`. Both migration and worker references now explicitly use `repository@sha256:...`, retaining repository-scoped ECR pull grants. The regression first failed for both references, then passed.
2. RDS owner is not a PostgreSQL superuser; changing even `NOSUPERUSER` via ALTER ROLE failed. Bootstrap now rejects an existing SUPERUSER/BYPASSRLS/REPLICATION role before changing only the attributes the owner may manage. Disposable PostgreSQL 16 regression covers fresh and repeated provisioning with a non-superuser CREATEROLE/CREATEDB owner, plus all three unsafe-role rejection controls.
3. Lambda packaging attempted ZIP creation in missing `/out`. It now creates that directory and exports only the ZIP from a scratch stage. The script now checks Docker exit code before accepting any artifact; a stale-ZIP failure control failed before the fix and passed afterwards.
4. The RDS CA checksum pin was corrected after repeated verified-HTTPS retrieval from the official AWS truststore, PEM inspection and line-ending checks. Build/runtime TLS verification remains enabled. Official bundle SHA-256 is `90a6f1a7978a1b1b096dca6c57511ca48d3b8cf052f8e704baf358f34ea2f21b`.

## Checks and remaining gates

Executed successfully:

- `npm run test --workspace @stocksense/infra`: 29/29.
- `npm run build --workspace @stocksense/infra`.
- `STOCKSENSE_BOOTSTRAP_DOCKER_TEST=1 node --test scripts/test_runtime_role_bootstrap.mjs`: 1 integration scenario, including fresh/idempotent and unsafe-role controls, passed; owned container removed.
- Worker image `python -m pytest`: 56/56. The alternate bookworm image also passed 56/56 but was rejected as the selected candidate on scan results.
- `scripts/package-lambda.ps1 -OutputDirectory .local/staging/lambda-artifact`, ELF/ZIP permissions/trust inspection and checksum upload.
- `npm run build --workspace @stocksense/web`: passed with Vite's existing >500 kB chunk warning.
- Strict staging and legacy synth via repository scripts, CDK diffs, `git diff --check`.

Local ignored records: `foundation-outputs.json`, `bootstrap-outputs.json`, `parameters.staging-bootstrap.private.json`, `parameters.staging-application.private.json`, `lambda-artifact-record.json`, `worker-scan.json`, `worker-dependencies.txt`, `application-diff.txt` and Cognito before/update/verified metadata, all under `.local/staging/`. Complete secret values are not in these records.

Application deployment authorization and the staging disposition for the worker findings have since been supplied. Resume after resolving the Lambda account quota blocker documented in the Application evidence. A designated Cognito test identity/manual login is still required; the existing pool user was not assumed to be a test account. After Application is ready, execute health/auth/tenant/branch/receipt/idempotency/forecast smoke tests. Read-only database configuration checks do not establish actual cross-tenant runtime denial, signed-session behavior, stock mutations, live worker behavior or production readiness. No synthetic data was inserted into staging, and no browser or end-to-end signed Go acceptance was performed.
