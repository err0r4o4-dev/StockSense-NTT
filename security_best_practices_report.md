# StockSense Authentication Audit

Date: 2026-10-22

## Executive summary

The existing authentication implementation covers OIDC Authorization Code with PKCE, signed login state, server-side opaque sessions, Cognito access-token verification, JWKS rotation handling, CSRF origin checks, and server-side organization/role/branch authorization. Local and static tests pass. The real Cognito values were present in the root private file; the issuer was corrected from a JWKS URL to the issuer URL and the three values were synchronized to the native API file. A real login still could not be executed because the current environment has no usable AWS credential/region and outbound Cognito network access is unavailable.

No secret values are recorded in this report.

## Environment status

| Check | Result |
| --- | --- |
| `COGNITO_ISSUER` | Configured in root `.env` and `services/api/.env.local`; normalized to the issuer URL |
| `COGNITO_CLIENT_ID` | Configured in root `.env` and `services/api/.env.local` |
| `COGNITO_DOMAIN` | Configured in root `.env` and `services/api/.env.local` |
| `SESSION_SECRET`, `AI_WORKER_TOKEN`, local database settings | Present; values suppressed |
| Environment preflight | Compose/API/worker/web configured (offline validation) |
| AWS CLI | Installed, but no usable credential/region was available |
| Cognito JWKS/authorize probe | BLOCKED; outbound network access unavailable |
| Docker | Unavailable on the host |

## Flow review

### React

- `apps/web/src/features/auth/login.tsx` links to `/auth/login` and does not handle tokens in browser storage.
- `apps/web/src/features/auth/session-gate.tsx` checks `/api/v1/me`, fails closed on malformed/expired sessions, and clears organization/query/mutation state when the subject changes.
- `apps/web/src/lib/api.ts` uses `credentials: "include"` and sends organization context only as `X-Organization-ID`.

### Go BFF and OIDC

- `services/api/internal/platform/auth/bff.go:22` creates a random state and PKCE verifier, signs state with `SESSION_SECRET`, and sends `code_challenge_method=S256` to Cognito.
- `services/api/internal/platform/auth/bff.go:44` validates the state cookie, state parameter, authorization code, and exchanges the code with the verifier at `/oauth2/token`.
- `services/api/internal/platform/auth/bff.go:75` creates an opaque HttpOnly session cookie; tokens remain server-side.
- `services/api/internal/platform/auth/bff.go:109` refreshes access tokens and verifies that the refreshed subject is unchanged.

### JWT/JWKS

- `services/api/internal/platform/auth/jwt.go:43` requires three JWT parts, `RS256`, and a `kid`.
- `services/api/internal/platform/auth/jwt.go:67` validates exact issuer, client ID, `token_use=access`, non-empty subject, expiry, and configured scopes.
- JWKS is derived from `COGNITO_ISSUER/.well-known/jwks.json`, cached, refreshed on rotation, and rate-limited after failures.

### Sessions and CSRF

- `services/api/internal/platform/auth/postgres_store.go` hashes session IDs and encrypts access/refresh tokens with AES-GCM derived from `SESSION_SECRET`.
- `services/api/internal/platform/auth/auth.go:127` authenticates either a Cognito bearer token or an opaque session.
- Unsafe cookie-authenticated API requests require the exact configured `Origin`; logout also requires the exact origin.

### RBAC and tenant isolation

- `services/api/internal/application/api.go:117` loads membership by organization and subject before every operation.
- `services/api/internal/application/api.go:233` applies server-side role permissions.
- `services/api/internal/application/api.go:251` rechecks branch membership and organization ownership server-side.
- Browser role checks are presentation aids; the API remains authoritative.

## Verification

| Command/check | Result |
| --- | --- |
| `go test -count=1 ./...` | PASS |
| Go auth tests | PASS |
| Go server tests | PASS |
| `go build ./...` | PASS |
| React auth tests | PASS, 8 tests |
| React full tests | PASS, 667 tests |
| React build | PASS |
| React lint | PASS |
| CDK tests | PASS, 16 tests |
| CDK TypeScript build | PASS |
| Login → Cognito callback → real session → protected API | NOT RUN; AWS access and outbound Cognito network unavailable |
| Docker Compose runtime | NOT RUN; Docker unavailable and local ports are closed |

## Findings

### AUTH-001 — Issuer value was supplied as a JWKS URL

The root private file contained the real Cognito JWKS endpoint in `COGNITO_ISSUER`. The standard `/.well-known/jwks.json` suffix was removed, the resulting issuer was validated, and the real Cognito issuer/client/domain values were synchronized to `services/api/.env.local`. No placeholder or client secret was added.

### AUTH-002 — Live authentication acceptance is unverified

No real AWS lookup, browser redirect, callback exchange, session creation, or protected API request was executed. A real test requires AWS CLI authentication, the correct region, a valid Cognito user, PostgreSQL migrations, the API, and the frontend.

### AUTH-003 — CDK stack does not import an existing User Pool

`infra/aws/lib/stocksense-stack.ts:121` creates a new `cognito.UserPool`. Deploying this stack would produce a separate pool/client instead of using an already-created pool. No resource was changed. Any future deployment must explicitly choose an import/reference design before deployment approval.

### AUTH-004 — Local HTTPS enforcement depends on preflight

Production rejects non-HTTPS Cognito issuer/domain in `services/api/internal/platform/server/server.go`. Local direct startup accepts any absolute origin at the auth package level; `scripts/environment.py` supplies the stricter Cognito HTTPS/host validation. Always run the preflight and do not bypass it.

## Required next steps

1. Authenticate AWS CLI with an approved profile and region, or provide the non-secret profile/region selection.
2. Verify the existing app client callback/sign-out URIs and an approved test user.
3. Run preflight, start PostgreSQL, apply migrations, start API/worker/frontend, and run the real browser flow.
4. If production CDK is required, resolve the existing-pool import mismatch and the documented private worker/network egress requirements before deployment.
