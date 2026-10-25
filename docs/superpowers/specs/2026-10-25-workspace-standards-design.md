# Workspace search, actions and layout standards — proposal

Status: proposed design for review. No application changes or browser acceptance are claimed by this document. Recommendations below are design decisions proposed by the author, not choices already approved by the user.

## Intent and scope

Make StockSense predictable across its twelve navigation areas: users should know where to search, where to create a record, which record an action affects, and what will happen before they submit it. Preserve the existing mint/emerald identity, React/Vite stack, feature ownership, native action dialogs and server authority.

This proposal covers the authenticated shell, catalog, locations, inventory, imports, intelligence, purchasing, approvals, transfers, replenishments, audit and account screens. Login retains its separate design. It does not authorize deployment, change permission rules, add unsupported integrations, or redefine stock and money semantics.

## Findings from current source

| Finding | Evidence | Effect |
| --- | --- | --- |
| Search exists at three different scopes | `app.tsx: WorkspaceSearch`, `catalog-directory.tsx`, `ui/select.tsx` | Navigation, server records and loaded options can all appear to be the same search task. |
| Products and suppliers require duplicate lookup | `products/catalog-tasks.tsx` renders a directory followed by `ProductMetadata` or `SupplierCatalog detailsOnly` | Users browse a row, then search/select the same entity again to manage it. |
| List search has different submission rules | Catalog directory debounces at 350 ms; inventory and supplier-choice forms submit explicitly | Typing or changing a filter has different consequences between pages. |
| Create controls have different owners and positions | `TaskCreationPage` uses page actions; category and policy creation appear after their lists; purchasing creation belongs to its action route | Users cannot rely on the page heading for the main action. |
| Dialog trigger appearance is coupled to its icon | `ui/action-dialog.tsx`: `triggerIcon = true` selects both the plus icon and primary button class | Submit, cancel, receive and forecast callers using the default can look like create actions. |
| Layout primitives exist but adoption is partial | `Page`, `SectionHeader`, `PaginationBar`, `RecordTable`; directory-specific CSS and feature forms | Standards can extend the current system instead of replacing it. |
| New list search is not a frontend-only change everywhere | Current location, movement, count and audit UIs send paging requests; import history pages the fetched snapshot locally | A new search field could misleadingly filter only one page or a limited snapshot. |

Evidence is a source review plus the user-supplied product screenshot. There was no live browser audit in this proposal task. Existing documentation sometimes describes earlier behavior; source and authoritative contracts must be checked again during implementation.

## 1. Search rules

| Scope | Label and location | Behavior |
| --- | --- | --- |
| Navigation | Header: `ค้นหาเมนูและงาน` / `Search menus and tasks` | One shared control. Immediate matching over known navigation/task labels; retain Ctrl/Cmd+K and Escape. It does not claim to search product or document records. |
| Page records | One toolbar above the primary collection; label names its target, e.g. `ค้นหาสินค้า` | Explicit submit by Enter or `ค้นหา` / `Search`. Text and filter edits are draft values until applied together. This intentionally replaces catalog's current automatic search. |
| Form references | At the owning field, e.g. `เลือกสินค้า` | Search only appears when the picker is open or being used. A remote-search adapter uses an approximately 350 ms debounce; local search clearly identifies loaded choices as its scope. |

For a data-list toolbar:

- Search, relevant filters, search/apply and clear controls share one group. On wide screens the search gets the flexible column; simple filters use bounded columns. Advanced filters are disclosed on demand, with an applied-filter count on the trigger.
- `ค้นหา` is a secondary button so it does not compete with the page's create action. Use `ใช้ตัวกรอง` / `Apply filters` when there is no text search. Refresh is a separate secondary action in the same toolbar.
- Submission applies the complete draft query and resets the list to its first page. `ล้างตัวกรอง` clears and applies defaults in one step. Empty text alone does not erase unrelated applied filters.
- Refresh reloads the current applied query using the feature's documented refresh/paging rules. It does not silently apply draft changes. Retry repeats the failing query; it does not reset query state.
- Show the applied query and record range. Do not show a global total unless the server supplies it. Distinguish no records, no matches, load failure and denied access.
- Query keys include organization and every applied parameter. Cancel or isolate stale reads. Rendered records must correspond to the latest applied query; background results may not overwrite it or expose another organization's records.
- Preserve endpoint-specific text normalization, wildcard behavior, maximum lengths and exact identifier rules. A shared toolbar must not silently impose new search semantics on products and suppliers.
- Keep search/filter forms exempt from unsaved-business-draft prompts. Back navigation should restore applied filters and paging, using route-scoped session memory cleared at tenant/session boundaries. Do not persist query text in browser URLs, history state, localStorage, analytics or logs in this phase; broader persistence is a separate product decision.
- A collection without a supported server search/filter does not receive a decorative search box. Add contract/API/query support and authorization coverage as an explicit later slice.

