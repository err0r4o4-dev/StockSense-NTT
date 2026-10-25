# Daily forecast deployment — 2026-10-25

The private daily forecast path is deployed in AWS account `163362228763`, region `ap-southeast-1`.

| Check | Result |
| --- | --- |
| Lambda stack | `StockSenseStagingForecast` — `UPDATE_COMPLETE` |
| Lambda | Active, `provided.al2023`, arm64, VPC attached |
| Artifact | SHA-256 `a9969e6b1c3e2ccdb387b49ddc88efd7f375655c632de5d73e9a4ec841b36586`; S3 object version is immutable |
| Schedule | Enabled, `cron(15 7 * * ? *)`, `Asia/Bangkok` |
| Retry/failure handling | Scheduler retries twice; Lambda failure destination and SQS DLQ are configured |
| Preview invocation | Passed: 1 organization, 3 series considered, 0 eligible, 3 skipped, no writes or inference |
| Real invocation | Passed: 1 organization, 3 series considered, 0 eligible, 3 skipped, 0 failures |
| DLQ | 0 visible and 0 in-flight messages |
| Alarms | Delivery, Lambda errors and failure backlog are `OK` |

The current authorized data is historical or has gaps, so the freshness gate correctly skips all three series. That run did not call Bedrock and did not change stock or forecast records. Once a branch/product has complete current daily sales, the next 07:15 run will compute the deterministic forecast and request a bounded Bedrock explanation through the already healthy private worker.

Evidence is retained under `.local/daily-forecast-20261025/` (invocation payloads/log tails and artifact upload records). No credential or secret value is stored in this report.
