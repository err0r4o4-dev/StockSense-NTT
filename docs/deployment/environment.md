# Environment setup

Scope: development configuration only. No roadmap implementation, deployment, AWS resource creation, production data access, commit or push. Status terms: **CONFIGURED** means the stated local check passed; **PREPARED — NEEDS VALUES** means templates/defaults exist but external values are absent; **INVALID** means validation rejected a value; **BLOCKED** means a required execution condition is unavailable; **NOT VERIFIED** means no successful runtime evidence exists. Offline validation never verifies an external integration.

## Files and loading

| Tracked template / configuration | Private local file | Actual loader |
| --- | --- | --- |
| `.env.example` | `.env` | Root Docker Compose interpolation only |
| `services/api/.env.example` | `services/api/.env.local` | Explicit `uv run --env-file`; Go reads process variables |
| `services/ai-worker/.env.example` | `services/ai-worker/.env.local` | Explicit `uv run --env-file`; Python reads process variables |
| `apps/web/.env.example` | `apps/web/.env.development.local` | Vite development mode in `apps/web` |
| `.env.test.example` | `.env.test` | Explicit `uv run --env-file` or standalone test Compose interpolation |
| `infra/aws/parameters.example.json` | An ignored file under `.local/` if needed later | CloudFormation parameter structure; **not** an environment file or automatic input to CDK |

Go/Python do not load dotenv automatically. `scripts/environment.py` only prepares files and performs offline checks; runtime loading remains with the tools above. Native API and worker use different files because both consume `PORT`. Never load API/worker/test files together. Private files are ignored by Git and excluded from Docker contexts; only placeholder templates are tracked. The frontend receives no credentials or `VITE_*` values.

From the repository root, with Python 3.12+ (the existing worker interpreter is shown):

```powershell
& services/ai-worker/.venv/Scripts/python.exe scripts/environment.py prepare
& services/ai-worker/.venv/Scripts/python.exe scripts/environment.py check
```

`prepare` exclusively creates missing files and never updates existing files, even blank ones. It generates independent 32-byte CSPRNG hex secrets using Python `secrets.token_hex(32)` and derives URL-encoded native database URLs. Local API/worker token and session secret come from the root local file; test PostgreSQL has a separate password. Subsequent preparation preserves all existing values. Changes to `.env` are **not synchronized** into existing native files: edit the relevant native file privately when configuring Cognito, rotating a secret or changing a port. Do not delete private files to synchronize configuration.

The validator accepts literal `KEY=value` / quoted values without shell expansion, duplicate keys or escape syntax. Keep these local files in that subset. It prints variable names and statuses only. Exit codes: `0` offline checks passed; `2` required values absent; `1` invalid/unreadable configuration. It is a development preflight, not a replacement for Go authentication validation, pgx parsing or live provider verification. Environment inherited by `uv`/Compose can take precedence over files; clear unrelated inherited service variables and check the **effective** process environment before running a service or test. Never dump the environment to diagnose it.

## Implemented variables

Names below come from `server.Environment`, API/migration entrypoints, `ai_worker.server`, `vite.config.ts`, Compose, docs asset routing and the test fixtures. No independent CORS, JWKS, Cognito region/pool/endpoint, model-path or callback variable is exposed by the current applications.

