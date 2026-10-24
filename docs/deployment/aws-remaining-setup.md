# Remaining AWS setup and release inputs

The application already uses private PostgreSQL/RDS, Lambda/API Gateway, private ECS/Fargate forecasting, Cognito and private S3/CloudFront. Staging is available at https://d2j4h8wckxlww0.cloudfront.net. The live frontend source header was rechecked on 2026-10-25 Bangkok time and remains `d4bc7a349929bda8d23140fe0a2c411af927b03e`; local committed source `c49a0eb` and in-progress workspace edits are not deployed. See the [submission readiness evidence](submission-readiness-2026-10-25.md) for current checks and the signed-session handoff. The manual [frontend deployment](github-staging-web.md) and [backend artifact preparation](github-staging-backend.md) have different responsibilities. A prepared backend artifact does not change the application.

## Next runtime release

Keep the existing source and immutable artifacts selected until signed-session acceptance and image findings are resolved. Live PostgreSQL is version 16, clean; source `69ca4ed` already contains migration 17. Before selecting a new backend, review its required schema and compatibility with the old API, take and verify a recovery point, review the migration and operator-only owner task, then update the Application using ordinary CloudFormation. Retain the previous Lambda S3 version and worker digest. An API rollback must be compatible with the upgraded schema; never assume a database downgrade is safe. The GitHub publisher deliberately has no owner credentials, ECS execution or application update permissions.

Signed acceptance requires a designated staging administrator and a separate branch-restricted identity. Use fresh interactive Cognito login and an agreed staging test organization/data set to verify membership, tenant/branch denial, receipt limits, same-key replay, transaction/ledger consistency and forecast calls. Current health checks do not establish those behaviors. No identity is chosen from the existing user pool and no operational data is fabricated.

## Optional access from a PostgreSQL desktop client

Proposed setup: a small private, SSM-managed administrative EC2 host in the existing VPC, with no public IP, inbound SSH or database exposure. Give its security group access only to RDS port 5432; let Systems Manager use the existing NAT egress. Use an IAM-authorized SSM remote-host port-forward session, a dedicated read-only PostgreSQL login and RDS certificate verification (`sslmode=verify-full` with a hostname mapping appropriate to the tunnel). Do not share the database owner secret or use runtime credentials as a human account.

This is a proposed additional administrative facility, not a missing application connection. It has not been provisioned. Before enabling it, identify the human IAM principal and required database permissions; price the chosen host and operating hours. A managed query/tunnel facility should not be created merely to make private RDS public.

## Production proposal

Use dedicated production stacks and data/secrets, a separate deployment identity and explicit production release approval. Prefer a separate AWS account for production isolation. Preserve private PostgreSQL and worker networking, Cognito signature/scope validation, RLS and immutable artifacts. Production should have tested automated backups and restore, suitable Multi-AZ availability and alarms delivered to an agreed recipient before it accepts business operations. Choose the availability/capacity tier using measured workload and acceptable recovery time, then obtain a current regional price estimate; the existing $120–140/month figure is the historical small-staging estimate, not a production quote or spending cap.

Inputs still needed for a concrete production deployment: target AWS account, public hostname/domain ownership (or acceptance of the AWS default hostname), recovery/availability expectations, administrator/test identities and notification/budget destination. Domain registration, production resources, message delivery and persistent monitoring have not been activated by the artifact pipeline.

## Existing acceptance work

The known full-CI browser failures remain separate from artifact delivery; preserve their business/security assertions when fixing them. Worker HIGH findings remain unresolved until fixed packages or a separately reviewed runtime change pass new scans and regressions. Python dependency vulnerability coverage requires a separate check beyond ECR basic OS-package scanning. No further paid Bedrock inference or synthetic/business seed was run in this task.
