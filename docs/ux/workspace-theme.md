# StockSense workspace theme

Scope: signed-in application shell and shared operational surfaces. Mode: Operate. The user's supplied category-screen reference is the visual authority. Preserve existing routes, server permissions, data states, forms and the approved logo/mobile login.

## Direction contract

THESIS: A bright mint workspace makes the current task and organization easy to identify, with a pale navigation rail and spacious white work surfaces.

OWN-WORLD: Deep emerald actions, blue-black text, mint selection fills, a near-white green canvas, rounded white panels, line icons, and low-contrast folded ribbon geometry behind the workspace. Reuse the existing Inter/Noto Sans Thai UI faces.

STORY: Users choose their organization, recognize the current navigation group and task, then read or edit the operational record. All empty, permission, error and recovery states retain their real meaning.

FIRST VIEWPORT: The approved follow-up reference uses a full-width two-row header while preserving the project's mint/emerald palette. The 72px white main row carries the approved logo, navigation search, organization selection/creation, an explicitly unavailable notification bell, language and account dropdown. The 52px pale mint row starts with the navigation toggle replacing the home icon, followed by parent/current breadcrumbs and help. The compact 224–248px light sidebar starts below the desktop header and retains expanded task navigation; profile and sign-out live in the header account dropdown. The category title and form retain their existing presentation. Mobile keeps the accessible drawer and rearranges controls without clipping.

NAVIGATION CONTROL: The compact menu button is available in the header at every viewport. On desktop it collapses the fixed rail and lets the content/ribbon use the full width; activating it again restores the rail. On mobile it opens the existing drawer, backdrop and focus trap, with the same accessible expanded state.

INTERACTION FLOW: The user lands on the current route with its parent group open and the active task highlighted. On desktop, the header menu toggles the rail without changing the route or submenu state. On mobile, the menu opens the drawer, the user selects a task, and the drawer closes after navigation; Escape or the backdrop closes it without changing the route. Direct links and browser Back restore the matching parent group and active task.

HEADER FLOW: Ctrl/Cmd+K focuses the existing menu/task search and can reopen dismissed results while search remains focused; it leaves other editable fields and the open drawer alone. Selecting a result uses the existing guarded navigation. Breadcrumbs link parent workspaces through existing routes; the header logo links to the dashboard. Organization creation remains available through the plus control, with its existing form and API behavior. Help opens usage instructions and closes on outside click, blur or Escape, restoring focus for Escape. The bell states that notifications are not available yet; no notification service or unread count is simulated.

FORM: User-selected screenshot; no direction tournament. Implement the existing React surfaces directly; no generated comp or shipping raster is needed. Signature: the folded brand ribbon continues as a subtle mint workspace backdrop. Verify the result through local browser captures and explicit geometry checks.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Acceptance

- Match the approved header structure across the full viewport, with organization on the main row and linked breadcrumbs/help below; retain the light sidebar, white panels, mint ribbon background, emerald actions and compact navigation sizing.
- Preserve organization creation/selection, breadcrumbs, EN/TH, sign-out, drawer focus/keyboard behavior and task routes.
- Verify 1672/1440/1024/768/390/320px with local presentation fixtures; document real-device and authentication limits.

## Verification

Current full-width reference header:

- Menu-state follow-up: retained the hamburger icon for both states per user request, with a soft `0 3px 8px` shadow only while navigation is expanded. Closed navigation has no shadow; localized titles and `aria-expanded` remain. Regression verified failing first, shell/submenu 54/54 passed; browser 12 EN/TH viewport combinations passed with explicit open/closed computed-shadow assertions on desktop. Lint and build passed (existing bundle warning); full unit suite was not rerun for this scoped change. Fixture limits unchanged. Evidence: `.local/verify/reference-header/menu-shadow-red.log`, `menu-shadow-build.log`, `verification.json`.

- Sidebar rhythm refinement: removed flex growth from the navigation grid and aligned rows at the top, eliminating distribution of unused sidebar height. Main rows are 40px desktop, nested links 36px; both use 4px gaps, with 4px/8px nested-list outer spacing. Mobile main/nested controls remain 44px. All 12 EN/TH browser combinations passed explicit computed row-height/gap assertions plus drawer keyboard/focus, navigation and overflow checks. Desktop and mobile drawer screenshots inspected. Build passed with the existing bundle warning; layout detector returned `[]`. CSS-only refinement: unit tests/lint not rerun, identity/API/logout remain intercepted fixtures. Evidence: `.local/verify/reference-header/verification.json`, `sidebar-spacing-build.log`, `1672-TH.png`, `390-sidebar-TH.png`.