| Variable | Required / default | Scope and meaning |
| --- | --- | --- |
| `APP_ENV` | Local `development`; deployed API must use `production` | Production enforces HTTPS/durable encrypted sessions; every real API DB connection rejects privileged/owner roles regardless of environment |
| `APP_ORIGIN` | Required for this setup; `http://localhost:5173` | Exact browser origin and trusted origin for cookie-authenticated writes/logout; use the same hostname and port throughout |
| `PORT` | API `8080`; worker `8090` | Native service listener; Compose fixes internal ports independently of host ports |
| `DATABASE_URL` | Required restricted API URL | Non-owner, NOSUPERUSER/NOBYPASSRLS login; Compose requires an explicit URL with no owner fallback |
| `MIGRATION_DATABASE_URL` | Required root Compose migration URL | Separate owner credential, mapped only into migration container `DATABASE_URL`; `cmd/migrate` still consumes `DATABASE_URL` in its separate process |
| `MIGRATIONS_PATH` | Optional, `file://migrations` | Migration command source; run from `services/api` |
| `POSTGRES_DB`, `POSTGRES_USER` | Compose defaults `stocksense` / `stocksense` | Local container initialization only; native PostgreSQL must be provisioned separately |
| `POSTGRES_PASSWORD` | Required, generated locally | Local database credential; test instance has a separate password |
| `POSTGRES_RUNTIME_PASSWORD` | Generated only for new root configurations | Separate password used to provision `stocksense_runtime`; never injected into API or worker environment |
| `POSTGRES_PORT` | Development `5432`; dedicated test `55433` | Published loopback port; `POSTGRES_*` are not pgx/Go loader inputs |
| `WEB_PORT`, `AI_WORKER_PORT` | Compose host `5173`, `8090` | Change `APP_ORIGIN`/native URLs as appropriate when changing ports |
| `AI_WORKER_URL` | Required for forecasts, native `http://127.0.0.1:8090` | Compose fixes API worker target to `http://ai-worker:8090`; changing the root file's similarly named value does not override that mapping |
| `AI_WORKER_TOKEN` | Required for forecast authentication; generated | Shared by API and worker, never sent to browser; absent worker token rejects forecasts |
| `AI_EXPLANATION_PROVIDER` | `disabled` | Worker-only optional provider switch; keep disabled unless live inference is approved |
| `BEDROCK_LIVE_INFERENCE_ENABLED` | `false` | Worker-only paid-inference gate; must be explicitly `true` alongside the provider switch |
| `AWS_REGION` | `ap-southeast-1` | Worker-only Bedrock source Region; does not grant credentials or enable inference |
| `BEDROCK_MODEL_ID` | `global.amazon.nova-2-lite-v1:0` | Worker-only metadata-verified Nova 2 Lite inference profile; global routing may cross Regions |
| `BEDROCK_INPUT_USD_PER_MILLION_TOKENS`, `BEDROCK_OUTPUT_USD_PER_MILLION_TOKENS` | Blank until current rates are approved | Required only when the Bedrock provider is enabled; never put access keys in `.env` |
| `HOST` | Native worker `127.0.0.1`; worker source default `0.0.0.0` | Worker binding only; API has no host environment switch and binds all interfaces, so retain appropriate local firewall restrictions |
| `SESSION_SECRET` | At least 32 bytes; generated 64 hex characters | Callback signing and PostgreSQL session encryption; rotation invalidates existing sessions |
| `COGNITO_ISSUER`, `COGNITO_CLIENT_ID`, `COGNITO_DOMAIN` | **Required; blank until real resources supplied** | Exact issuer, public app client and managed-login origin; see below |
| `COGNITO_REQUIRED_SCOPES` | Optional, blank | Space-separated access-token scope checks, now forwarded by Compose; does not change authorization-request scopes |
| `API_PROXY_TARGET` | Optional source default `http://localhost:8080` | Vite server-only proxy for `/api`, `/auth`, `/docs`; browser uses same-origin paths |
| `STOCKSENSE_DOCS_DIR`, `STOCKSENSE_CONTRACTS_DIR`, `SWAGGER_UI_DIR` | Optional | Native defaults `../../docs`, `../../packages/contracts`, `../../node_modules/swagger-ui-dist`; Compose sets packaged `/app/...` paths |
| `STOCKSENSE_TEST_DATABASE_URL` | Required only for PostgreSQL integration | New isolated file fixes loopback `55433/stocksense_env_test`; tests may mutate data, create/drop schemas or migration state |
| `STOCKSENSE_TEST_WORKER_URL` | Optional, blank disables live worker test | Configure deliberately alongside matching `AI_WORKER_TOKEN` after starting a local worker |

The AI worker uses Python >=3.12 and locked dependencies in `services/ai-worker/uv.lock`. Forecast model selection/training settings live in source/request schemas, not environment variables. It has no primary database access or API callback environment setting. The synthetic generator is opt-in and is not started here.

