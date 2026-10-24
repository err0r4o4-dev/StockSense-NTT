# Staging Lambda quota recheck — 2026-10-24

The user reported increasing the Lambda quota in `ap-southeast-1`. The effective account limit has not yet been verified. The existing Application/frontend deployment authorization and staging acceptance of the worker's three HIGH findings are recorded in `staging-application-2026-10-23.md`; no additional deployment approval is needed for that same scope.

## Actual checks

| Command | Outcome |
| --- | --- |
| `aws lambda get-account-settings --profile CodeEnd --region ap-southeast-1` | Sandbox could not resolve the profile. Retrying outside the sandbox reached the existing SSO configuration but failed: `Token has expired and refresh failed`. No account limits returned. |
| `aws service-quotas get-service-quota --service-code lambda --quota-code L-B99A9384 --profile CodeEnd --region ap-southeast-1` | Sandbox could not resolve the profile. Applied quota remains unverified. |
| `aws sts get-caller-identity --profile CodeEnd --region ap-southeast-1` | Sandbox could not resolve the profile. Account identity remains unverified in this session. |
| `aws sso login --profile CodeEnd --region ap-southeast-1` | Existing IAM Identity Center workflow attempted outside the sandbox; timed out after approximately 64 seconds without confirmed success. No replacement profile or authentication settings were created. |
| `npm.cmd run test --workspace @stocksense/infra` | PASS: 29 tests in 3 files. |
| `npm.cmd run build --workspace @stocksense/infra` | PASS: TypeScript `tsc --noEmit`. |

No CloudFormation deployment, stack deletion, artifact publication, inference request or application-data mutation was run. The previous Lambda quota and stack statuses remain historical evidence, not a fresh account observation. These local checks do not establish runtime readiness.

## Resume conditions

1. Complete the existing `CodeEnd` AWS SSO sign-in and verify the account matches the approved staging account before any mutation.
2. Recheck Lambda account limits and the applied regional quota, preserving reserved concurrency 2 and AWS's actual required unreserved capacity.
3. Inspect current Foundation/Bootstrap/Application status and retained failed Application resources. Review recovery before deleting any failed stack; preserve Foundation, Bootstrap, logs, data and shared resources.
4. Recheck immutable artifacts and the CDK diff, recover the previously approved Application deployment, and run public health/auth-denial smoke tests.
5. Keep real Cognito signed-session acceptance, unresolved worker CVEs and the Bedrock destination-region policy as separate open gates.
