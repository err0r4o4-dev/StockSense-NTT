# StockSense staging cost estimate — 2026-10-23

> **Capacity change 2026-10-25:** the approved full retail import now runs against `db.m7g.large` / 150 GiB, with a retained recovery snapshot and temporary import/reconciliation Fargate tasks. The `db.t4g.micro` / 20 GiB baseline and monthly total below are historical and do not estimate the current footprint. Actual invoice cost has not been measured. See [full import evidence](../data/retail-full-import-2026-10-25.md).

Budget estimate, not an AWS invoice or spending cap. **Foundation/Bootstrap, Application and the frontend now exist in Singapore `ap-southeast-1` and incur charges. After explicit user execution/cost approval, Application deployed on 2026-10-24 with one steady running worker and three alarms.** The complete staging baseline below now describes that resource footprint; the earlier approximately $71/month core estimate excluded the worker/Application alarms during rollback and is historical. Transient deployment/probe-task charges and frontend traffic are additional, not measured actual spend. Prices are USD On-Demand,730 hours/month, one DB/worker/NAT, no committed discounts/credits and no assumed free-tier eligibility. Rates were read from AWS's public price feeds/pages, not from a signed-in billing account. [Machine-readable unit-rate snapshot](staging-price-snapshot-2026-10-23.json). [Current deployment evidence](staging-application-2026-10-24.md).