Compose requires both explicit URL-encoded database URLs with different usernames. New preparation derives the internal runtime URL using `stocksense_runtime` and an independently generated password, and derives the migration URL using the bootstrap owner. Native API preparation uses only the runtime password; an older preserved root file without it leaves the new native API URL blank rather than copying owner credentials. Existing private files are never rewritten. Offline checks reject obvious bootstrap usernames/shared migration usernames, but actual privileges are verified at API startup. Changing initialization variables does not change credentials in an existing volume; never delete a volume to solve a mismatch.

Provision the role **after migrations and before API startup**, using `infra/local/runtime-role.sql` in a dedicated owner `psql -X -v ON_ERROR_STOP=1` process. Supply the owner connection using `PGDATABASE`/libpq environment and the separate password using `POSTGRES_RUNTIME_PASSWORD`; the script reads it with `\getenv`. It defaults `migration_role` to the actual connected owner. Do not put a secret in command arguments or logs. SQL role provisioning remains an explicit maintenance action; Compose does not automatically change roles/passwords on an existing database. On an existing migration-14 installation, migration 15 repairs receipt SELECT/INSERT privileges if the role already exists; fresh role provisioning supplies the same permissions afterwards. Migration 15 refuses downgrade (55000), retaining the security repair.

Never start this sequence against Session A/shared runtime without coordination. Replacing its URL/restarting the API remains pending. A preexisting owner URL now causes startup to fail closed; configure/provision the restricted login before replacement. Runtime roles must also lack ownership, schema CREATE, role/database creation and membership in privileged/owner roles (including NOINHERIT membership). A pool configured with a privileged login plus `SET ROLE` is rejected.

### Recover from `runtime database role must be restricted`

This startup error means PostgreSQL accepted the connection, but the API rejected
the connected role's privileges. Check the intended local configuration first:

```powershell
& services/ai-worker/.venv/Scripts/python.exe scripts/environment.py check --target compose
```

If `DATABASE_URL` and `MIGRATION_DATABASE_URL` use the same owner login, preserve
the migration URL and privately update only the runtime settings in `.env`:

- Add `POSTGRES_RUNTIME_PASSWORD` with a new independent password. Using 64 random
  hexadecimal characters avoids dotenv and URL escaping ambiguity.
- Change the username in `DATABASE_URL` to `stocksense_runtime` and its password
  to that new password (URL-encode it if it contains reserved characters). Keep
  the existing host, port, database name and connection options.
- Keep `MIGRATION_DATABASE_URL` and the bootstrap `POSTGRES_*` credentials intact.
  `environment.py prepare` deliberately does not update existing files.

For the intended local Compose database, after coordinating any shared runtime,
run migrations and then provision the runtime login. These commands retain the
existing database volume:

```powershell
docker compose up -d db
docker compose run --rm migrate
# Continue only if migrations succeed. Load the unquoted hexadecimal password
# privately from .env; do not place its value in a command argument.
$runtimeLine = Get-Content .env | Where-Object { $_ -match '^POSTGRES_RUNTIME_PASSWORD=[0-9a-fA-F]{64}$' }
if (@($runtimeLine).Count -ne 1) { throw 'Expected one unquoted 64-character hexadecimal runtime password in .env' }
$previousRuntimePassword = $env:POSTGRES_RUNTIME_PASSWORD
try {
    $env:POSTGRES_RUNTIME_PASSWORD = ($runtimeLine -split '=', 2)[1]
    Get-Content -Raw infra/local/runtime-role.sql | docker compose exec -T -e POSTGRES_RUNTIME_PASSWORD db sh -c 'exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
    if ($LASTEXITCODE -ne 0) { throw 'Runtime role provisioning failed; do not restart the API' }
} finally {
    $env:POSTGRES_RUNTIME_PASSWORD = $previousRuntimePassword
    $runtimeLine = $null
    $previousRuntimePassword = $null
}
& services/ai-worker/.venv/Scripts/python.exe scripts/environment.py check --target compose
# Continue only if the offline check succeeds.
docker compose up -d --force-recreate api
docker compose logs --tail 30 api
```

Recreation is necessary because `docker compose restart` does not reload `.env`.
The API's startup guard is the final privilege check; offline validation alone
does not prove role provisioning. If an existing `stocksense_runtime` login still
fails, inspect its ownership, schema CREATE and privileged memberships rather
than disabling the guard. Do not delete volumes or weaken RLS to recover startup.

