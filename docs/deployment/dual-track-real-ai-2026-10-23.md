# Dual-track local development and real AI integration — 2026-10-23

This checkpoint keeps one StockSense implementation for local and AWS staging. The local track runs the React app, Go API, PostgreSQL and Python worker without Lambda. AWS staging remains a separate deployment acceptance gate; its Application stack is currently `ROLLBACK_COMPLETE` because the regional Lambda account limit is 10 while the reviewed function reserves 2. No AWS resource was changed in this checkpoint.

## Current evidence

| Area | Status | Evidence |
| --- | --- | --- |
| Read-only staging inspection | COMPLETED | Foundation `CREATE_COMPLETE`; Application `ROLLBACK_COMPLETE`; account concurrency 10; quota request `CASE_OPENED`; Bedrock Nova Micro authorized and available in Singapore; no model invoked. |
| Worker forecasting | COMPLETED | Existing statistical/LightGBM forecasting remains the numerical source of truth. Full worker suite: 79 tests passed; explanation-focused suite: 23 tests passed. |
| Bedrock explanation adapter | IN_PROGRESS | `/explain` is disabled by default, requires explicit `BEDROCK_LIVE_INFERENCE_ENABLED=true`, approved model/rates, and standard AWS credentials. It sends only bounded computed integer facts and accepts only allowlisted fact/caveat selections. Live inference is NOT_VERIFIED and requires explicit paid-inference approval. |
| Go integration | IN_PROGRESS | `POST /api/v1/forecast-explanations` requires the same organization/branch `plan` authorization, reads the latest server forecast and current inventory, calls the private worker, validates provider provenance and fact grounding, and never mutates stock. Current source compiles in disposable Go 1.27 Linux container. Full current-source database/browser acceptance remains NOT_VERIFIED in this checkpoint. |
| Web integration | COMPLETED | Intelligence page exposes an opt-in “Explain current forecast” action and labels output as decision support. Browser never calculates quantities. |
| Cognito | BLOCKED | Real signed-session browser acceptance still requires a designated test identity. Existing isolated fixture evidence uses a test identity provider and is not real Cognito acceptance. |

## Real AI boundary

The Go API computes forecasts, risks, shortages and purchase/transfer quantities from authorized PostgreSQL data. Bedrock receives only an allowlisted aggregate fact map. The model can select existing fact IDs and caveat codes for explanation; it cannot return quantities, inventory balances, forecasts, approvals or commands. Go rejects unknown fact IDs and missing provenance. A disabled or failed provider returns an explicit error; the worker never presents a mock response as live AI.

The adapter records provider, model ID, prompt version, input digest, latency, token counts and an estimated USD cost. It caps output at 384 tokens, uses a short timeout and standard retries, serializes calls and applies a five-second local rate limit. Do not put customer names, free text, access tokens or credentials in the fact map. The optional `boto3` dependency is installed in the worker image; a local live-inference environment must install the same bounded boto3 range privately before enabling the provider. Offline forecasting tests do not require it.

To prepare a live test, verify the current model/profile and published rates, set the worker variables in a private environment, and obtain explicit approval for the estimated cost. Then run one isolated, designated test request and record the response metadata without storing secrets. A successful local explanation does not establish ECS/Fargate or AWS Application acceptance.

## Local procedure

1. Provision an isolated PostgreSQL database with separate migration-owner and restricted runtime credentials. The API must pass its startup privilege guard; an owner URL is rejected.
2. Run migrations, the Python worker (`HOST=127.0.0.1`, `PORT=8090`) and the Go API. Configure real Cognito issuer/client/domain values for browser login; there is no auth bypass.
3. Import explicit daily sales through yesterday, create a forecast, inspect risks/recommendations, and use the explanation action only after a current forecast exists.
4. Verify approval, purchase/transfer, receiving, ledger, audit and outbox state with the existing isolated integration suites. Simulations must leave stock unchanged.

## AWS recovery gate

Keep reserved concurrency at 2. Before any redeployment, reread the applied regional quota and free unreserved capacity, inspect retained Application resources, and re-diff the reviewed immutable artifacts. Do not delete, deploy, modify IAM/network resources or invoke paid Bedrock inference without the required approval. The existing three worker HIGH findings remain open and are not remediated by this adapter.
