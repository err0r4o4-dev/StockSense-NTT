# Operational UX implementation plan

> **For agentic workers:** Execute with superpowers:executing-plans, locally in this session; one fresh read-only review at the end. No branches, commits, deployment or publishing.

**Goal:** Apply the approved mint/emerald operational UX flow: plain EN/TH copy, semantic actions and statuses, readable tables, server-wide inventory search/filter/sort and document progress.

**Architecture:** Keep feature-owned React screens and the existing Go tenant/branch authority. Shared presentation components format existing facts without computing authoritative stock. Extend only the read-only inventory query and its OpenAPI contract for filtering and display metadata.

**Tech stack:** React 19, TypeScript, Vite, TanStack Query, Go/Chi, PostgreSQL, Vitest and Playwright.

**Spec:** User-approved flow in this conversation: six steps covering copy, colors, composition, tables, document workflow and desktop/mobile verification. Existing `DESIGN.md` is the visual authority; this is refinement, not a replacement theme.

## Global constraints

- Preserve all pre-existing work, authentication, tenant/branch checks, stock transactions and mutation recovery.
- Use emerald primary actions, white secondary actions, red sign-out text, red destructive actions, and labeled neutral/success/warning/info/danger status badges.
- Quantity formatting converts integer thousandths for display only; retain exact values, zero, and server availability. Do not relabel unchanged thousandths inputs as normal units.
- Search/filter/sort operate before pagination on the server; never filter only a loaded page or invent totals, names, units or risk states.
- Keep login branding, keyboard/mobile navigation, unsaved-form protection and EN/TH switching working. No dependencies or services need installing.

## Review focus

- Unknown statuses remain neutral; approval and transit must not imply completion.
- Unsafe/fractional quantities or foreign tenant rows must fail closed, including after refresh and organization switching.
- Search literal `%`, `_`, Thai and quotes must not expand matches; sort values must be allowlisted.
- Sign-out preserves a dirty draft unless the user explicitly discards it; failed logout preserves the session.
- At 320px and 200% zoom, controls remain reachable; wide data scrolls inside a named keyboard-accessible region.

## Tasks

- [x] 1. Add failing tests for exact display quantities, semantic statuses, accessible shared tables, dirty sign-out and inventory search parameters. Extend existing inventory regressions without removing denial, stale-response or malformed-data coverage.
- [x] 2. Implement shared status badges, document progress, labeled table regions and numeric cells; refine shared copy, action styles and responsive spacing. Apply badges/progress to purchase/transfer workspaces and format actual currency in purchase summaries.
- [x] 3. Extend the inventory read with validated literal search, branch/location filters and allowlisted stable sorting; add persisted branch name/product unit metadata and matching authoritative/generated contracts. Update inventory UI with safe query keys, explicit filter submission/reset, ordinary units, names-first cells and expandable technical details.
- [x] 4. Run focused tests, full web tests, lint/typecheck/build, contract/bundle checks and available Go checks. Run EN/TH desktop/mobile browser scenarios including keyboard, errors, empty results, pagination and logout. Inspect one batched screenshot round; fix concrete defects and confirm once.
- [x] 5. Read-only independent review of the task diff, fix warranted findings, document actual evidence and remaining environment limitations, then update the existing TODO entry. Preserve the existing TODO file.
