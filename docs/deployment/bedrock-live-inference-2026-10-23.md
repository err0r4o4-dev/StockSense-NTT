# Approved Bedrock live inference evidence — 2026-10-23

This is the Track B local acceptance record for one user-approved Amazon Bedrock request. It is not ECS/Fargate, Lambda, Cognito, or full browser acceptance.

## Preflight

| Check | Result |
| --- | --- |
| Branch | `develop`; working tree was clean before the test |
| AWS profile | `CodeEnd`, SSO assumed role `AWSReservedSSO_ChallengerAccess_3bc43325c5e63a82`, account `163362228763` |
| Source region | `ap-southeast-1` |
| Base model | `amazon.nova-micro-v1:0`; `ACTIVE`, `INFERENCE_PROFILE` only; agreement, authorization, entitlement and regional availability all `AVAILABLE` |
| Inference profile | `apac.amazon.nova-micro-v1:0`; `ACTIVE`, system-defined |
| Profile destinations | `ap-southeast-2`, `ap-northeast-1`, `ap-south-1`, `ap-northeast-2`, `ap-southeast-1`, `ap-northeast-3` |
| IAM | `bedrock:InvokeModel` and `bedrock:Converse` simulated `allowed` for the foundation-model and inference-profile ARNs; no IAM changes were made |
| Pricing source | AWS Price List API, queried 2026-10-23 for Asia Pacific (Singapore), standard on-demand Nova Micro ([official feed](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonBedrock/current/ap-southeast-1/index.json)) |
| Pricing used | Input SKU `4KEEE3KE8SAX8673`: `$0.000047 / 1K` = `$0.047 / 1M`; output SKU `8ZARPNED4P2CRQ3C`: `$0.000188 / 1K` = `$0.188 / 1M` |
| Competition region check | The supplied project context names Singapore (`ap-southeast-1`). AWS confirms the APAC profile can route to all six destinations above; no separate competition allow-list was found in the repository, and Bedrock does not let callers pin one destination. |

## Actual request

The private worker environment was temporarily extended with the verified model, region, rates, `AWS_PROFILE=CodeEnd`, `AI_EXPLANATION_PROVIDER=bedrock`, and `BEDROCK_LIVE_INFERENCE_ENABLED=true`. No access key was set. The original `.env.local` bytes were restored in a `finally` block.

The request used only the bounded synthetic facts `forecast_total_milli=7000`, `on_hand_milli=2000`, `shortage_milli=5000`, `purchase_milli=6000`, `cost_minor=12000`, and `lead_time_days=2`. It ran through `build_explainer()` and the Bedrock Runtime Converse API with `maxTokens=384`, `temperature=0`, and the adapter's `total_max_attempts=2` standard retry configuration.

| Field | Observed value |
| --- | --- |
| Request result | HTTP 200; Bedrock request ID present; `stopReason=end_turn` |
| Model ID | `apac.amazon.nova-micro-v1:0` |
| Input tokens | `328` |
| Output tokens | `49` |
| Total tokens | `377` |
| SDK retry attempts | `0` (one request; no retry consumed) |
| Adapter latency | `1328 ms` |
| Estimated cost | `$0.000024628` (`328×0.047/1,000,000 + 49×0.188/1,000,000`) |
| Validated response | `fact_ids=[forecast_total_milli,on_hand_milli,purchase_milli,shortage_milli]`; `caveat_codes=[]` |
| Raw model JSON | `{"fact_ids":["forecast_total_milli","on_hand_milli","purchase_milli","shortage_milli"],"caveat_codes":[]}` |

The response contained only existing fact IDs and no invented quantities, actions, or prose. This was a real Bedrock response, not a mock. The estimated amount is below the approved approximately `$1` budget; final billing may appear later in AWS cost reporting.

## Cleanup

After the request, `services/ai-worker/.env.local` was restored exactly to its prior state. `AI_EXPLANATION_PROVIDER` is absent/default-disabled and `BEDROCK_LIVE_INFERENCE_ENABLED` is absent/default-false. No AWS infrastructure, IAM policy, model-access setting, deployment, or shared database was changed.