- Header spacing refinement: capped desktop search at 440px and organization/creation at 300px, increased main group gaps to 24px (16px at 961–1180px) and notification/language gap to 16px. Flexible unused width now separates search and workspace utilities; mobile search remains full width with existing touch targets. Inspected desktop/mobile screenshots; all 12 EN/TH browser combinations passed, including long organization names, containment, controls, dropdowns and drawer focus behavior. `npm run build` passed with the existing >500kB warning; `impeccable detect --json --scope layout apps/web/src/shell-theme.css` returned `[]` before and after. This CSS-only refinement did not rerun unit tests/lint; browser responses remain presentation fixtures. Evidence: `.local/verify/reference-header/verification.json`, `spacing-build.log`, `1672-TH.png`, `390-TH.png`.

- Navigation feedback: the toggle now shows X with a mint background while open and a menu icon while closed, localized action titles and pressed feedback. Removed account/access and sign-out from the sidebar; the existing profile route and logout mutation remain available through the account dropdown. Shell/submenu 54/54, full web 1,325/1,325, lint/typecheck/build passed (existing bundle warning). All 12 EN/TH browser combinations passed, including collapse/restore icon states, absence of duplicate sidebar actions and mobile Tab wrap to the last remaining navigation link. An initial browser run hit a lazy-heading timing race; it now waits for the category heading by name. Evidence: `.local/verify/reference-header/toggle-red.log`, `toggle-tests.log`, `toggle-build.log`, `verification.json`. Browser identity/API/logout remain intercepted fixtures.

- Account follow-up: swapped TH/EN before account and added Profile (/settings, read-only) and Sign out using the existing logout mutation. Four tests failed before implementation, then shell 18/18 and full web 1,323/1,323 passed. Lint, typecheck and build passed (existing >500kB warning). The browser harness passed 12 EN/TH viewport combinations with dropdown containment, Tab/Escape/focus, outside dismissal, profile navigation and intercepted failed/retried successful logout; desktop/mobile dropdown screenshots were inspected. The 320px check caught tooltip overflow, then pointer interception after repositioning; both were fixed before the passing run. Real Cognito logout was not exercised. Evidence: `.local/verify/reference-header/account-red.log`, `account-tests.log`, `account-build.log`, `verification.json`, `1672-account-TH.png`, `320-account-TH.png`.

- Follow-up placement: moved the existing navigation button from the main row to the breadcrumb row and removed the home icon/link. Updated responsive grid tracks to reclaim its old column. The browser placement check failed first (button y=14 before breadcrumb y=72), then all 12 viewport/language combinations passed, including desktop collapse and mobile focus/Tab/Escape behavior. Focused shell/submenu 48/48, full web 1,319/1,319, lint, typecheck and build passed. The browser harness now waits for the lazy page heading before measuring scroll clearance. The existing bundle warning remains.

- `npm test`: 1,319 tests passed in 76 files. New behavior was verified failing first for shortcuts, breadcrumb navigation and help; a further regression covers reopening search while its input is focused.
- `npm run lint`, `npm run typecheck`, `npm run build`: passed. Build retains the existing >500kB chunk warning. An initial combined command timed out; the separate checks completed successfully.
- `node --test scripts/test_web_bundle.mjs`: 3 passed. `git diff --check`: passed.
- `node .local/verify/reference-header/verify.cjs`: 12 EN/TH combinations passed at 1672/1440/1024/768/390/320px, including full-width geometry, rail alignment/collapse, brand/search containment with long organization names, no overflow, organization selection/creation, account navigation, linked breadcrumbs, search shortcut/navigation, help and notification tooltip containment. Drawer tests cover initial focus, inert header, shortcut isolation, Tab wrap, Escape and return focus. A scroll test verifies the desktop header does not obscure route headings. Desktop and mobile screenshots were inspected.
- Browser checks caught and resolved intrinsic grid sizing that squeezed tablet search/branding and caused narrow English overflow; the notification tooltip is now bounded and wraps. Screenshots reset scroll before capture to avoid Chromium full-page rendering of the offscreen fixed skip link.
- `impeccable.cmd detect --json` on the changed UI sources exited 2 with the retained Inter warning and 52 palette/type/radius advisories. The user's palette and typeface are preserved; this is not a clean design-detector claim. Raw output: `.local/verify/reference-header/design-scan.json`.
- Evidence: `.local/verify/reference-header/verification.json`, `unit-tests.log`, `1672-TH.png`, `390-TH.png`, `320-TH.png`. Presentation uses local Chromium touch emulation with intercepted identity/API fixtures and blocked remote font requests. Real authentication, operational mutations, physical devices and Safari were not tested by this header task.