## Real Cognito values to obtain

Use an existing approved Cognito user pool and public app client. If none exists, resource creation remains a separate approval-dependent action. AWS Console: select the intended region, then **Amazon Cognito → User pools → your pool**. Read the actual pool ID/issuer, app client ID from its application/app-client settings and the configured managed-login/custom domain. Console labels may vary; do not paste an app client secret or AWS access key into these files.

| Requirement | Actual input / derivation | Missing impact |
| --- | --- | --- |
| AWS Region and User Pool ID | Identify the real pool; issuer normally `https://cognito-idp.<region>.amazonaws.com/<actual-pool-id>` (partition-specific suffix where applicable) | Needed to obtain the issuer; no separate application region/pool env name exists |
| Issuer | `COGNITO_ISSUER`, no trailing slash | JWT issuer/JWKS configuration unavailable |
| App Client ID | `COGNITO_CLIENT_ID`; public client without generated secret | Access-token `client_id` check and code exchange unavailable |
| Managed-login domain | `COGNITO_DOMAIN`, HTTPS origin without trailing slash/path | Login/code exchange unavailable |
| Authorization endpoint | Derived `COGNITO_DOMAIN/oauth2/authorize` | No separate variable |
| Token endpoint | Derived `COGNITO_DOMAIN/oauth2/token` | No separate variable; server needs outbound HTTPS |
| JWKS | Derived `COGNITO_ISSUER/.well-known/jwks.json` | No separate `JWKS_URL` environment switch |
| Allowed callback URI | Register exact `http://localhost:5173/auth/callback` for default local setup | Login callback fails if origin/hostname/port differs |
| Allowed sign-out URI | Register exact `http://localhost:5173/` | CDK client setting; current BFF logout is trusted-origin POST `/auth/logout` and revokes the local session, without managed-login logout redirection |
| Grant/scopes | Authorization code + PKCE; existing CDK allows `openid`, `email`, `profile`; optional API-required scopes must actually occur in issued access tokens | Current BFF does not add a `scope` query parameter; validate real app-client defaults/token grants before enabling additional required scopes |
| Test user | Existing approved pool user; self-signup is disabled by prepared CDK | A real sign-in cannot be tested without an account |

Fill the three Cognito keys in `.env` for Compose and/or `services/api/.env.local` for native mode. Blank values remain intentional. No mock IDs/provider, synthetic credentials, auth bypass, weakened JWT verification or invented successful sign-in is supplied. In development the existing API returns `auth_unconfigured` for protected/auth routes; `/healthz` alone does not prove authentication works.

## Local startup

Prerequisites: Node 24/npm, Go >=1.24 per `go.mod`, Python 3.12+ with uv, PostgreSQL 16 and a real Cognito client. Dependencies already installed in this checkout can be used offline; fresh setup uses root `npm ci` and worker `uv sync --frozen`. Installing/downloads may require the host's existing network approvals.

Compose, after supplying real Cognito values:

```powershell
# Checks interpolation only; quiet avoids printing resolved secrets.
docker compose --env-file .env config --quiet
# First run migrations and provision the runtime role as described above.
# Start the API only after the restricted login has been verified.
docker compose --env-file .env up --build
```

Compose waits for DB health and runs migrations before API startup; it never seeds. Inspect the target privately before starting: migrations write data. Use it only with the intended development database. The gateway is `APP_ORIGIN`; only loopback DB/worker/gateway ports are published. Root Compose remains a development setup, not a production manifest.

Native API, in `services/api`, **only after host Go executable restrictions are resolved**:

```powershell
$env:GOCACHE = (Resolve-Path ../../.local/go-build).Path
uv run --offline --no-project --env-file .env.local -- ../../services/ai-worker/.venv/Scripts/python.exe ../../scripts/environment.py check --target api --process
# Continue only after preflight exits 0 and DATABASE_URL is the intended local DB.
uv run --offline --no-project --env-file .env.local -- go run ./cmd/api
```

Run migrations separately with `DATABASE_URL` loaded from the owner credential into a dedicated process, never from the runtime `.env.local` file. Do not retain migration credentials in the API shell. Host Go execution remains subject to Smart App Control; do not use another execution environment as an implicit workaround.

