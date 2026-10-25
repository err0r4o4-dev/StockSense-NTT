# Workspace layout and action standards

The signed-in workspace now uses one page-level action area beside every page heading. Create and task launchers use a primary button with a semantic icon; contextual record actions remain with their selected record. At narrow widths the action area stacks below the heading and controls can wrap without horizontal overflow.

List tools share a compact collection toolbar. Catalog search, status, and category are draft controls and apply together with Enter or Search. Clear resets both draft and applied values. Inventory filters already use the same explicit Apply/Clear pattern. Read-only and history surfaces keep their live data controls and do not receive an artificial create action.

Catalog products and suppliers can be selected directly from the directory. The selected record opens a validated detail workspace using the existing tenant and permission readers; the old second picker is not rendered. A denied or stale detail read conceals dependent fields and writes until the current read is valid again. Existing dirty form, retained request, idempotency, and realtime behavior stays feature-owned.

## Verification evidence

- Focused workspace/action/catalog tests: 84 tests passed.
- Full web test suite: 92 files, 1,414 tests passed.
- `npm run lint`: passed with zero warnings.
- `npm run typecheck`: passed.
- `npm run build`: passed. Vite still reports the pre-existing large-chunk advisory for the main bundle.
- Impeccable detector: two advisory type-ramp findings (12px/13px supporting labels in the new toolbar); no blocking findings.
- Independent read-only review: no material findings.

The presentation browser matrix is checked through the existing route and operational specs plus the task-owned workspace matrix. The task-owned matrix currently needs a longer run for all route/locale/viewport combinations; intercepted fixtures do not exercise Cognito or real writes. The existing action-dialog verifier reports one supplier-terms denial scenario timeout while waiting for its refresh control; no production mutation was issued.