Earlier compact refinement (superseded header placement/home-link requirements):

- Removed the dashboard home anchor and home icon from `RouteContext`; the breadcrumb now starts at the current area and keeps only the task separator when a task is present.
- Reduced desktop nested navigation rows to 36px, header controls to 36–40px, and the header to a compact 52px minimum. The 960px-and-below layout restores 44px controls and nested links for touch use.
- Restyled the active nested task as a compact mint theme box with emerald text and a short, rounded primary left marker, preserving the current StockSense palette while matching the requested selected-submenu shape.
- Tightened the vertical rhythm between submenu detail rows to 32px with no extra gap on desktop; mobile keeps 44px rows.
- Added the header menu toggle at desktop and mobile: desktop collapse moves the rail off-canvas, clears the content offset and starts the ribbon at the viewport edge; the second activation restores the rail. Mobile keeps 44px targets, drawer backdrop, focus trap, Escape handling and return focus.
- `node .local/verify/header-density/verify.cjs`: 12 EN/TH checks passed at 1672/1440/1024/768/390/320px, covering flush header edges, removed dashboard anchor, 14px menus, compact desktop controls, desktop collapse/restore geometry, 44px mobile controls, desktop rail at most 248px, no horizontal overflow, drawer focus/Escape/restoration, organization form and account navigation. Screenshots reviewed for desktop and mobile.
- `npm test --workspace @stocksense/web -- src/shell.test.tsx src/submenu.test.tsx`: 40 passed. `npm run lint` and `npm run build` passed, including TypeScript compilation, with the existing >500kB bundle warning. `git diff --check` passed.
- Mechanical design scan retained the existing Inter warning and palette/radius advisories; intentional compact typography and dimensions are documented in `DESIGN.md` and its sidecar. No palette change was made.

Original theme verification:

- `npm test --workspace @stocksense/web -- src/shell.test.tsx src/submenu.test.tsx src/routes.test.tsx src/features/auth/login.test.tsx src/features/products/product-metadata.test.tsx`: 85 tests passed.
- `node .local/verify/workspace-theme/submenus.cjs submenu-navigation.spec.ts`: 4 browser tests passed, including all 30 child routes at 1440/390/320px and unsaved-draft/browser-Back behavior.
- `node .local/verify/workspace-theme/verify.cjs`: 12 EN/TH viewport checks passed at the acceptance widths, with no horizontal overflow, inspected controls at least 44px high, drawer focus/Escape/return focus, organization form and account link checks. Invalid captures during transitions were recaptured after animation completion.
- `node .local/verify/login-mobile/verify.cjs`: existing login presentation checks passed; the workspace styles remain scoped outside login.
- `npm run lint`, `npm run typecheck`, `npm run build`: passed. Vite retains the existing warning for chunks larger than 500kB. `node --test scripts/test_web_bundle.mjs`: 3 passed. Initial combined shell commands hit their runtime limits; the affected browser and bundle commands passed when rerun separately with sufficient time.
- Theme foreground/background pairs were checked at 4.54:1 or higher for enabled normal text; local font files match the production copies. Thai font sources: Google Fonts Noto Sans Thai v29, with the SIL OFL included in `apps/web/public/fonts/OFL-NotoSansThai.txt`.
- Independent visual/implementation review: ship, no material findings; directional fidelity, without a pixel-exact matching claim. The task used the available UX review and documentation specialists in place of plugin-specific agent types.
- `DESIGN.md` and `.impeccable/design.json` document actual scoped values; final diff review passed.

Limits: browser checks use Chromium with intercepted identity/API fixtures. Real devices, Safari, assistive-technology sessions and real authentication/business acceptance were not run. This task does not establish WCAG conformance or deployment acceptance.
