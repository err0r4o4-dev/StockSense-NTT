# System Action Dialogs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Apply the approved centered-popup action flow throughout the existing operational web application.

**Architecture:** A local shared ActionDialog wraps existing feature forms; form hooks retain business ownership. An optional local context communicates form lifecycle to the enclosing dialog, while forms continue to work when composed without a dialog. Native dialogs remain inline in the page DOM. No global modal manager or network/DOM success inference.

**Tech Stack:** Existing React 19, TypeScript, React Router, RHF/Zod, TanStack Query, Vite, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-25-system-action-dialogs-design.md`

## Global Constraints

- Preserve feature permissions, tenant/branch scope, immutable attempts, exact quantities and stock/approval semantics.
- No new dependencies, backend/schema changes, demo data, commits, branches, publishing or deployment.
- Keep unrelated roadmap work and user changes.
- Forms remain mounted when concealed; only explicitly discarded unsent drafts may reset.

## Review Focus

- Select popups in native top-layer dialogs must accept pointer and keyboard selection.
- Revoked authority, tenant switching and late responses must not expose or confirm another context's records.
- Pending/uncertain mutations must not lose their original body/key or accidentally submit twice.
- Dirty cancellation, browser navigation and direct action URLs must preserve a useful return page.
- Long forms and file review must keep actions reachable at 320px, with EN/TH, focus restoration and reduced motion.

### Task 1: Shared dialog and existing creation launchers

**Files:** create `apps/web/src/ui/action-dialog.tsx`, `action-dialog.css`, `action-dialog.test.tsx`; modify `ui/select.tsx`, `task-creation-page.tsx`, `app.tsx`, relevant tests and i18n.

**Interfaces:** `ActionDialog({title, triggerLabel?, children, size?: 'small'|'large', open?, onOpenChange?, initialOpen?, onDiscard?})`; `useActionDialog()` exposes `formId`, `complete(message?)`, `close()`; `useDialogForm({dirty, busy?, uncertain?, onDiscard?, success?, successMessage?})` registers lifecycle locally; `DialogSubmit` portals a native button to the dialog footer with the owning form ID (inline outside dialogs). Use unique form IDs, retained children and an explicit discard callback for forms whose hook lives above the wrapper.

- [x] Write and run failing tests for role/name, focus, dirty/discard, pending/uncertain state, success and Select integration.
- [x] Implement local native-dialog lifecycle, sticky action footer, safe retained drafts and translations; update all four TaskCreationPage launchers plus organization creation.
- [x] Run focused tests/typecheck, review core diff and establish the interface for remaining tasks.

### Task 2: Catalog forms

**Ownership:** `apps/web/src/features/products/**` and their tests only. Consume the shared interface from Task 1. No shared/core edits.

- [x] Add failing integration tests for metadata add and detail edit dialogs; run RED.
- [x] Migrate category creation/rename/assignment, barcode/unit creation, product/supplier detail editors, supplier terms creation/editing and catalog archive/restore confirmation surfaces. Keep reads/filtering on the page and all existing recovery checks.
- [x] Report lifecycle from RHF/recovery; close only on confirmed callbacks; preserve tests' domain assertions and run the focused cluster.

### Task 3: Workflows and inventory operations

**Ownership:** `features/workflows.tsx`, `goods-receipt-form.tsx`, `transfer-dispatch.tsx`, `purchase-release.tsx`, `workflow-submit.tsx`, `workflow-cancel.tsx`, `inventory-counts.tsx`, `inventory-adjustment.tsx`, and their tests. Consume Task 1 interface.

- [x] Add failing direct-action URL/list-backdrop and action recovery regressions; run RED.
- [x] Migrate creation, adjustment/count, submission/release/cancel, dispatch/receipt forms. Direct `/new` URLs open over their list and close to it. Preserve current document/version/quantity/authority behavior.
- [x] Keep immutable retry attempts; report lifecycle and confirmed success; run focused workflow/inventory tests.

### Task 4: Approvals and policies

**Ownership:** `features/approvals/**` and tests only.

- [x] Add and run RED for decision/policy/revision dialogs.
- [x] Migrate order revision/recall, decision/reason, policy create/edit and policy state confirmation forms. Add/remove rows stays within the active form. Preserve version and approval snapshot guards.
- [x] Run focused approval tests; review semantic actions and lifecycle.

### Task 5: Imports and intelligence

**Ownership:** parent: `features/imports/sales-import.tsx`, `features/operations.tsx`, page wiring, integration/E2E tests and translations.

- [x] Add and run RED for direct import URL and forecast-request modal.
- [x] Keep history/results/risk filters visible; wrap import workspace in a large modal and forecast request in a normal modal. Preserve file-review state and original import recovery; no upload before confirmation.
- [x] Run focused import/intelligence checks; verify all non-safe forms are accounted for in a source inventory.

### Task 6: Whole-system verification

- [x] Run full web tests, lint, typecheck, build, bundle and contract-drift checks; fix affected regressions without weakening safeguards.
- [x] Run batched EN/TH Chromium desktop/mobile coverage for launchers, direct URLs, dirty/cancel, pending/recovery, dropdown and focus. Inspect both device classes together; one fix pass and one confirmation pass.
- [x] Obtain independent source review; resolve findings; review final diff, update this plan and TODO with exact commands/results/limits. Record browser fixture and signed-session/PostgreSQL limits; retain existing bundle/design advisories honestly.

## Verification outcome

Full web: 84 files / 1,364 tests; lint, typecheck and build passed. Bundle 3/3, contract drift and final diff checks passed. Chromium EN/TH desktop/mobile: 80/80 with intercepted APIs. Independent source review findings were resolved and scoped retained-request re-review found no bypass. See `docs/ux/action-dialogs.md` for coverage, command evidence, existing warnings and signed-session/PostgreSQL limits. No deployment or database changes.
