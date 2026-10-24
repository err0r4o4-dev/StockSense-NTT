# Authentication

`services/api/internal/platform/auth` accepts exactly two credentials for protected routes:

- A Cognito **access** JWT in `Authorization: Bearer <token>`.
- An opaque, HttpOnly BFF session cookie created by the Cognito authorization-code callback.

There is no anonymous fallback. Mount `Service.Middleware` around protected API routes; keep `/healthz`, `/readyz`, and the registered `/auth/*` routes outside that group.

## Configuration contract

Construct the exported service with this configuration (environment-variable names are the application composition root's contract):

| Environment variable | `Config` field | Required | Meaning |
| --- | --- | --- | --- |
| `COGNITO_ISSUER` | `Issuer` | yes | Exact Cognito user-pool issuer. |
| `COGNITO_CLIENT_ID` | `ClientID` | yes | Public app client ID; compared to access-token `client_id`. |
| `COGNITO_REQUIRED_SCOPES` | `RequiredScopes` | no | Space-separated access-token scopes. |
| `APP_ORIGIN` | `BaseURL` | yes for deployment | Public API/BFF origin; local default `http://localhost:5173`. |
| `COGNITO_DOMAIN` | `CognitoDomain` | yes | Managed-login origin, without a path. |
| `SESSION_SECRET` | `SessionSecret` | yes | At least 32 random characters; protects callback state and encrypted PostgreSQL sessions. |
| `DATABASE_URL` | persistent `SessionStore` | yes | Runtime PostgreSQL connection; restricted non-owner role in production. |
| `APP_ENV` | server composition | production | Set to `production` to enforce HTTPS, durable sessions and restricted database-role checks. |

These names are read by `internal/platform/server.Environment`; the old `STOCKSENSE_AUTH_*` names are not read by the application. `JWKSURL`, additional `AllowedOrigins`, TTLs, HTTP client and cookie-name overrides are programmatic auth-package options, not environment switches exposed by the current server. JWKS defaults to the issuer's well-known URL, sessions to 8 hours, JWKS cache to 5 minutes, and cookie name to `stocksense_session`.

`HTTPClient` and `SessionStore` are composition-time seams. Set an HTTP client with bounded timeouts; the service uses five seconds by default. Production must inject a durable `SessionStore` that protects refresh tokens at rest and supports `Create`, `Get`, `Update`, and `Delete`. `New` rejects a nil store unless `AllowInMemorySessions: true` is explicitly set for local development/tests.

## Required wiring

```go
authService, err := auth.New(auth.Config{
    Issuer:        os.Getenv("COGNITO_ISSUER"),
    ClientID:      os.Getenv("COGNITO_CLIENT_ID"),
    RequiredScopes: strings.Fields(os.Getenv("COGNITO_REQUIRED_SCOPES")),
    BaseURL:       os.Getenv("APP_ORIGIN"),
    CognitoDomain: os.Getenv("COGNITO_DOMAIN"),
    SessionSecret: sessionSecret,
    SessionStore:  postgresSessionStore,
})
if err != nil { return err }

authService.RegisterRoutes(router) // public /auth/login, /auth/callback, /auth/logout
router.Route("/api/v1", func(r chi.Router) {
    r.Use(authService.Middleware)
    // protected handlers
})
```

The package exports:

```go
type Principal struct { Subject string }
type Config struct { /* fields listed above */ }
func New(Config) (*Service, error)
func (s *Service) Middleware(next http.Handler) http.Handler
func Subject(ctx context.Context) string
func (s *Service) RegisterRoutes(router chi.Router)
func NewPostgresSessionStore(pool *pgxpool.Pool, sessionSecret []byte) (*PostgresSessionStore, error)
```

## Security behavior

- SPA SessionGate requires a nonempty string subject in a successful `/me` snapshot. On an observed subject change it hides protected UI, clears selected/persisted organization and non-session query/mutation caches before showing the replacement session. This does not replace server authorization or detect a cookie change before session refresh. Local regression evidence and limits: `docs/deployment/account-settings-2026-10-20.md`.

- JWT verification requires RS256, a matching JWKS `kid`, signature validation, exact issuer and client ID, unexpired `exp`, `token_use=access`, a non-empty subject, and every configured scope.
- JWKS are cached for the configured short TTL. An unknown `kid` triggers one serialized refresh, then all further unknown-key refreshes are globally rate-limited for 30 seconds; cached valid keys continue verifying without a network call. Responses are limited to 1 MiB and use the configured HTTP timeout.
- `/auth/login` creates a signed, short-lived state cookie and uses an S256 PKCE verifier. `/auth/callback` exchanges the code server-side, validates the returned access token, and redirects only to the configured base origin.
- Browser sessions are random opaque identifiers in `HttpOnly`, `SameSite=Lax` cookies. Refresh tokens never enter a browser cookie. Stored access expiry comes from the signature-verified access JWT `exp`, not OAuth `expires_in`; an invalid/failed refresh or changed subject deletes the session.
- `/auth/logout` only accepts a POST with an exact configured `Origin`. Successful server-side revocation clears the cookie and returns 204. A failed session deletion returns 503 without clearing the cookie so revocation can be retried; the browser retains its state and displays a failure. Cross-origin requests receive `403`.
- The browser persists only the selected organization ID in tab-scoped `sessionStorage`, never bearer or refresh tokens. Storage denial falls back to in-memory selection. Successful logout clears selection and query data; every API request still revalidates tenant membership server-side.
- Every unsafe `/api/*` request authenticated by the ambient BFF cookie requires the same exact configured `Origin`; bearer-token requests are not subject to that browser-CSRF gate.

## Operational limitations

### Callback troubleshooting

Start a fresh sign-in at `/auth/login` rather than reloading a saved
`/auth/callback?code=...` URL. Authorization codes are short-lived and single-use.
When Cognito returns HTTP 400 `invalid_grant`, the callback returns HTTP 400
`login_expired`, clears the callback state cookie and tells the user to restart
sign-in. Other token-endpoint failures remain HTTP 502 `token_exchange_failed`.
No failure issues a session cookie, and the server does not retry a code exchange.

The API logs `Cognito token exchange failed` with a bounded `reason` and HTTP
`status` (0 if no HTTP response arrived). `invalid_client` suggests checking the
configured public app client; `timeout` or `connection_failed` suggests checking
container DNS, TLS and HTTPS egress. Provider descriptions, authorization codes,
state, PKCE verifiers and tokens are excluded from these diagnostics. Inspect
`docker compose logs --tail=50 api`; do not share gateway callback URLs, cookies
or complete environment files.

Local verification on 2026-10-24: the rebuilt API reached real Cognito using a
new diagnostic cookie jar and an intentionally invalid code; the callback
returned `400 login_expired`, removed state and created no session. Gateway
`/`, `/healthz`, `/readyz` returned 200 and anonymous `/api/v1/me` returned 401.
This verifies rejection/recovery, not a successful signed login or the exact
cause of the original 502. A fresh user sign-in is still required.

Go checks ran in an isolated offline `golang:1.27-alpine` container with read-only
source/module mounts: `go test ./internal/platform/auth -count=1 -v` (12 passed,
1 PostgreSQL test skipped), `go test ./... -count=1` and `go vet ./...` (exit 0;
database/browser fixtures were not enabled). The new failure regressions first
failed against the previous handler. Native Windows execution of the new test
binary was blocked by Application Control; host policy was not modified.

For local development/tests only, set `AllowInMemorySessions: true` to use the in-memory store. It is non-production: sessions and refresh tokens are lost at restart, do not work across replicas, and are stored only in process memory. Production must call `NewPostgresSessionStore(pool, sessionSecret)` and inject the result; migration `000002_auth` owns the `auth_sessions` table. It stores only SHA-256 session-ID hashes and AES-GCM encrypted access/refresh tokens.

No AWS/Cognito credentials were available, so hosted-UI behavior and live JWKS/key rotation have not been exercised against Cognito. Use HTTPS for the public base and Cognito origins in every deployed environment so the session cookie has the `Secure` attribute.