**AWS Pricing Calculator:** [open the official calculator](https://calculator.aws/). A ready-to-recreate input list and the saved-estimate workflow are in [aws-pricing-calculator.md](aws-pricing-calculator.md).

## Monthly baseline

| Item | Quantity/rate | USD/month |
| --- | --- | ---: |
| Fargate Linux x86 worker | 1 vCPU × $0.05056/hour +2 GiB × $0.00553/GiB-hour, ×730 | 44.98 |
| RDS PostgreSQL16, Single-AZ | `db.t4g.micro` × $0.025/hour ×730 | 18.25 |
| RDS gp3 storage | 20 GiB × $0.138/GB-month | 2.76 |
| NAT gateway | 1 × $0.059/hour ×730 | 43.07 |
| Public IPv4 for NAT | 1 × $0.005/hour ×730 | 3.65 |
| Secrets Manager | 6 secrets × $0.40/month | 2.40 |
| Cloud Map + private DNS | 1 registered worker × $0.10 +1 hosted zone × $0.50 | 0.60 |
| CloudWatch standard alarms | 3 × $0.10/month | 0.30 |
| ECR image storage assumption | 2 GB aggregate × $0.10/GB-month | 0.20 |
| S3 Standard storage assumption | 2 GB aggregate artifacts/frontend/versions × $0.025/GB-month | 0.05 |
| **Baseline before traffic/logs/API/Cognito** | Unrounded sum116.2626 | **116.26** |

Four generated secrets: DB owner JSON, restricted-role password, worker token and session secret. Two operator-created secrets: owner URL and runtime URL. Six is the new staging footprint; reused existing secrets or other account resources change the incremental cost. DB owner secret is retained with the DB. Retained image/object versions can exceed the2 GB storage assumptions.

Exact core feeds: [Fargate/ECS](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonECS/current/ap-southeast-1/index.json), [RDS](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonRDS/current/ap-southeast-1/index.json), [NAT rates linked by the AWS VPC page](https://b0.p.awsstatic.com/pricing/2.0/meteredUnitMaps/ec2/USD/current/natgateway.json), [IPv4/VPC](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonVPC/current/ap-southeast-1/index.json), [Secrets Manager](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSSecretsManager/current/ap-southeast-1/index.json), [Cloud Map](https://aws.amazon.com/cloud-map/pricing/), [ECR](https://aws.amazon.com/ecr/pricing/), [S3](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/ap-southeast-1/index.json).

Feed publications observed: ECS2026-10-19; RDS2026-10-20; VPC2026-10-16; NAT2026-10-15; Secrets2026-09-11; CloudWatch2026-10-07; Lambda2026-10-22; API Gateway2026-10-13; S32026-10-15. These are source publication dates, not guarantees that a future bill has the same rates. RDS estimate uses the actual `InstanceUsage` SKU, not the equally priced unused-capacity-reservation SKU.

## Example of light staging traffic

These are **usage assumptions**, not measured demand.100,000 API invocations/month at an assumed mean500 ms and1 GiB,10 GB NAT-processed traffic,1 GB logs ingested,10 GB viewer transfer, at most100 monthly test users. Forecast invocations can take much longer than500 ms; substitute measured duration before cost approval if they dominate calls.

| Item | Calculation/assumption | Additional USD/month |
| --- | --- | ---: |
| Lambda arm64 duration | 100,000 ×0.5 seconds ×1 GiB × $0.0000133334/GB-second | 0.67 |
| Lambda requests | 100,000 × $0.20/million | 0.02 |
| HTTP API requests | 100,000 × $1.25/million | 0.13 |
| NAT processing | 10 GB × $0.059/GB, in addition to hourly NAT | 0.59 |
| Standard logs | 1 GB × $0.70 ingestion + up to1 GB-month × $0.03 storage | 0.73 |
| CloudFront transfer/functions/requests | Conservative allowance for10 GB viewer transfer and low request volume; viewer location and free allocations matter | 1–3 |
| Cognito test users | 0–100 users; allowance up to100 × $0.020 for Plus, excluding SMS/email | 0–2 |
| DNS, secrets API calls, S3 requests and transfer | Small allowance; includes possible cross-AZ traffic through the single NAT | 1–3 |
| Occasional migration task | 0.5 vCPU/1 GiB; one hour costs about $0.03081 | under0.10 |

**Plan for roughly $120–140/month before tax; propose a $150/month alert budget.** This range includes modest headroom over the stated light-use example, not unlimited traffic. Alarms/Budgets are not automatic spending stops and notification recipients have not been configured.

Sources for usage costs: [Lambda unit rates](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSLambda/current/ap-southeast-1/index.json), [HTTP API rates](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonApiGateway/current/ap-southeast-1/index.json), [CloudWatch rates](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonCloudWatch/current/ap-southeast-1/index.json), [CloudFront PAYG](https://aws.amazon.com/cloudfront/pricing/pay-as-you-go/), [Cognito pricing](https://aws.amazon.com/cognito/pricing/). The selected pool's tier/free allocation must be checked before deployment. Free allocations can reduce the invoice; no free credits were subtracted from this conservative model.

## Thai baht and saving options

At an **illustrative**35 THB/USD (not a retrieved FX quote), $120–140 is about **4,200–4,900 THB/month**, and $150 is5,250 THB. Card/billing conversion, taxes and account billing jurisdiction can change the total; no VAT rate was assumed.

Worker compute only during8 hours ×22 days =176 hours would cost about **$10.85/month**, saving about **$34.14/month** compared with730 hours. This requires explicitly scaling the worker down/up and waiting for readiness; forecasts cannot work while it is stopped. It does **not** stop NAT/RDS/storage/secrets billing. No shutdown scheduler was added. Changing away from NAT requires a separate architecture decision; the current BFF needs public Cognito OAuth HTTPS access.

For initial approval use monthly budget $150, agree alert thresholds such as $100/$125/$150 and review actual cost daily during the first week. Notifications or billing changes require account/recipient approval. No reserved commitment, Savings Plan or paid support purchase is recommended for this short staging experiment.

## Exclusions and limits

- No custom domain/registration/public Route53 zone/ACM deployment, ALB, SQS, Scheduler, SageMaker, interface endpoints, RDS Proxy, enhanced ECR scanning or custom KMS key is in this source profile. The private Cloud Map zone is included.
- Unbounded use, repeated image pulls/builds through NAT, extra snapshots/backups beyond included allowance, retained data/versions, RDS CPU-credit surplus, extra I/O/storage, DNS health checks, SMS/SES, custom logs/metrics/insights, optional security services and paid support are additional when used. The database is on a current PostgreSQL major; Extended Support was not budgeted.
- Local image builds, migration runs and artifact publication have now run. Their actual storage/transfer/request costs were not measured. Multiple reviewed candidate images remain retained in ECR; bootstrap storage/transfer and any approved remote CI charges require account-specific review.
- One NAT across two application AZs can incur cross-AZ transfer and is a single egress failure point. Single-AZ RDS and one worker are not a production availability design.
- Retained resources keep charging after an application stop/removal. Cleanup requires a separately reviewed backup/data-retention decision; do not assume stack deletion means a zero bill.
