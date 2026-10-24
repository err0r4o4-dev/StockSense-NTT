# StockSense UX registry

The numbered specification groups below are not a claim of 46 individual routed pages. The SPA preserves twelve main navigation areas and separates their workflows into thirty task-specific child URLs. Dashboard, audit and account remain direct pages. Parent URLs redirect to the first task listed below. All tenant data routes require an active organization context; the Go API owns role, branch, organization, transactional stock, and database authorization.

| IDs | Area | Implemented subset and route | Permission/API/DB boundary |
| --- | --- | --- | --- |
| S01-S03 | Auth and organization | Login `/`, organization selection/create in authenticated shell | BFF `/auth/login`, `/auth/logout`, `/api/v1/me`, `/organizations`; Cognito session and organizations/memberships DB |
| S04-S05 | Dashboard | `/dashboard` API metrics, loading/error/empty | `GET /dashboard`; API-owned operational aggregates |
| S06-S13 | Products and inventory | `/catalog`, `/locations`, `/inventory`: product/supplier creation; guarded SKU/name/safety-stock and supplier name/lead-time edits; paginated category assignment/rename, barcode and descriptive-unit management; supplier price/MOQ/pack inspection/edit/save; branch/location, current-permission exact adjustment with session-only same-key reconciliation, explicit paginated balances and movement ledger | Tenant-keyed forms/lists; role-gated catalog edits, explicit expected-value guards, retained conflict drafts, server search/pagination and selected-outside-results fallback; edits do not mutate stock or rewrite saved order snapshots; updated safety affects current planning; exact server quantities and saved provenance, tenant/offset paging, cached-data concealment; real balance/ledger acceptance pending |
| S14-S17 | Integrations | `/sales`: strict UTF-8 CSV parsing, column mapping, complete tenant-scoped exact saved SKU/barcode resolution, quality issues, paginated original-code/UUID review, guarded API confirmation and read-only recent saved history; native Excel/full import lifecycle pending | `GET /products`, `GET /product-barcodes`, `GET /imports`, `POST /sales/import`; API owns authority/persistence/deduplication; reference resolution is a client snapshot; history is latest 100 with inserted counts only and denied to branch-restricted readers; frontend/API-wiring/presentation verified, real CSV backend/browser acceptance still pending |
| S18-S24 | AI intelligence | `/intelligence`: forecast request, risk/recommendation filters, simulation request and evaluated rows | Forecasts, risks, recommendations, simulations; Go/Python result records, no browser calculations |
| S25-S33 | Purchasing | `/purchase-orders`: creation; paginated saved-order draft editing/recall; submit/release/cancel/receive actions; damaged/rejected quantity recording with reason; goods receipts history table | Versioned replacement and recall with reason; purchase lifecycle, server-sourced pricing, and damaged goods receiving |
| S34-S35 | Operations | `/transfers`, `/audit`: transfer draft/create/submit/cancel, approved-transfer dispatch selection, receive, transit damage recording with reason, goods receipts history, and validated server-paginated audit browsing | Final approval reserves stock server-side; mandatory policy/valuation and current authority checks; in-transit damage accounting; administrator audit reads preserve saved fields and hide denied/stale pages; no complete export/snapshot claim; real audit acceptance and picking/packing remain pending |
| S36-S38 | Approvals | `/approvals`: paginated purchase and transfer inboxes, document review and reasons, global/order/transfer history, administrator ordered policy creation, versioned editing, deactivation/reactivation, branch and category reference selects, risk condition badges | Server status filtering, mandatory version/step guards, tenant/branch restrictions including restricted administrators, expiry/authority revalidation, optimistic version locking, category and risk condition evaluation |
| S39-S41 | Analytics | Consolidated dashboard and intelligence tables; pending dedicated analytics routes | Dashboard, forecast/risk/recommendation result APIs |
| S42-S46 | Settings | Read-only `/settings` account/current membership snapshot; profile edits, membership administration, organization maintenance, status and notifications remain pending | Existing persisted `/me`; validated tenant-matched role/branch display, safe refresh/error states and observed subject-change cache reset; real signed-session acceptance pending |

