# Task-specific submenus

Implement the approved in-chat design: preserve all twelve main areas; give independent tasks their own URLs and render only the selected task. Existing business validation, permissions, tenant keys, immutable recovery requests and stock authority remain unchanged. No deployment, branch or commit.

## Tasks

1. Add navigation integration regressions (RED), a typed route/menu registry and accessible disclosure navigation. Parents redirect to their default child; direct links and browser history retain active groups. Dashboard/audit/settings remain direct entries. Keep brand edits intact.
2. Split catalog into products/categories/suppliers/terms, locations into branches/storage, inventory into balances/movements/adjustment/count entry/history, imports into new/history, intelligence into forecasts/risks/simulation. Reuse feature controllers with optional view props; legacy direct component consumers keep defaults. Creation lives behind explicit buttons where the design specifies it.
3. Split purchases into list/create/receive/receipt history; approvals into inbox/history/policies; transfers into list/create/dispatch/receive/history; replenishments into list/create. Keep document operations with saved-document selection. Filter receipt history using existing server document_type support, scoped query keys and response validation.
4. Add shared route-aware dirty-form protection, breadcrumbs, focus and mobile navigation behavior, and EN/TH strings. Preserve existing recovery controllers across route remounts and tenant changes. Avoid new authoritative browser stock arithmetic.
5. Run focused suites then full web tests, lint, typecheck, build, bundle regressions and local intercepted browser checks for all child routes, desktop/mobile and both languages. Independent review once; fix important findings with regression coverage. Update TODO and screen registry with evidence and limitations.

## Interfaces

`navigation.ts` owns path/label/icon metadata and parent defaults. Routes use the same metadata for redirects; feature components own view selection. `NavigationGuard` owns unsaved DOM form changes and SPA navigation confirmation using the existing single-root route through createBrowserRouter so useBlocker can intercept history navigation. Feature views accept explicit string unions, defaulting to existing composite behavior for direct consumers. Receipt history accepts optional purchase/transfer type and retains legacy unfiltered behavior when absent.

## Review focus

- Every visible child resolves to a task-only screen, including deep links and parent redirects.
- Switching organizations must conceal old drafts, records and pending requests.
- Receiving/stock operations must retain existing same-key recovery and authorization safeguards.
- Receipt pagination and cache keys must include document type; reject mismatched responses.
- Dirty-form cancellation and mobile focus must not strand the user or lose unrelated work.

## Execution notes

Use the existing checkout and TODO as explicitly requested by project policy; no branch/worktree/commit. The approved chat is the design authority. Execute inline, with one independent review at the end. Existing backend endpoints bound enhancements: do not invent filters, totals, document numbers or integrations.

## Verification result

Local verification completed on 2026-10-24:

- `npm test --workspace @stocksense/web`: 76 files and 1,310 tests passed.
- `npm run lint --workspace @stocksense/web`, `npm run typecheck --workspace @stocksense/web` and `npm run build --workspace @stocksense/web`: passed. Vite retains the existing >500 kB chunk warning.
- `node --test scripts/test_web_bundle.mjs`: 3/3 passed, including deferred operational routes and optional chart dependencies.
- `node .local/verify/submenus/run.cjs submenu-navigation.spec.ts workflow-quantities.spec.ts catalog-edit.spec.ts catalog-directory.spec.ts catalog-create.spec.ts sales-import.spec.ts`: final affected browser run 36 passed, 1 real-provider test skipped. All 30 child routes were checked at 1440/390/320px, including EN/TH, keyboard/drawer behavior, draft cancellation/discard and browser Back. Final desktop/mobile screenshots were visually reviewed.
- The earlier broader intercepted run had 52 passed, 9 skipped and 3 failures. Corrected the helper waiting for the previous page heading and the immediate Back/discard regression; the affected cases pass in the final run above. The entire broader browser suite was not rerun after those fixes.
- Independent read-only review and bounded follow-up found no material findings. `git -c core.safecrlf=false diff --check` passed. The design detector reports only the two preexisting Inter font warnings.

RED/GREEN regressions cover route isolation, receipt type validation, stale receiving selection, non-form import drafts, immediate Back after discard, and original-document/key recovery before returning to a selected document. Browser API/session responses were intercepted for local presentation checks. Real Cognito signed-session/backend acceptance was not executed; this work makes no deployment or real-provider acceptance claim. Existing user and concurrent deployment/branding edits were preserved.
