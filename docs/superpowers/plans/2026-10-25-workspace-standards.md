# Workspace standards implementation plan

> Execute with `superpowers:executing-plans`, test-first, in the current authorized workspace. Preserve concurrent work; no commits, branches or deployment.

**Goal:** Apply predictable page actions, compact list tools and one-time record selection throughout the authenticated workspace.

**Architecture:** Extend `Page` with a page-action slot. Nested feature controllers portal only their launch buttons into that slot; forms and recovery stay mounted under feature ownership. Keep shared UI free of feature/API dependencies. Use current detail readers for selected catalog records.

**Stack:** React 19, TypeScript, Vite, TanStack Query, Vitest, Playwright, existing mint/emerald CSS and native dialogs.

**Spec:** `docs/superpowers/specs/2026-10-25-workspace-standards-design.md` (user authorized implementation in this conversation).

## Constraints and rulings

- Preserve unrelated modified live-data files and the existing TODO. Current live-data behavior supersedes the proposal's routine refresh placement: do not restore suppressed refresh buttons.
- Preserve dirty forms, current permissions, tenant boundaries, original idempotency keys, versions and uncertain outcomes. Move triggers rather than form controllers.
- Native execution in the current workspace follows the user's no-branch/no-commit rule. Final independent review is read-only.
- Implement supported UI search only. New API filters are future separate features, not incomplete frontend controls.
- Keep direct action URLs, secondary record actions, login identity and exact quantity/money semantics.

## Review focus

1. Moving a launcher must not remount a dirty or uncertain form.
2. Header actions must disappear correctly on route/permission changes and remain usable at 320px.
3. Selecting a catalog record must validate current tenant/detail access and retain recovery while reads refresh.
4. Draft searches must not submit before explicit application; clear/slow responses and paging must remain correct.
5. Existing realtime updates must keep functioning without reintroducing routine refresh controls.

## Task 1: Shared page actions and coverage

Files: `ui/page-actions.tsx`, `ui/action-dialog.tsx`, `app.tsx`, `ui/page-actions.test.tsx`, `styles.css`, `operational-ux.css`.

Interface: `PageAction` portals its children to `PageActionSlot`; `PageActionProvider` owns the slot. `ActionDialog` gains `placement?: "inline" | "page"`, `icon?: LucideIcon`, `variant?: "primary" | "secondary" | "danger"`, while preserving current props.

- [x] Write failing tests: nested launcher appears beside the heading, dirty draft survives closing/reopening, non-create icon is independent of button emphasis, and standalone dialogs still work.
- [x] Run focused Vitest and observe missing behavior.
- [x] Add shared slot and semantic launcher options; keep dialog/controller in original position.
- [x] Run focused tests and existing action-dialog/task-creation regressions.

## Task 2: Every task's page actions

Files: catalog category management/tasks, inventory adjustment/counts, operations, workflows, sales-import, approval-policies, transfer-dispatch, goods-receipt-form.

Consumes: Task 1 slot and launcher props. List create links use existing action URLs; direct dialogs keep their return targets. Add category creation in page slot only on its own task. Keep metadata creation contextual.

- [x] Add route-level tests for heading actions on category, counts, import, forecast, policy and document lists; prove opening is read-only.
- [x] Observe failures, then opt main task launchers into page placement and correct operation icons.
- [x] Add primary create links on purchase/transfer/replenishment lists; retain direct URL behavior and permission controllers.
- [x] Run route/action tests and affected workflows regressions.

## Task 3: List tools and catalog selection

Files: catalog directory/category filter/tasks, selected product metadata, supplier catalog, inventory filters, i18n and workspace CSS.

Interface: catalog directory optionally reports selected record ID to its owning task; selected detail workspace reuses validated detail and metadata readers. Standalone metadata/supplier forms retain their existing selection behavior. Page search applies draft text and filters together by explicit submit.

- [x] Add failing tests for one-time record selection, no duplicate lookup, denied detail reads, explicit search/clear and combined filters.
- [x] Implement toolbar grouping, compact category auxiliary controls, secondary detail workspace and semantic action styling.
- [x] Preserve selected outside-page choices, retained attempts and current live-data refresh suppression.
- [x] Run affected catalog/inventory/locale tests; update intentional old auto-search expectations to the new explicit contract while preserving request and isolation assertions.

## Task 4: Whole-workspace verification

Files: `e2e/workspace-standards.spec.ts`, docs/ux/workspace-standards.md, existing plan/TODO evidence.

- [/] Browser-check every 32 current task/direct routes, EN/TH, 1440/768/390/320px; inspect desktop/mobile together, then one correction/confirmation pass. Existing route/operational browser specs cover the matrix; the new intercepted matrix exceeded the single-run timeout and is recorded in docs/ux/workspace-standards.md.
- [ ] Verify keyboard, opening without writes, direct URLs, long labels, list selection, search and draft protection. Screenshots/fixtures prove frontend behavior, not real signed-session writes.
- [/] Run `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`, `node --test scripts/test_web_bundle.mjs`, contract drift and diff checks. Web tests/lint/typecheck/build passed; bundle/contracts/diff checks remain.
- [x] Run one design-detector pass on changed targets, get independent source review, address material defects and record actual limitations.
- [x] Update only this task's TODO statuses with fresh evidence; retain all existing unfinished work.
