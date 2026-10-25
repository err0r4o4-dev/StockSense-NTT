# User Understanding and Real-Use UX Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make StockSense understandable for everyday operators by standardizing quantities, identities, workflow guidance, state messages, permissions, and English/Thai terminology without changing server authority or stock semantics.

**Architecture:** Keep the existing feature-owned React screens and Go/API contracts. Add shared presentation contracts for terminology, user-facing state classification, technical-details disclosure, and workflow progress; each feature remains responsible for its own data and mutation safeguards. The browser continues to display server-supplied stock and money values and never becomes authoritative.

**Tech Stack:** React, TypeScript, Vite, TanStack Query, React Hook Form, Zod, existing i18n JSON dictionaries, Vitest, Playwright browser fixtures, Go API/PostgreSQL/Cognito for runtime acceptance.

**Spec:** `docs/ux/user-understanding-spec.md`

## Global Constraints

- Cognito/BFF authentication and server-side organization/branch authorization remain authoritative.
- Quantities remain integer thousandths internally; money remains integer minor units internally.
- Stock, movements, audit, outbox, and idempotency behavior must not be weakened or recalculated in the browser.
- In-transit stock remains unsellable; counts remain absolute observations; simulations and recommendations never mutate stock.
- Preserve existing user-owned changes and the current feature boundaries. Do not reset, reformat, commit, push, deploy, or introduce paid services.
- Synthetic and intercepted fixtures may verify presentation only; they must not be reported as real Cognito/PostgreSQL acceptance.

## Review Focus

- A signed adjustment, count, receipt, or import must show the same business quantity the server receives, including fractional and negative values where allowed.
- A stale or uncertain mutation must preserve the original body/key and must never offer a replacement action that could duplicate stock or sales data.
- A restricted user must see the correct branch scope and a useful explanation when a control is hidden or denied.
- A missing metric must distinguish no records, insufficient data, unsupported feature, permission denial, and transport failure.
- English/Thai copy must preserve meaning, interpolation, accessibility labels, and user-supplied names without silently exposing API diagnostics.

---

### Task 1: Establish the shared UX contract

**Files:**
- Modify: `docs/ux/screen-registry.md`
- Create: `docs/ux/user-understanding-spec.md`
- Create: `docs/superpowers/plans/2026-10-25-user-understanding-ux.md`
- Test: documentation review plus `git diff --check`

**Interfaces:**
- Produces the terminology, screen matrix, state taxonomy, product-gap register, and acceptance criteria used by all later tasks.

- [x] **Step 1: Record the approved screen matrix and terminology contract**
- [x] **Step 2: Record explicit product gaps and runtime acceptance boundaries**
- [ ] **Step 3: Review the contract against all twelve navigation areas and thirty task routes**

Verification: every navigation area in `apps/web/src/navigation.ts` maps to one row in the spec, and every acceptance criterion has an owning implementation task below.

### Task 2: Add terminology and translation completeness checks

**Files:**
- Modify: `apps/web/src/i18n/core.ts`
- Modify: `apps/web/src/i18n/error-text.tsx`
- Modify: `apps/web/src/i18n/*.th.json`
- Test: `apps/web/src/i18n/i18n.test.tsx`, new focused terminology/coverage test

**Interfaces:**
- Produces a stable user-facing terminology map and a test that fails when reviewed static copy has no Thai translation or uses forbidden primary labels.

- [ ] **Step 1: Add failing coverage tests for missing keys and forbidden primary terms**
- [ ] **Step 2: Implement the shared glossary and complete Thai keys without changing user-supplied server names**
- [ ] **Step 3: Map API diagnostics to safe actionable copy and retain technical detail only for supported admin details**
- [ ] **Step 4: Run focused i18n tests, typecheck, and lint**

### Task 3: Make organization and branch context persistent and explicit

**Files:**
- Modify: `apps/web/src/app.tsx`
- Modify: `apps/web/src/navigation.ts`
- Modify: `apps/web/src/task-navigation.tsx`
- Modify: `apps/web/src/workspace-help.tsx`
- Test: `apps/web/src/shell.test.tsx`, `apps/web/src/routes.test.tsx`, new context/scope regressions

**Interfaces:**
- Consumes the organization membership snapshot and route context already used by the shell.
- Produces a reusable visible context presentation for active organization, authorized branch scope, current task, and read-only/administrator guidance.

- [ ] **Step 1: Write failing tests for organization switching, branch scope visibility, direct routes, and settings discoverability**
- [ ] **Step 2: Implement the context presentation without changing session storage or authorization**
- [ ] **Step 3: Verify route heading focus, mobile drawer behavior, keyboard escape, and tenant reset**

### Task 4: Standardize technical identity disclosure

**Files:**
- Modify: `apps/web/src/ui/record-table.tsx`
- Modify: `apps/web/src/ui/table-content.tsx`
- Modify: `apps/web/src/features/imports/sales-import.tsx`
- Modify: `apps/web/src/features/approvals/approvals.tsx`
- Modify: `apps/web/src/features/workflows.tsx`
- Modify: `apps/web/src/features/goods-receipt-form.tsx`
- Modify: `apps/web/src/features/intelligence-results.tsx`
- Modify: `apps/web/src/features/audit/audit-trail.tsx`
- Modify: `apps/web/src/features/settings/account-settings.tsx`
- Test: affected feature tests plus a shared technical-details disclosure test