For a reference picker:

- One visible search surface per picker. Remote-capable product/supplier adapters integrate server search and paging; they do not stack another loaded-options search input beneath it.
- Generic `Select` keeps its current local search behavior. When an adapter supplies the remote input, it explicitly suppresses the extra local search surface while retaining keyboard selection.
- Without remote support, say `ค้นหาเฉพาะตัวเลือกที่โหลดแล้ว` / `Search loaded choices only`. Keep paging/load-more reachable; do not fetch an unbounded directory to pretend search is complete.
- Preserve the selected entity when it is outside the current choice page. Validate current permissions and record eligibility before mutation. A search preview must not commit a field value.
- Loading, empty, retry and page/load-more controls remain inside or immediately adjacent to that field's interaction. They must not resemble a second full-page collection toolbar.

## 2. Action rules

| Intent | Example labels | Placement and appearance |
| --- | --- | --- |
| Create master data | `เพิ่มสินค้า`, `เพิ่มผู้จำหน่าย`, `เพิ่มหมวดหมู่`, `เพิ่มสาขา`, `เพิ่มสถานที่จัดเก็บ` | One emerald action beside the page heading; plus icon and explicit noun. |
| Create a document | `สร้างใบสั่งซื้อ`, `สร้างใบโอน`, `สร้างรายการเติมสินค้า`, `สร้างใบนับสต็อก`, `สร้างนโยบายอนุมัติ` | Same page-action position and primary treatment; plus icon means creating a new record/document. |
| Import or request computation | `นำเข้าข้อมูลขาย`, `ขอพยากรณ์` | Same page-action position if it is that page's main action; upload/forecast icon rather than plus. |
| Act on saved data | `ส่งอนุมัติ`, `รับสินค้า`, `จัดส่ง`, `ปรับสต็อก`, `อนุมัติ` | In the selected record/task context. Use a matching icon, explicit target summary and status/permission guards. |
| Secondary | `ดูรายละเอียด`, `แก้ไข`, `รีเฟรช`, `ค้นหา`, `ล้างตัวกรอง` | Outlined or quiet controls, consistently sized and ordered. |
| Destructive or rejecting | `ยกเลิกเอกสาร`, `ปฏิเสธ`, destructive confirmation | Clear danger emphasis where appropriate; identify the target and preserve required reasons/confirmation. |
| Form submission | `บันทึก`, `บันทึกฉบับร่าง`, or explicit business verb | Dialog footer: cancel/close first, primary submission at the end. Do not reuse a generic `เพิ่ม` label for every workflow. |

- Each page has at most one emphasized page action. A dialog or selected-record workspace can have its own primary action within that separate scope. Read-only pages do not get an artificial create button.
- On desktop, page actions align beside the heading; on mobile they follow the heading before the collection. Row actions stay with their rows. Add/remove document-line buttons stay inside that form and use secondary treatment.
- Use one button size/token vocabulary, 44 px minimum targets and a text label alongside the icon for primary actions. Color must not be the only indicator of intent.
- UI permission handling is presentation only. Resolve current authority before enabling a new mutation; conceal unavailable actions or explain their disabled state consistently. The API still authorizes every request.
- Retained uncertain attempts are an explicit exception: preserve the existing visible recovery path, original organization/endpoint/body/version/idempotency key and feature-owned guards even if the normal create action is unavailable. Presentation changes must not remount away that recovery state.
- Opening any action must make no business mutation. Prevent duplicate submission, retain validation/conflict inputs and never announce success until the feature confirms the persisted server response.

Separate `ActionDialog` trigger appearance from its icon, for example with explicit intent/variant and icon props. Exact prop names are left to implementation. Preserve existing callers during migration, then make every production caller's intent explicit; changing the default alone is insufficient.

## 3. Page and detail structure

Collection pages use: page heading and main action → one search/filter toolbar → current range/state → primary table or list → one collection paginator. Avoid repeating the page title as a second equally prominent heading.

Use existing `Page`, `SectionHeader`, table primitives, tokens and dialogs. Proposed shared additions are a presentation-only `ListToolbar` and a reference-picker adapter contract. Feature modules retain API/query logic, roles, mutations, validation and recovery; shared UI does not import feature internals or become a universal CRUD controller.

For products and suppliers, choosing a primary directory row opens a feature-owned selected-record workspace with details and the relevant metadata/terms. Reuse that identity instead of searching for it again. Keep the workspace on the collection page initially, with the list's query/page preserved; metadata and edits keep their current action dialogs. Do not open a second modal inside a read-only detail modal. Supplier terms retain their dedicated route and its supplier picker because it is a separate task.

