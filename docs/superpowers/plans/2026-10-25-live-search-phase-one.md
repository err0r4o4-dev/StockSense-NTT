# Live search phase one implementation plan

> Execute locally task by task using the test-first and verification workflow. The user approved the preceding page-by-page proposal and requested implementation; no extra approval, branch or commit is needed.

**Goal:** Make the six existing API-supported list/filter surfaces consistent with inventory live search.

**Architecture:** Keep server requests, scope validation and pagination feature-owned. Share only debounce/composition/cancellation behavior between text-search forms. Dropdown-only history filters apply on committed native select changes, ignoring popup search text. Mutations and retained drafts stay explicit and unchanged.

**Tech stack:** React 19, TypeScript, RHF, TanStack Query, Vitest/Testing Library and Playwright.

**Spec:** User-approved route review in this conversation: phase one covers products, suppliers, supplier terms, storage locations, movements and count history. Phases two/three (server-search dropdowns and new API filters) are separate follow-up work.

## Constraints and review focus

- 350 ms typing pause; Enter immediate; committed filters immediate; clear/unmount cancel timers.
- Preserve product SKU/name pattern including whitespace and wildcard semantics; supplier/location trimming and 200 Unicode code-point validation remain intact.
- No requests for unfinished IME words; use the current callback after re-render.
- Reset offset zero; preserve tenant-keyed requests, AbortSignal and stale-result isolation.
- Search must preserve selected supplier and unsaved detail/terms drafts; it never submits a mutation.
- Preserve all pre-existing working tree edits. No deployment, database changes, branch or commit.

## Task 1: Text search and catalog filters

Files: `apps/web/src/lib/use-live-search.ts`; `features/products/catalog-directory.tsx`, `supplier-catalog.tsx`; their existing tests and a hook regression test.

- [x] Add integration tests proving automatic product/supplier/terms search, immediate status/category, latest typed text and clear cancellation; run RED.
- [x] Implement `useLiveSearch(onApply: () => void)` returning `apply`, `schedule`, `cancel`, and input composition/key handlers. Keep latest callback in a layout effect; clear on unmount.
- [x] Connect catalog/terms search to the helper. Preserve each feature's validation and selected-record state; remove redundant Apply controls and update help.
- [x] Verify fake-timer debounce/IME/Enter/unmount tests and existing catalog/draft/tenant regressions.

## Task 2: Location and history filters

Files: `features/locations/location-directory.tsx`, `features/inventory-filters.tsx`, and related tests.

- [x] Add failing storage-location automatic search/filter and history immediate-selection tests.
- [x] Reuse the search helper for storage locations; apply history branch/location/product changes immediately through RHF current values. Ignore dropdown popup search changes.
- [x] Remove redundant Apply controls; add translated help for dropdown-only filters.
- [x] Verify location/paging, movement/count scoping and selected draft behavior.

## Task 3: Verification and handoff

- [x] Run affected regressions, full web suite, lint and production build.
- [x] Exercise six routes in EN/TH desktop/mobile using intercepted browser fixtures; verify actual dropdown commit, Enter/clear and absence of automatic writes.
- [x] Review task diff; update workflow documentation and root TODO with exact evidence and runtime limits. Leave unrelated changes intact.
