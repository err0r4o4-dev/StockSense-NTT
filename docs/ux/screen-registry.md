# StockSense UX registry

The numbered specification groups below are not a claim of 46 individual routed pages. The implemented SPA consolidates related tasks into operational routes and action sections. All tenant data routes require an active organization context; the Go API owns role, branch, organization, transactional stock, and database authorization.

| IDs | Area | Implemented subset and route | Permission/API/DB boundary |
| --- | --- | --- | --- |
| S01-S03 | Auth and organization | Login `/`, organization selection/create in authenticated shell | BFF `/auth/login`, `/auth/logout`, `/api/v1/me`, `/organizations`; Cognito session and organizations/memberships DB |
| S04-S05 | Dashboard | `/dashboard` API metrics, loading/error/empty | `GET /dashboard`; API-owned operational aggregates |
| S06-S13 | Products and inventory | `/catalog`, `/locations`, `/inventory`: product/supplier creation; guarded SKU/name/safety-stock and supplier name/lead-time edits; paginated category assignment/rename, barcode and descriptive-unit management; supplier price/MOQ/pack inspection/edit/save; branch/location, adjustment, balances, ledger | Tenant-keyed forms/lists; role-gated catalog edits, explicit expected-value guards, retained conflict drafts, server search/pagination and selected-outside-results fallback; edits do not mutate stock or rewrite saved order snapshots; updated safety affects current planning |
| S14-S17 | Integrations | `/sales`: one explicit CSV/JSON-row import path | `POST /sales/import`; API validates source rows and deduplication |
| S18-S24 | AI intelligence | `/intelligence`: forecast request, risk/recommendation filters, simulation request and evaluated rows | Forecasts, risks, recommendations, simulations; Go/Python result records, no browser calculations |
| S25-S33 | Purchasing | `/purchase-orders`: creation; paginated saved-order draft editing/recall; submit/release/cancel/receive actions; damaged/rejected quantity recording with reason; goods receipts history table | Versioned replacement and recall with reason; purchase lifecycle, server-sourced pricing, and damaged goods receiving |
| S34-S35 | Operations | `/transfers`, `/audit`: transfer draft/create/submit/cancel, approved-transfer dispatch selection, receive, transit damage recording with reason, goods receipts history, and audit list | Final approval reserves stock server-side; mandatory policy/valuation and current authority checks; in-transit damage accounting; audit is read-only server history; picking/packing remains pending |
| S36-S38 | Approvals | `/approvals`: paginated purchase and transfer inboxes, document review and reasons, global/order/transfer history, administrator ordered policy creation, versioned editing, deactivation/reactivation, branch and category reference selects, risk condition badges | Server status filtering, mandatory version/step guards, tenant/branch restrictions including restricted administrators, expiry/authority revalidation, optimistic version locking, category and risk condition evaluation |
| S39-S41 | Analytics | Consolidated dashboard and intelligence tables; pending dedicated analytics routes | Dashboard, forecast/risk/recommendation result APIs |
| S42-S46 | Settings | Pending profile, membership, organization, status, and notifications surfaces | `/me`, memberships, approval policies and future notification contracts |

## Shared state contract

Every API-backed list has observable loading, empty, error, retry, and permission messaging. Reference selectors load branches, locations, products, and suppliers from API lists; they never generate local choices. Mutation controls have pending and server-error states. Browser authentication uses BFF cookies only: no local bearer token storage. Only the tenant UUID persists in tab-scoped session storage; explicit successful logout and auth-gate invalidation both clear it and cached operational data. Organization creation is collapsed until explicitly opened.

## E2E boundary

`REAL_E2E=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:4175 npm run test:e2e --workspace @stocksense/web` runs the real BFF/Cognito-adapter/PostgreSQL flow. The test-only no-session spec is skipped in that mode; the operational workflow makes no mocked API requests.

Count acceptance includes read-only roles, explicit signed identities, branch denials, revocation and tenant switching against real APIs. The count section hides mutations until membership resolves and only offers apply/cancel on drafts. Transfer-planning acceptance uses the actual Python worker and imported history, renders server-ranked route/supplier alternatives and constrained simulation outcomes, and verifies released incoming stock removes duplicate recommendations. The local test identity provider is isolated to Go test code; it is not live Cognito or a production authentication option.