Product metadata controllers currently depend on validated choice-page and detail read contexts. Moving them requires an explicit selected-ID/read-context adapter with equally strict current tenant, availability and permission checks; simply deleting the second search component would break that contract. Preserve or reconcile retained attempts before changing selection, using the existing feature rules.

Retain the existing native-dialog policy for creation, editing and workflow confirmation. Standardize opener placement and terminology first; moving every form to a new page/drawer is outside this proposal. Existing direct action URLs keep their open-on-load and close-to-list behavior. List-page launchers must use the same feature controller without adding nested dialogs or two copies of the mutation controller.

## 4. Coverage by area

All filters in the final column are proposed future capabilities unless explicitly described as current UI behavior.

| Area and task routes | First implementation slice | Search/API boundary and later candidates |
| --- | --- | --- |
| Shell, Dashboard | Clearly name navigation search; retain organization/account context; show only current supported dashboard metrics | No second page search or create-data button on Dashboard. Date/branch filtering requires verified API support. |
| Catalog: products | One product search with category/status filters; heading `เพิ่มสินค้า`; row-selected detail/metadata workspace | Current server search/category/status can be reused. Preserve active/archived behavior and metadata recovery. |
| Catalog: categories | Move `เพิ่มหมวดหมู่` to the heading; consistent list, empty state, row rename and paging | No new page-wide category search until API support is verified/implemented. |
| Catalog: suppliers | One supplier directory search/status toolbar; heading `เพิ่มผู้จำหน่าย`; row-selected supplier details | Current supplier server search/status can be reused; remove duplicate same-page supplier lookup through selection integration. |
| Catalog: supplier terms | Supplier picker once, then selected supplier's terms; contextual `เพิ่มเงื่อนไขการซื้อ` | Keep current supplier search and term paging. Product is a form reference, not a second supplier-directory search. |
| Locations: branches, storage | `เพิ่มสาขา`/`เพิ่มสถานที่จัดเก็บ` in matching page headings; consistent refresh/table/paging | Current directory UI sends limit/offset. Name/code search and branch/kind filters require API/contract work. |
| Inventory: balances | One search/branch/location/sort toolbar; current numeric and permission semantics | Existing server search and filters are reusable. Link to appropriate stock actions only when authorized. |
| Inventory: movements | Common collection frame and refresh/paging; read-only movement detail | Current UI sends paging only. Product/location/date/movement-type search/filtering requires API work. No add-movement button. |
| Inventory: adjustments | Heading action `บันทึกการปรับสต็อก` on `/inventory/adjustments` only | Adjustment is an action on stock, not master-data creation; use an adjustment icon rather than plus. |
| Inventory: counts | Heading action `สร้างใบนับสต็อก` on `/inventory/counts`; keep reconcile/apply/cancel beside the selected count | Count creation and stock adjustment remain separate tasks and routes. |
| Inventory: count history | Read-only collection on `/inventory/count-history`; a secondary link can lead to count creation | No second emphasized create/adjust action in history. New history filters require separate API verification. |
| Sales: new, history | History collection with heading `นำเข้าข้อมูลขาย`; retain direct import route and file review stages | Current history UI pages a fetched snapshot. Do not claim complete-history search. Date/branch/source search requires supported server queries. |
| Intelligence: forecasts, risks | Heading `ขอพยากรณ์`; one branch/product filter group; explanation action beside relevant results | Branch/product risk and recommendation queries already exist. Forecast list filtering needs API verification. Keep computation separate from ordinary search. |
| Purchasing: list, new, receive, receipts | Heading `สร้างใบสั่งซื้อ` on list; status-specific actions on selected document; receive/receipt pages use common task/collection frames | Current saved-list UI uses paging. Supplier/date/document search and filters need API/contract verification; receipt document/type constraints remain intact. |
| Approvals: inbox, history, policies | Read/review/decide in inbox; read-only history; `สร้างนโยบายอนุมัติ` in policy page heading | Preserve purchase/transfer distinctions and existing pending-status queries. Extra text/date/assignee filters are not assumed supported. |
| Transfers: list, new, dispatch, receive, receipts | Heading `สร้างใบโอน`; selected-transfer dispatch/receive/cancel actions with clear source/destination | Current list UI uses paging and status in relevant readers. Source/destination/date/text filters need API/contract verification. |
| Replenishments: list, new | Heading `สร้างรายการเติมสินค้า`; review source/destination and saved state | Current UI loads its existing list endpoint. New search, sorting or server pagination requires explicit endpoint verification/work. |
| Audit | Read-only common collection frame and details; consistent refresh/paging | Current UI sends limit/offset. Actor/action/entity/date filtering requires API work. No create/edit/delete controls. |
| Account and access | Keep saved account/membership data grouped and read-only | No page search, save or add-member control until those capabilities are implemented. Organization creation remains a shell-context action. |