## Task-specific navigation

| Main area | Child paths (relative to parent) |
| --- | --- |
| /catalog | products, categories, suppliers, supplier-terms |
| /locations | branches, storage |
| /inventory | balances, movements, adjustments, counts, count-history |
| /sales | new, history |
| /intelligence | forecasts, risks, simulations |
| /purchase-orders | list, new, receive, receipts |
| /approvals | inbox, history, policies |
| /transfers | list, new, dispatch, receive, receipts |
| /replenishments | list, new |

For example, purchasing opens at /purchase-orders/list; creation, receiving and receipt history have independent screens. Product, supplier, branch and location creation open through labeled emerald plus buttons on the right of their page headings (below the headings on narrow screens). Inline forms can be hidden without clearing drafts or unconfirmed mutation recovery; keyboard controls expose expanded state and return focus when hidden. Product metadata stays with products; supplier details stay with suppliers; purchasing terms have a dedicated workspace. Purchase and transfer list operations bind to a selected saved document. A retained operation for a different document is identified and reconciled with its original identity/key before the selected document becomes available again.

Receiving selects a saved released/in-transit or partially received document and only offers its product lines. The displayed ordered/accepted quantities come from the API. Remaining receivable quantities, including rejected goods, are revalidated by Go on save; the UI does not calculate an authoritative remaining quantity. Purchase and transfer receipt history use the existing document_type server filter, independent cache keys and response-type validation.

The menu uses button disclosures with aria-expanded, child links with aria-current, breadcrumbs and route-heading focus. Every submenu starts open; each group's latest explicit open/closed choice persists in browser localStorage under `stocksense.navigation.expanded.v1`, including a closed active group after navigation or reload. Missing/invalid preferences default to open, and blocked storage leaves toggles usable for the current session. Only known group paths and boolean presentation preferences are stored. The mobile drawer traps keyboard focus, supports Escape and restores trigger focus; hidden navigation and background content are inert. EN/TH choice persists. Dirty forms and the file-import workspace warn before route changes or reload; search/filter forms opt out. Explicitly leaving discards the local draft, while existing uncertain mutation recovery remains session-only in the query cache. Changing organizations remounts task state under the existing tenant boundary.

Local submenu verification: 1,310 unit tests, lint/typecheck/build, three bundle regressions and the final 36 affected intercepted browser tests pass (one real-provider test skipped). All child URLs and desktop/mobile screenshots were checked at 1440/390/320px. Full commands, the earlier corrected browser failures and acceptance limitations are recorded in [the implementation plan](../superpowers/plans/2026-10-24-submenu-navigation.md#verification-result). Real signed-session acceptance remains separate.

## Shared state contract

Every API-backed list has observable loading, empty, error, retry, and permission messaging. Reference selectors load branches, locations, products, and suppliers from API lists; they never generate local choices. Mutation controls have pending and server-error states. Browser authentication uses BFF cookies only: no local bearer token storage. Only the tenant UUID persists in tab-scoped session storage; explicit successful logout and auth-gate invalidation both clear it and cached operational data. Organization creation is collapsed until explicitly opened.

## E2E boundary

`REAL_E2E=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:4175 npm run test:e2e --workspace @stocksense/web` runs the real BFF/Cognito-adapter/PostgreSQL flow. The test-only no-session spec is skipped in that mode; the operational workflow makes no mocked API requests.

Count acceptance includes read-only roles, explicit signed identities, branch denials, revocation and tenant switching against real APIs. The count section hides mutations until membership resolves and only offers apply/cancel on drafts. Transfer-planning acceptance uses the actual Python worker and imported history, renders server-ranked route/supplier alternatives and constrained simulation outcomes, and verifies released incoming stock removes duplicate recommendations. The local test identity provider is isolated to Go test code; it is not live Cognito or a production authentication option.
