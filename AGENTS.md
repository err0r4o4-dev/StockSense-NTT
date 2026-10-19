# StockSense engineering guide

StockSense is inventory intelligence, not POS or healthcare. The supplied StockSense specification supersedes unrelated ancestor KineGuide product instructions. Preserve generic safety, security, test-first and verification requirements.

## Ownership
- `apps/web`: React/TypeScript/Vite, feature-owned UI, TanStack Query, RHF/Zod and accessible Azure Intelligence tokens. No authoritative stock calculations in browser.
- `services/api`: Go/Chi modular monolith, PostgreSQL via pgx, sqlc queries and paired golang-migrate migrations. Go owns business mutations and tenant authorization.
- `services/ai-worker`: Python forecasting/chronological evaluation. No primary database access.
- `infra/aws`: CDK preparation only. No deployment, push or paid services without approval.
- `packages/contracts`: authoritative OpenAPI JSON; generate docs/swagger.json and docs/swagger.yaml.

## Invariants
- Cognito alone issues tokens; verify signature, issuer, expiry, token_use, client_id, scopes. No HTTP authentication bypass.
- Scope queries and foreign-key relationships by organization. Authorize branches server-side. Fail closed.
- Quantities use integer thousandths; money uses integer minor units.
- Stock, movements, audit and outbox commit together. Lock balances and enforce idempotency.
- In-transit is not sellable. Receipts cannot exceed remaining quantities. Simulations never change stock.
- Synthetic data is opt-in. Never fabricate metrics or claim unverified integrations work.

## Workflow
Preserve user work. Run failing tests before implementation, then regressions. Keep TODO.md as persistent phase tracking. Update completion only with evidence. No commits/branches without permission. Keep entrypoints thin. Report skipped checks. A synth is not deployment.
