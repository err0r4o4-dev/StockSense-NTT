# Website audit remediation implementation plan

> **For agentic workers:** Use `superpowers:executing-plans` task-by-task in the main agent. Preserve concurrent work; do not create commits or branches.

**Goal:** Deliver the first remediation batch for confirmed website audit findings, starting with broken choices and UUID-based workflows. Quantity-input conversion, multi-line creation/receiving, forecast pagination and remaining document/account identities stay explicitly open in `TODO.md`.

**Architecture:** Keep data access tenant-scoped and feature-owned. Preserve authoritative Go calculations, integer API contracts, retained requests and server authorization. Reuse existing UI primitives and mint/emerald design.

**Tech Stack:** React, TypeScript, TanStack Query, RHF/Zod, Vitest, Playwright; Go/Chi where API contracts need enrichment.

**Spec:** `.local/website-audit-20261025/report.th.md` (local evidence), `AGENTS.md`, `docs/architecture/system.md`, `DESIGN.md`.

## Global constraints

- Quantities use integer thousandths; money uses integer minor units.
- Scope queries and foreign-key relationships by organization. Authorize branches server-side. Fail closed.
- Synthetic data is opt-in. Never fabricate metrics or claim unverified integrations work.
- No deployment, push or paid services without approval.

## Review focus

- Generic and validated selectors mounted together must retain separate query contracts.
- Denial, malformed cached pages and tenant replacement must conceal unauthorized choices.
- Saved selections beyond the first page must survive editing and uncertain retries.
- Session outages must hide protected content while permitting recovery without logout.
- Exact decimals, organization currency and absent reference metadata must remain truthful.

### Task 1: Reference cache isolation

Files: `reference-selects.tsx`, `reference-selects.test.tsx`, existing location choice tests under `apps/web/src/features`.
Interface: retain `ReferenceSelectProps`; isolate infinite-query cache from validated page ownership.
- [x] Run the existing failing location creation tests, add coexistence regression and observe failure.
- [x] Separate incompatible query cache keys without weakening branch validation.
- [x] Run generic, strict branch and location creation regressions.

### Task 2: Product identity and complete selectors

Files: purchase revisions, receiving forms/history, transfer/count history, reference selectors and their focused tests.
Interface: UUID remains submitted value; name/SKU is visible when supplied by authorized data; technical IDs remain available in details.
- [x] Test saved and later-page products, selection, denial and retry behavior; the final reviewer also identified the saved-line removal regression, verified RED before correction.
- [x] Replace manual product UUID entry; extend operational choices with pagination.
- [x] Resolve receipt/transfer product names through authorized endpoints; never invent document numbers. Unavailable metadata remains explicit.
- [x] Verify retained request bodies/keys and focused workflows.

### Task 3: Intelligence and numeric presentation

Files: `operations.tsx`, new feature-owned presentation helpers/tests, quantity inputs/formatters, supplier terms.
Interface: actual forecast points/names and explanation facts; exact display/input conversion preserving integer API values and currency.
- [x] Add examples for saved forecast points, minor-unit costs and saved explanations; exact decimal input conversion remains open below.
- [x] Render real forecast points, names, limitations and recommendation currency; move presentation out of the route adapter.
- [ ] Convert quantity inputs/displays and supplier prices consistently while preserving exact integer API contracts.
- [ ] Add multi-line workflow/receipt UX within existing atomic mutation contracts.
- [ ] Verify boundary values, max limits, duplicate lines and retry preservation.

### Task 4: Recovery and collection access

Files: session gate/tests, replenishment/forecast collection adapters and API paging if required.
Interface: recoverable `/me` errors hide children and preserve context; invalid identity/401/403 and subject change clear it.
- [x] Add failing transient-error/retry tests and replenishment page-continuation tests.
- [x] Implement recoverable session errors and replenishment paging without fake totals.
- [x] Run authorization, collection and mutation regressions.
- [ ] Add forecast history pagination across API and UI; existing API still returns latest 100.

### Task 5: Mobile, Thai and initial load

Files: `workspace-standards.css`, Thai dictionaries, app route imports/styles and build tests as needed.
- [x] Verify mobile footer gap and missing static Thai strings from audit; footer copy is 19.19 px at 390 px.
- [x] Correct flex sizing and audited static translations while preserving concurrent additions.
- [x] Reduce initial import/font loading overhead and compare built asset sizes; main JS 845.69 → 743.05 kB. Existing >500 kB warning remains.

### Task 6: Acceptance

- [x] Run focused tests, full web suite (1,445/1,445), lint, typecheck/build, contracts and bundle checks (3/3).
- [x] Inspect EN/TH desktop/mobile behavior with local fixtures and zero unexpected writes: route matrix 128/128 plus 36/36 focused cases.
- [x] Review diff/status and update existing TODO with verified first-batch completion and remaining scope.
- [x] Report real checks separately from live authentication/database/AI acceptance.

Evidence and batch limitations: `docs/ux/website-remediation.md`. Keep the unfinished tasks above open; this batch does not close all 15 original findings.