## 5. Density, language and accessibility

- Keep the current design identity and page-width/breakpoint conventions. Use token spacing: approximately 8 px within compact action groups, 16 px between fields, 24 px between work sections. Do not fix density by shrinking all text or touch targets.
- Desktop toolbars use available horizontal space and wrap safely; narrow screens stack search then filters/actions. Tables scroll within their region instead of forcing page-wide horizontal overflow. Key operational identity/status/quantities remain discoverable.
- Use the same visual rank for headings, labels, helper text and errors. Put lengthy optional explanations in the existing details pattern; permission failures, validation and uncertain-outcome warnings stay visible at their relevant scope.
- Keep visible labels, accessible names, unique field IDs, named search landmarks, meaningful table headers and visible focus. Escape, Tab, Enter, focus return and mobile dialog scrolling must continue to work.
- Define labels centrally in the existing EN/TH dictionaries. Use `เพิ่ม + noun` for master data, `สร้าง + document` for documents and explicit verbs for operations. Distinguish modal `ยกเลิก` from business `ยกเลิกเอกสาร`; read-only/uncertain dialogs use `ปิด` where applicable.
- Show quantities and money with existing exact formatting helpers. Keep integer thousandths/minor units and API-authoritative stock operations intact.

## 6. Rollout and ownership

1. **Shared contract and two representative screens.** Frontend owns `ui/action-dialog.tsx`, shared toolbar/picker presentation, translations and layout CSS. Prove the standard with products and inventory balances, including previously failing behavior tests before implementation.
2. **Catalog and locations.** Frontend owns directory-to-detail selection integration, metadata/supplier recovery preservation and page-action placement. Relocate category/policy launchers without duplicating controllers. API-dependent new search remains excluded from this UI slice.
3. **Documents and operational actions.** Frontend applies heading actions and semantic icons/variants across purchasing, transfers, replenishments, counts, imports, intelligence and approvals. Preserve direct action routes, dirty drafts, confirmation and same-key recovery.
4. **Remaining collections and verified API extensions.** Align audit/history/account presentation. Backend owns new query semantics and authorization; contracts own public query definitions; database work, if required, owns bounded queries/indexes. Every new server filter is a separate feature slice with relevant tenant/branch and paging regressions.

These are responsibility boundaries, not authorization to create commits, deploy or start parallel edits. Existing unrelated TODO entries and uncommitted data work must be preserved. Implementation should extend the existing task tracker when it starts; this proposal does not mark any application task complete.

## 7. Acceptance and verification

- Each primary collection has one page-level search scope, or an explicit absence when no search capability exists. The header and form picker searches have distinct labels and targets.
- A product/supplier can be selected once and managed without a second same-page lookup. List query/page survive returning from details or action dialogs; current read/permission contexts still gate editing.
- The main permitted create action is in the same heading position across applicable routes. Read-only routes have no invented mutation action. Plus icons mean creation; submit/cancel/receive/import/forecast use their correct intents.
- Catalog, inventory and supplier list search follow the same explicit-submit contract. Enter applies exactly once; clear, refresh, error retry, changed filters, older pages and slow responses behave as documented. Reference search never implies full-directory search when it is local.
- Selection across reference pages, permission revocation, organization/session changes, archived records, stale document versions and retained uncertain requests remain safe. Opening/closing controls issues no business mutation; retry preserves the original request identity.
- Check all affected routes in EN/TH at 1440, 768, 390 and 320 CSS px, plus 200% zoom on representative list and form flows. Cover empty/loading/error/denied/long-text/multiple-page states, keyboard-only operation and visible focus. Browser API fixtures prove client behavior only; report real signed-session/database acceptance separately.
- Run focused behavioral tests first, then `npm test`, `npm run lint`, `npm run typecheck`, `npm run build` from the repository root. Run `node --test scripts/test_web_bundle.mjs` after shared import/route changes. Use the configured Playwright checks for affected flows and perform bounded visual inspection. Run the design detector once on changed UI targets and triage against the retained design system.
- For API/query additions, test the failing case first and verify supported filters, tenant/branch isolation, paging and contract generation. Update `packages/contracts/openapi.json` and regenerate both swagger artifacts as required; run `node scripts/generate-contracts.mjs --check` plus relevant contract/API/database checks. Do not equate mocked browser success with API acceptance.
- Review the final diff and working tree. Record commands actually executed, failures and skipped capabilities; do not reuse historical test totals as evidence for the new implementation.

## Review boundary

This is a source-backed design recommendation. No frontend, API, schema, test, deployment or existing task-tracker change accompanies it. User-facing behavior choices to review are explicit-submit list search, one-time directory selection for details, semantic action icons, and consistent heading-action placement. Exact component prop names, internal extraction boundaries and test filenames can be settled by the implementer under the constraints above.
