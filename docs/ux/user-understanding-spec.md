# User understanding and real-use UX specification

Status: approved direction, pre-implementation. This document defines the shared language, screen responsibilities, state model, and acceptance criteria for the StockSense UX improvement work. It covers the twelve navigation areas and the task-specific routes listed in [screen-registry.md](screen-registry.md).

## Goal

Help a new operator understand what the data means, what action is safe, who can perform it, and what will happen to stock after every action. Keep Go/API authority, tenant isolation, idempotency, and exact quantities unchanged.

## Design rules

1. Show names, SKUs, branch names, locations, document references, and business outcomes first. Keep UUIDs and API fields inside an explicit technical-details section with copy support.
2. Use one user-facing quantity vocabulary. Store integer thousandths internally, but show product units and the product's base unit in normal work areas.
3. Every saved document shows its current status, the next permitted action, the responsible role, and the stock impact.
4. Every list identifies its organization and branch scope. A user must be able to tell whether a view covers one branch, selected branches, or all authorized branches.
5. Every non-ready state explains why it exists and gives the safest next action. Empty data must not look like a system failure.
6. Technical diagnostics, server offsets, idempotency keys, model metadata, and raw response fields belong in advanced details or logs.
7. English and Thai use the same terminology contract. Missing Thai keys must fail review rather than silently falling back to English.

## Shared terminology contract

| Concept | Primary English | Primary Thai | Avoid in primary UI | Required explanation |
|---|---|---|---|---|
| Product quantity | Product units | หน่วยสินค้า | `quantity_milli`, `thousandths` | `1` means one product unit; decimals up to three places are supported where the field allows them. |
| Physical stock | On hand | สต็อกทั้งหมด | Raw thousandths | Quantity physically recorded at the location. |
| Sellable stock | Available stock | สต็อกพร้อมขาย | `available_milli` | On-hand stock after reserved stock is excluded; in-transit stock is excluded. |
| Reserved stock | Reserved | สต็อกที่จองไว้ | Reservation fields | Stock held for an approved operation and unavailable for another sale or transfer. |
| Transfer state | In transit | สินค้าระหว่างขนส่ง | `in_transit` | Dispatched goods have left the source and cannot be sold until received. |
| Delta operation | Stock adjustment | ปรับยอดสต็อก | Signed quantity | A positive or negative correction to the saved balance; show an example before submit. |
| Physical check | Stock count | นับสต็อกจริง | Reconciliation snapshot | Records what was observed; applying it replaces the observed balance and is never additive. |
| Goods receipt | Receive goods | รับสินค้าเข้าคลัง | Accepted/rejected milli | Accepted goods enter destination stock; rejected goods require a reason and remain outstanding where applicable. |
| Approval | Approval step | ขั้นอนุมัติ | Version/step alone | Shows which step is active, who may act, and how many steps remain. |
| Saved revision | Document version | เวอร์ชันเอกสาร | Bare `Version` | Protects against editing an older copy; explain when a conflict occurs. |
| Technical data | Technical details | รายละเอียดสำหรับผู้ดูแลระบบ | UUID in the main card | Exact IDs and references remain copyable for support and reconciliation. |
| Uncertain result | Result not yet confirmed | ยังยืนยันผลไม่ได้ | `unconfirmed`, `same-key` | Do not create a replacement; inspect the saved record or retry the original operation. |

## Screen matrix

