# Phase 3 catalog lifecycle coverage

Phase 3 remains **IN_PROGRESS**. This coverage register distinguishes implemented behavior from missing operations and acceptance infrastructure. The authoritative API remains `packages/contracts/openapi.json`; Go owns permissions, business mutations and transactional PostgreSQL access.

| Operation | Product | Supplier | Remaining acceptance/gap |
| --- | --- | --- | --- |
| Create/read | Existing tenant API and catalog UI; Milestone 1 same-key creation recovery | Same | Real-session/PostgreSQL creation-recovery acceptance pending |
| Edit | Existing SKU/name/safety edits with immutable UUID/base unit | Existing name/lead-time edits | Milestone 2 adds session-scoped same-key reconciliation to both; current Go/PostgreSQL/race and real-provider acceptance BLOCKED |
| Conflict handling | Existing row-locked expected SKU/name/safety guard | Existing row-locked expected name/lead guard | Browser preserves first definitive conflict/reload and uncertainty; guards are expected-value comparisons, not monotonic versions or ABA detection |
| Archive | No archive state, endpoint or UI | No archive state, endpoint or UI | NOT_STARTED; requires paired migration, runtime privileges, authoritative API, downstream rules and DB acceptance |
| Restore | Not implemented | Not implemented | NOT_STARTED; depends on archive state/concurrency rules |
| Search | Existing server `search` by SKU/name and paginated metadata selection | No server name search in current supplier list | Supplier search remains a backend/contract gap; do not silently filter just one server page and claim complete search |
| Filtering | Product/category assignment exists, but no category/status list filter | No active/archived status filter | Define filters together with lifecycle semantics and tenant-safe API handling |
| Pagination | Existing stable server limit/offset and metadata selection | Existing stable server limit/offset and paginated supplier selection/terms | Main catalog summary tables still show only the first page; complete directory navigation remains independent UI work using existing API bounds |

No hard-delete API is added. Category/barcode/descriptive-unit management retains its documented subset; barcode/unit edits/removal are not implicitly delivered by product identity maintenance.

## Current edit acceptance

- Preserve explicit original expected fields and exact integer payloads. Keep existing bounds, normalization, zero handling and base-unit immutability.
- Serialize writes by organization/resource/record, including remounted observers. Freeze inputs/discard while pending or uncertain.
- Retry the same logical edit with its original body and key. Never replace original expected fields with a newer read while reconciling an uncertain attempt.
- A first definitive 409/conflict or 422/validation_error permits draft correction; a first conflict also offers explicit latest-detail reload. A subsequent error after uncertainty cannot authorize replacement/discard.
- Check current successful/idle administrator or purchasing-manager membership at the write boundary. Denial stays quarantined until explicit fresh access retrieval. Duplicate/malformed/unresolved memberships fail closed. These controls supplement server authorization.
- Confirm only matching saved UUID, organization and submitted values; product base unit must remain unchanged. Late completion cannot close/confirm a different tenant or record's editor.
- Refresh tenant-keyed references/planning/detail queries after confirmation. An idempotent replay confirms the original saved operation; current reads may contain later authorized changes.
- Application session memory supports route/selection round trips. Hard reload, tab closure, separate tabs and crash recovery have no durable guarantee. After losing that memory, inspect saved records before submitting another edit.
- Verify real server replay returns the original saved UUID without another audit/outbox event. Verify tenant/forbidden-role rejection and scoped replay after role/branch-authority changes on an isolated database. These final checks remain BLOCKED until an approved Go/PostgreSQL path and designated signed identities are available.

Catalog resources are organization-wide. Existing branch restrictions must continue to affect the server's scoped-idempotency hash; they do not introduce new branch ownership for product/supplier catalogs.

## Archive/restore acceptance to settle before implementation

The archive model must preserve existing stock, ledger, sales, supplier terms and saved purchase/transfer snapshots. Its contract must explicitly define which new planning/procurement/import/catalog mutations exclude inactive records and which historical/in-flight operations remain valid. Restoring an identity must preserve its UUID and uniqueness constraints rather than recreate it.

Before delivery, verify tenant/RBAC denial, stale/concurrent transitions, same-key replay, atomic state/audit/outbox, archived list/detail/search/filter behavior, historical readability, downstream business rules and guarded rollback against isolated PostgreSQL. No browser-only archive flag, physical deletion or automatic historical rewrite can satisfy this scope.

The approved Go execution path remains absent. The later P0 checkpoint supersedes the earlier permission to continue directory work: verify the database security fixes and complete coordinated restricted-runtime acceptance before starting another Phase 3 feature. Do not change Session A databases, runtime services, evidence or fixtures to obtain acceptance.
