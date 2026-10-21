# Read-only account settings

## Authorized slice and acceptance

Expose `/settings` in authenticated navigation using the existing `GET /me` endpoint. This endpoint reads the signed-in subject and persisted organization memberships; it is not a new identity provider or an authorization decision in the browser. Reuse existing panels/buttons and responsive layout. No Cognito token display/storage, email/name inference, password/profile editing, membership writes, notification controls or infrastructure-status claims.

Show only the active organization's validated membership plus the returned subject. Display the stored role and branch UUID restrictions literally; an empty branch list means no branch restriction recorded, not administrator authority. Explain that Go rechecks action permissions. Missing organization selection, no matching membership, loading, malformed response, forbidden/expired session and transport errors must not display stale account or membership details. Refresh/retry must be explicit. Tenant-keyed requests are cancellable, and previous-tenant replies must never populate the active screen.

The display accepts at most 500 membership records and 500 branch IDs per record, validates role/UUIDs and unique organizations/branch IDs, and rejects the whole snapshot if malformed. This is a UI safety limit, not an API pagination claim; no partial membership list is trusted. Branch names are not resolved by extra unbounded lookups.

Acceptance requires focused component tests, a routing regression, intercepted desktop/mobile browser checks, TypeScript/lint/build and lazy-production-graph verification. Intercepted fixtures do not verify real Cognito, Go authorization or persistence. Real acceptance and the remaining settings lifecycle stay pending until the approved environment is available.

## Implemented local behavior

The lazy screen is implemented with explicit refresh/retry, safe diagnostics and no mutation controls. It hides cached details during fetch/error, scopes cache and component identity by organization, and uses an abort signal. `/me` does not require an organization header; the returned membership must match the currently selected organization before any subject/role/branch details render.

The shared SessionGate additionally withholds the protected subtree when a successful `/me` response changes the validated nonempty subject, clears selected/persisted organization and all non-session query/mutation caches, then permits a fresh organization selection. Malformed/empty subject responses fail closed. Same-subject refresh preserves current context. This handles an observed session transition; it does not detect cookie changes before `/me` is refreshed and does not cancel a server transaction already accepted under a prior session.

Evidence and unresolved real-acceptance/security-validation boundaries: `docs/deployment/account-settings-2026-10-20.md`.