Native worker, in `services/ai-worker`, in a separate terminal:

```powershell
uv run --offline --frozen --env-file .env.local python ../../scripts/environment.py check --target worker --process
uv run --offline --frozen --env-file .env.local python -m ai_worker.server
```

Frontend, from root, in another terminal: `npm run dev -- --strictPort --host localhost`. Use `http://localhost:5173`; switching to `127.0.0.1` changes trusted origins/cookies and requires corresponding configuration/provider changes. `npm run build` produces assets; it does not configure production hosting.

## Isolated test database

`.env.test` is explicit opt-in. It points only to `127.0.0.1:55433/stocksense_env_test`, using a different user/password from development. `infra/local/compose.test.yml` is standalone, has a different Compose project name, uses tmpfs and shares no development data volume. All test data disappears when its DB container stops. Do not add existing databases/volumes to it or replace its URL with a production connection. The new preflight deliberately rejects other test names/ports and query-string host overrides; it does not change existing test suites or their historical fixtures.

```powershell
# From root; clear unrelated inherited POSTGRES_* variables first.
docker compose --env-file .env.test -f infra/local/compose.test.yml config --quiet
docker compose --env-file .env.test -f infra/local/compose.test.yml up -d --wait
```

After host Go execution is approved, in `services/api`:

```powershell
uv run --offline --no-project --env-file ../../.env.test -- ../ai-worker/.venv/Scripts/python.exe ../../scripts/environment.py check --target test --process
# Continue only on exit 0; DATABASE_URL and STOCKSENSE_TEST_DATABASE_URL must match.
uv run --offline --no-project --env-file ../../.env.test -- go run ./cmd/migrate
uv run --offline --no-project --env-file ../../.env.test -- go test ./...
```

Do not enable `STOCKSENSE_E2E=1`/`REAL_E2E=1` during ordinary checks. Existing browser fixtures use separate documented ports/databases and mock only the external identity provider; they are not live Cognito verification. No migration or integration test against an existing database was run as part of this setup.

## AWS and CI preparation

`infra/aws/parameters.example.json` lists exactly the eight `CfnParameter` names from `stocksense-stack.ts`: `AppOrigin`, `CognitoDomainPrefix`, `ApiArtifactBucket`, `ApiArtifactKey`, `DatabaseUrlSecretArn`, `AiWorkerTokenSecretArn`, `SessionSecretArn`, `AiWorkerUrl`. Every example is a placeholder. Region/account use the approved AWS/CDK CLI credential-provider context (for example an existing SSO profile), not frontend keys; the current stack is environment-agnostic and resolves region at CloudFormation deployment. No new application AWS region variable is introduced. Never store long-lived access keys here.

Before any future deployment, an authorized operator must supply approved account/region, HTTPS frontend origin, globally unique domain prefix, verified Lambda artifact location and existing Secrets Manager ARNs. These secrets contain the entire plain `SecretString` runtime DB URL, worker token and session secret respectively. Bootstrap/migration owner credentials must be separate from the restricted non-owner runtime DB secret. The stack prepares private PostgreSQL 16 (`stocksense`, generated `stocksense_admin` bootstrap secret), encryption, Multi-AZ/backups and deletion protection; no production database was configured or contacted.

Worker hosting is **not implemented by this CDK stack**. Provide an approved reachable private HTTP endpoint implementing `/forecast`; its hosting must inject the matching token and have no primary database access. SQS queue/DLQ are declared; scheduler stays **DISABLED** until a real consumer exists. CloudFront/S3 prepare frontend hosting but do not upload assets or configure approved DNS/certificates. The isolated VPC has no working managed-login token-endpoint egress; production sign-in remains blocked until an approved network design is implemented. See [aws.md](aws.md) for release requirements. Parameter values alone cannot resolve these architecture gaps.

Existing `.github/workflows/ci.yml` uses explicit disposable-only fixture credentials; they are not production secrets or live Cognito configuration. Manual-only `ubuntu-race-postgres.yml` requires administrator-provisioned GitHub Actions secret **`STOCKSENSE_CI_POSTGRES_PASSWORD`**, obtained from the repository administrator and stored in repository Actions secret settings. It is optional for local setup but required for that gate. Remote execution/source transfer still needs owner approval; nothing was triggered. See [ci.md](ci.md) and [ubuntu-race-postgres.md](ubuntu-race-postgres.md).

