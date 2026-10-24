# StockSense workspace theme

Scope: signed-in application shell and shared operational surfaces. Mode: Operate. The user's supplied category-screen reference is the visual authority. Preserve existing routes, server permissions, data states, forms and the approved logo/mobile login.

## Direction contract

THESIS: A bright mint workspace makes the current task and organization easy to identify, with a pale navigation rail and spacious white work surfaces.

OWN-WORLD: Deep emerald actions, blue-black text, mint selection fills, a near-white green canvas, rounded white panels, line icons, and low-contrast folded ribbon geometry behind the workspace. Reuse the existing Inter/Noto Sans Thai UI faces.

STORY: Users choose their organization, recognize the current navigation group and task, then read or edit the operational record. All empty, permission, error and recovery states retain their real meaning.

FIRST VIEWPORT: At desktop width, a compact 224–248px light sidebar carries the logo, expanded task navigation and sign-out. The white header meets the top and sidebar with no outer gap or rounded corners; it contains the current area/task breadcrumb without a dashboard home icon, organization selection/creation, language and an account link. The category title sits above a compact white category form. On mobile the rail becomes the existing accessible drawer and header controls wrap without clipping.

NAVIGATION CONTROL: The compact menu button is available in the header at every viewport. On desktop it collapses the fixed rail and lets the content/ribbon use the full width; activating it again restores the rail. On mobile it opens the existing drawer, backdrop and focus trap, with the same accessible expanded state.

INTERACTION FLOW: The user lands on the current route with its parent group open and the active task highlighted. On desktop, the header menu toggles the rail without changing the route or submenu state. On mobile, the menu opens the drawer, the user selects a task, and the drawer closes after navigation; Escape or the backdrop closes it without changing the route. Direct links and browser Back restore the matching parent group and active task.

FORM: User-selected screenshot; no direction tournament. Implement the existing React surfaces directly; no generated comp or shipping raster is needed. Signature: the folded brand ribbon continues as a subtle mint workspace backdrop. Verify the result through local browser captures and explicit geometry checks.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Acceptance

- Match the reference's light sidebar, white header/panels, mint ribbon background and emerald actions; apply the user's subsequent compact sizing and flush header refinement.
- Preserve organization creation/selection, breadcrumbs, EN/TH, sign-out, drawer focus/keyboard behavior and task routes.
- Verify 1672/1440/1024/768/390/320px with local presentation fixtures; document real-device and authentication limits.

## Verification

Current compact refinement:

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