| Area | User job | Required context | Primary action | Must be obvious | State and recovery requirements |
|---|---|---|---|---|---|
| Organization and onboarding | Start work in the correct tenant | Organization, current role, branch scope | Choose organization; create one when allowed | Which organization is active and what the user can do | Loading, no organizations, membership missing, session expired, permission recovery |
| Dashboard | Understand current operations | Date scope, authorized branches, update time | Open the relevant work area | Whether a metric is real, unavailable, insufficient, or not supported | Distinguish no sales from unavailable history and from insufficient data |
| Catalog | Maintain products, suppliers, categories, units, and terms | Product/SKU, supplier, active/archived state, currency | Add, edit, archive, or restore | Which fields affect future planning and which do not rewrite history | Stale detail, archived record, denied write, duplicate, uncertain save |
| Branches and locations | Maintain the physical network | Organization, branch, location kind | Add branch or location | Which branch owns a location and whether the user can administer it | Paginated lists, empty directory, denied branch, uncertain creation |
| Inventory | Inspect and correct stock | Branch, location, product, on hand/reserved/available | View balance, record adjustment, create/apply count | Available excludes reserved and in-transit; adjustment is a delta; count is an observed snapshot | No records, filter mismatch, permission, stale snapshot, uncertain mutation |
| Sales import | Add sales observations safely | Branch, source label, product reference type, file, quantity unit | Review then import | No inventory change; duplicates are organization-wide; every row is reviewed before submit | File validation, mapping issues, reference load, import uncertain, retry original |
| Intelligence | Decide what to investigate or replenish | Branch, product, data recency, forecast limitations | View forecast, risk, or recommendation | What the model knows, when it was generated, and why a recommendation exists | No history, insufficient history, no risk, unavailable model, explanation limitations |
| Purchase orders | Buy from a supplier | Supplier, receiving location, terms, expected date, document status | Create, submit, approve, release, receive | Current status, next permitted action, approval expiry, stock impact | Draft, conflict, policy missing, expired approval, uncertain submit/release/receipt |
| Approvals | Make an informed decision | Document, amount, branch, current role, active step, expiry | Approve, reject, request changes | Why the request is in the inbox and what step remains | Empty inbox, wrong role, stale version, expired request, decision retry |
| Transfers and replenishments | Move or replenish goods between locations | Source, destination, products, quantities, approval/reservation state | Create, approve, dispatch, receive, confirm/cancel | Reserved versus in-transit versus received stock; who acts next | No eligible source, approval required, shortage, dispatch/receipt uncertainty |
| Audit | Verify what happened | Event time, actor, action, resource, organization scope | Inspect or refresh saved events | This is recent history, not a complete export; references are technical | Permission, empty page, moving pagination, export unavailable |
| Account and access | Understand identity and access | Signed-in account, organization membership, role, branch restrictions | Inspect; use administrator path for changes | This page is read-only and explains who can change access | Session unavailable, membership missing, branch names unavailable |

## State language

All API-backed screens must classify the current state as one of the following before rendering a message:

- **Loading:** the system is retrieving data; do not imply that records are missing.
- **No records:** the request succeeded and there are no matching records; offer the creation or filter action.
- **Insufficient data:** records exist but are not enough for a forecast, metric, or recommendation.
- **Not supported or not enabled:** the product does not currently provide this capability; state the planned operational alternative when one exists.
- **Permission denied:** the user's current role or branch scope prevents the action; explain the required role or administrator path.
- **Stale or changed:** the saved record changed after the screen loaded; refresh before deciding.
- **Result not yet confirmed:** the server may have committed the operation; never offer a replacement action before inspection or same-operation retry.
- **Server or network failure:** the operation did not complete visibly; provide retry and preserve the safe draft where the workflow contract allows it.

## Acceptance criteria

1. A first-time operator can identify the active organization, branch scope, current task, and next safe action without reading API documentation.
2. Every quantity input and table value states the business unit and gives an example when the value can be fractional or signed.
3. No normal list or action card requires a user to understand UUID, `*_id`, `*_milli`, minor units, server offsets, or idempotency keys.
4. Every purchase, transfer, replenishment, count, adjustment, import, and receipt shows status, next action, actor/role, and stock impact.
5. Empty, unavailable, insufficient, denied, stale, uncertain, and failed states are visually and verbally distinct in English and Thai.
6. Technical details remain available for support but are collapsed by default and copyable without becoming the primary identity of a record.
7. Thai and English have complete key coverage for all static UI copy, consistent terminology, and no silent fallback in reviewed screens.
8. Keyboard navigation, focus after route/dialog changes, 320/390px layouts, zoom, and contrast are verified for every changed workflow. This work does not claim WCAG compliance until the full audit is run.
9. Go/API authorization, integer quantity storage, money precision, idempotency, tenant isolation, and server-authoritative stock calculations remain unchanged.
10. Go/PostgreSQL/Cognito acceptance covers at least one signed identity for each role class, branch denial, tenant switching, mutation retry, and real stock/document effects before go-live.

## Explicit product gaps to track separately

The UX work must not imply that these capabilities are complete: transfer picking/packing, transfer amendment/recall, automated notifications, complete audit/import exports, full settings and membership administration, dedicated analytics routes, and real provider/runtime acceptance. These gaps are recorded in [screen-registry.md](screen-registry.md), [transfers.md](../workflows/transfers.md), and [sales-import.md](../workflows/sales-import.md).