## Security and manual checklist

- [ ] Supply actual `COGNITO_ISSUER`, `COGNITO_CLIENT_ID`, `COGNITO_DOMAIN` in the chosen private file(s); register exact callback/sign-out URIs and verify an approved user can sign in.
- [ ] Keep generated secrets private; verify Windows file ACLs restrict secret-bearing files to the owner, required local execution identities and administrators/SYSTEM. POSIX preparation creates files with mode `0600`; Windows inherits filesystem ACLs and needs explicit review. Never paste secrets/URLs into reports, CLI arguments, tracked files, logs or `VITE_*`.
- [ ] Install/enable Docker if choosing Compose; otherwise provision a separate local PostgreSQL 16 database matching the native file. Do not touch existing `.local/pgdata` or shared data.
- [ ] Resolve the documented Go host execution restriction through administrator review or an explicitly approved execution environment; do not retry blocked executables or weaken host security.
- [ ] Clear unrelated inherited service/test variables, run preflight, then migrations only against the intended local database. Verify `/readyz`, real BFF sign-in, tenant authorization and API-to-worker forecasting before declaring integrated readiness.
- [ ] For future AWS work, obtain the eight real parameter values, approved account/region/profile, separate runtime/migration secrets, worker hosting and egress design. Obtain deployment/resource/cost approval separately.
- [ ] For remote race acceptance, have an administrator provision `STOCKSENSE_CI_POSTGRES_PASSWORD` and obtain owner approval before transferring source or triggering Actions.

Avoid `docker compose config` without `--quiet`, shell environment dumps and verbose DB diagnostics. Migration code can print driver errors, so validate privately and do not publish raw failure logs. `.gitignore` covers `.env` and `.env.*` while admitting placeholder examples; `.dockerignore` excludes private environment files. Templates must remain secret-free. Development and production must have different secrets/origins/databases.

## Validation record (2026-10-22)

Results and outstanding checks are recorded below after the environment setup checks. This is not a roadmap acceptance or production-readiness record.

| Check | Result |
| --- | --- |
| Preparation and offline checks | Five private local files created; web/worker/test CONFIGURED; Compose/API PREPARED — NEEDS VALUES for the three Cognito keys |
| Actual loading | Vite proxy loaded and zero `VITE_*`; uv-loaded worker/test process checks exit 0; uv-loaded API check exits 2 for missing Cognito |
| Frontend | `npm run build` passed, including TypeScript |
| Go | `go -C services/api build ./...` passed with project-local GOCACHE, GOPROXY=off; runtime pgx/auth parsing and Go tests BLOCKED by pre-existing host execution gate, not retried |
| Worker HTTP | `services/ai-worker/.venv/Scripts/python.exe -m pytest services/ai-worker/tests/test_http_server.py -q -o cache_dir=.local/env-pytest-cache`: 17 passed |
| Worker local startup probe | CONFIGURED: owned worker returned health 200, rejected missing token with 401 and rejected authenticated invalid JSON with 400; process terminated cleanly |
| PostgreSQL local startup probe | BLOCKED: disposable `initdb` completed and temporary directory was removed, but `pg_ctl` could not start the owned Windows cluster; no existing process/volume was touched |
| Infrastructure | `npm test --workspace @stocksense/infra`: 16 passed; `npm run build --workspace @stocksense/infra`: passed |
| CDK CLI synth | `npm run synth --workspace @stocksense/infra -- --no-lookups --quiet`: failed in tsx `os.userInfo` (`ERR_SYSTEM_ERROR`, `uv_os_get_passwd`, ENOMEM); no deployment performed |
| Docker/Compose runtime | BLOCKED: Docker command unavailable; Compose interpolation/startup NOT VERIFIED |
| Live Cognito/AWS/CI | NOT VERIFIED: no real configured identity resources, AWS deployment/hosting/network verification or remote workflow execution |

Initial parallel check attempts used an insufficient one-second command timeout and were terminated; reruns with normal bounds produced the build/test results above. Outstanding runtime limitations are retained in root `TODO.md`. Environment preparation does not advance the main development goal.
