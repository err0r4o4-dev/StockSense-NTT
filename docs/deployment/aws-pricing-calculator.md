# StockSense AWS pricing estimate

เปิด [AWS Pricing Calculator](https://calculator.aws/) เพื่อสร้าง estimate ที่ผูกกับบัญชีและสมมติฐานล่าสุดของคุณ

## Current staging estimate

The reviewed StockSense staging profile uses Singapore (`ap-southeast-1`), On-Demand pricing, 730 hours/month, and no credits, committed discounts or free-tier deductions.

- Baseline resources: approximately **$116.26/month** before traffic, logs, API usage and Cognito usage.
- Light staging usage: plan for approximately **$120–140/month** before tax and usage variation.
- Suggested budget alert: **$150/month**. An alert does not stop AWS spend.

The full itemized assumptions and source rates are in [staging-costs-2026-10-23.md](staging-costs-2026-10-23.md). This is a budget estimate, not an invoice or spending cap.

## Calculator inputs

Use these inputs when recreating the estimate in AWS Pricing Calculator:

| Service | StockSense staging assumption |
| --- | --- |
| Amazon ECS/Fargate | 1 Linux x86 task, 1 vCPU, 2 GiB, 730 hours/month |
| Amazon RDS for PostgreSQL | `db.t4g.micro`, Single-AZ, 20 GiB gp3 |
| NAT Gateway and public IPv4 | 1 gateway and 1 public IPv4, 730 hours/month |
| AWS Secrets Manager | 6 secrets |
| AWS Cloud Map/private DNS | 1 registered worker and 1 hosted zone |
| Amazon CloudWatch | 3 standard alarms |
| Amazon ECR | 2 GiB aggregate image storage |
| Amazon S3 | 2 GiB aggregate artifact/frontend/version storage |
| Optional usage | 100,000 API/Lambda requests, 10 GB NAT processing, 1 GB logs and 10 GB CloudFront viewer transfer per month |

The optional usage row is a planning scenario. Replace it with measured demand before approving a budget. Add tax, data transfer, backups, retained versions, SMS/email, monitoring and other services only when the deployment uses them.

## Save or share an estimate

The calculator's saved estimate URL is created by AWS after the estimate is built. After entering the values above, use **Save and share** in the calculator and keep that generated URL with the account-specific review. Do not treat a saved estimate as deployment approval.

Related links: [AWS Budgets](https://console.aws.amazon.com/billing/home#/budgets), [staging setup and value sources](staging-setup.md), and [AWS staging runbook](staging.md).