**Interfaces:**
- Primary display uses human names/SKUs/locations/document references.
- Technical details remain collapsed, labeled in plain language, and copyable for support.

- [ ] **Step 1: Write failing tests that assert human identity is primary and UUIDs are advanced details**
- [ ] **Step 2: Implement explicit display columns and remove generic API-key labels from normal views**
- [ ] **Step 3: Verify copy labels, empty identifiers, Thai labels, and responsive detail dialogs**

### Task 5: Standardize quantity and stock semantics

**Files:**
- Modify: `apps/web/src/app.tsx`
- Modify: `apps/web/src/i18n/core.ts`
- Modify: `apps/web/src/features/inventory-balances.tsx`
- Modify: `apps/web/src/features/inventory-adjustment.tsx`
- Modify: `apps/web/src/features/inventory-counts.tsx`
- Modify: `apps/web/src/features/inventory-count-history.tsx`
- Modify: `apps/web/src/features/inventory-ledger.tsx`
- Modify: `apps/web/src/features/imports/sales-import.tsx`
- Modify: `apps/web/src/features/goods-receipt-form.tsx`
- Modify: `apps/web/src/features/goods-receipt-history.tsx`
- Modify: `apps/web/src/features/intelligence-results.tsx`
- Test: existing quantity/import/count/receipt/ledger tests and new preview/state tests

**Interfaces:**
- Internal request fields remain unchanged (`*_milli`); normal display uses product units and the product base unit.
- Adjustment, count, receipt, reserved, available, and in-transit semantics are each explained before mutation.

- [ ] **Step 1: Write failing tests for labels, examples, signed adjustment preview, count-as-snapshot wording, and accepted/rejected receipt wording**
- [ ] **Step 2: Implement the shared quantity help and feature-owned explanatory summaries**
- [ ] **Step 3: Verify exact request payloads, decimal bounds, negative adjustments, and unchanged server authority**

### Task 6: Add workflow progress and next-action guidance

**Files:**
- Modify: `apps/web/src/ui/status-badge.tsx`
- Modify: `apps/web/src/ui/document-progress.tsx`
- Modify: `apps/web/src/features/workflows.tsx`
- Modify: `apps/web/src/features/approvals/approvals.tsx`
- Modify: `apps/web/src/features/approvals/approval-history.tsx`
- Modify: `apps/web/src/features/approvals/purchase-revisions.tsx`
- Modify: `apps/web/src/features/transfer-list.tsx`
- Modify: `apps/web/src/features/transfer-dispatch.tsx`
- Modify: `apps/web/src/features/goods-receipt-form.tsx`
- Modify: `apps/web/src/features/replenishment-pagination.test.tsx`
- Test: workflow submit/approval/release/dispatch/receive/cancel tests

**Interfaces:**
- Produces a status presentation with current state, next safe action, responsible role, expiry, and stock impact.
- Does not authorize actions in the browser; buttons remain gated by the existing server-backed permission readers.

- [ ] **Step 1: Write failing tests for each lifecycle status and role/branch denial explanation**
- [ ] **Step 2: Implement progress and next-action presentation using existing server status fields**
- [ ] **Step 3: Verify stale version, expired approval, shortage, uncertain retry, and in-transit behavior**

### Task 7: Separate data availability states in Dashboard and Intelligence

**Files:**
- Modify: `apps/web/src/features/dashboard/dashboard-overview.tsx`
- Modify: `apps/web/src/features/dashboard/dashboard-report.ts`
- Modify: `apps/web/src/features/intelligence-results.tsx`
- Modify: `apps/web/src/features/forecast-history.tsx`
- Modify: `apps/web/src/features/operations.tsx`
- Test: dashboard and intelligence state/locale tests

**Interfaces:**
- Produces user-facing state reasons for no records, insufficient history, unsupported panels, permission denial, and transport failure.
- Keeps model/version/training/provenance available under advanced details.

- [ ] **Step 1: Write failing tests for each availability reason and the all-time/authorized-branch scope**
- [ ] **Step 2: Implement reason-specific messages, updated-at display, and clear action links**
- [ ] **Step 3: Verify forecast limitations and recommendation explanations do not imply certainty or automatic action**

### Task 8: Accessibility, mobile, and end-to-end verification

**Files:**
- Modify: `apps/web/src/**/*.css` only where a changed workflow requires it
- Test: affected Vitest suites, `apps/web/e2e`, and a new UX acceptance matrix
- Docs: update `docs/ux/website-remediation.md` with actual verification and limitations

**Interfaces:**
- Covers English and Thai at 1440, 390, and 320px; keyboard focus; dialogs; screen-reader names; zoom and contrast checks.

- [ ] **Step 1: Run focused tests before changes and record failures**
- [ ] **Step 2: Add regression coverage for each changed state, identity, unit, and workflow path**
- [ ] **Step 3: Run lint, typecheck, build, focused browser fixtures, and full web suite**
- [ ] **Step 4: Run real signed-session/PostgreSQL acceptance where the approved runtime and identities exist**
- [ ] **Step 5: Review the final diff and update the acceptance evidence without claiming unrun checks**

## Handoff

This plan is intentionally staged. Tasks 2–7 should be implemented in order because the terminology and state contracts are shared. Task 8 is the release gate. No task authorizes deployment, commit, push, or paid service usage.
