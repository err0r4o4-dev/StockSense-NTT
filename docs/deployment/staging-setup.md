# Staging setup wizard and AWS value sources

Current retail-import capacity differs from the original small staging profile: RDS is `db.m7g.large` / 150 GiB after the approved 2026-10-25 capacity change. See [the active import and reconciliation record](../data/retail-full-import-2026-10-25.md).

The local wizard is `npm run staging:setup`. It collects only the AWS profile, region, existing Cognito identifiers, scopes and a budget target. It writes the selection to `.local/staging/setup.json` (already ignored by Git), performs an optional local CDK synth, and prints the ordered Foundation → Bootstrap → Application flow. It does not deploy, upload, create secrets, or print credentials.

Run it interactively after signing in with AWS IAM Identity Center:

```powershell
aws configure sso
aws sso login --profile <named-profile>
npm run staging:setup
```

Use `--validate-cognito` to check OIDC discovery and JWKS over HTTPS, and add `--diff` only when you explicitly want a read-only Foundation diff against the selected account. The check verifies metadata and signing keys only; it never asks for or prints a password, cookie, token, database URL, or access key. Use `--no-synth` only when CDK is unavailable locally. The wizard deliberately refuses `--access-key-id`, `--secret-access-key`, and `--session-token` options. Use short-lived SSO or assumed-role credentials instead.

## Where to obtain each value

| Value | Where to get it | What to enter or record | Official source |
| --- | --- | --- | --- |
| AWS profile | AWS CLI after IAM Identity Center setup | The named profile passed to `aws sso login --profile ...` | [AWS CLI configure SSO](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sso.html) |
| AWS account ID | AWS Console account menu, or `aws sts get-caller-identity --profile <profile>` | 12-digit account ID; do not paste credentials | [STS get-caller-identity](https://docs.aws.amazon.com/cli/latest/reference/sts/get-caller-identity.html) |
| AWS region | The region selector in the console | For example `ap-southeast-1`; choose one region for all regional resources | [AWS Regions](https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-regions.html) |
| Cognito issuer | Cognito Console → **User pools** → select the existing staging pool → **Overview** | `https://cognito-idp.<region>.amazonaws.com/<user-pool-id>`; if copied, the wizard also accepts and strips a trailing slash or `/.well-known/openid-configuration` | [Cognito user pools](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools.html) |
| Cognito public client ID | Selected user pool → **App clients** → existing public client | The client ID only. Use a client configured for authorization code + PKCE; this profile must not receive a client secret | [Cognito app clients](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-client-apps.html) |
| Cognito domain | Selected user pool → **Branding** / **Managed login** → domain | HTTPS origin without a trailing slash, for example `https://<domain>.auth.<region>.amazoncognito.com` | [Cognito managed login](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-managed-login.html) |
| Required scopes | The selected app client's allowed OAuth scopes and the API authorization decision | Space-separated scopes, or empty; review before deployment | [Cognito OAuth 2.0](https://docs.aws.amazon.com/cognito/latest/developerguide/authorization-endpoint.html) |
| Monthly budget | Billing Console → **Budgets** → **Create budget** | Suggested alert is USD 150 for this small staging estimate; an alert does not stop spend | [AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html) |
| AWS pricing estimate | [AWS Pricing Calculator](https://calculator.aws/) | Recreate the Singapore staging inputs and save an account-specific estimate | [StockSense calculator inputs](aws-pricing-calculator.md) |

The issuer, client ID and domain must refer to an **existing** staging pool/client/domain. This CDK profile never creates or changes Cognito resources. After the Foundation stack exists, register exactly the generated CloudFront origin plus `/auth/callback` and `/` as callback/sign-out URLs in that existing client through a separately reviewed identity change.

## Values that exist only after Foundation

Do not invent these values before the first stack. Deploying `StockSenseStagingFoundation` is the point at which CloudFormation creates the private infrastructure and emits outputs. Inspect outputs in the CloudFormation console or with `aws cloudformation describe-stacks`; keep complete secret values in the approved private operator process only.

| Value needed later | Source after Foundation | Handling rule |
| --- | --- | --- |
| RDS endpoint, database name and owner secret ARN | CloudFormation outputs for `StockSenseStagingFoundation`; RDS console → **Connectivity & security** and **Master credentials** secret | Endpoint is not a password. Never paste the owner secret value into chat or a parameter file. |
| Runtime password secret ARN and worker/session secret ARNs | CloudFormation outputs; Secrets Manager console → selected secret → **ARN** | The application receives only the restricted runtime URL secret, worker token and session secret. Keep owner/migration URL separate. |
| Restricted runtime URL and separate owner migration URL | Create through the reviewed private bootstrap process after the runtime role exists | Store the complete TLS URL in Secrets Manager; do not put it in `.local/staging/setup.json`, shell history, task overrides or logs. |
| Frontend bucket, artifacts bucket, CloudFront distribution ID/domain and API endpoint | Foundation CloudFormation outputs; S3/CloudFront consoles | Record names/URLs only. Upload reviewed assets after artifact approval. |
| Worker and migration ECR repository URI | Foundation CloudFormation outputs; ECR console → **Repositories** | Push reviewed images, then record immutable `sha256:` digests. Never deploy `latest`. |
| Lambda artifact key and S3 object version | S3 artifacts bucket after the reviewed arm64 zip upload | Record the object key and immutable version ID in the private application parameter file. |
| Worker and migration image digests | ECR image details after push, or a reviewed local image manifest | Use the full lowercase `sha256:<64 hex>` digest. |

The complete sequence is documented in [the staging runbook](staging.md), including the separate owner/runtime database credentials, migration task gate, Cognito callback registration, artifact provenance and smoke tests. The cost model is in [staging-costs-2026-10-23.md](staging-costs-2026-10-23.md). No AWS resource is created by preparing or running the wizard without a separate, account-specific deployment decision.
