---
name: StockSense
description: Pale mint and emerald interface for the signed-in inventory workspace.
colors:
  canvas: "#f0fbf8"
  surface: "#ffffff"
  ink: "#102c38"
  muted: "#526b7b"
  line: "#d5e3e6"
  primary: "#008367"
  primary-deep: "#006550"
  accent: "#007b62"
  danger: "#b42318"
  sidebar-start: "#fcfefd"
  sidebar-end: "#f2fcf9"
  selection: "#e2f5ee"
typography:
  body:
    fontFamily: 'Inter, "StockSense Thai", "Leelawadee UI", Tahoma, sans-serif'
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.6
  headline:
    fontFamily: 'Inter, "StockSense Thai", "Leelawadee UI", Tahoma, sans-serif'
    fontSize: "clamp(24px, 2vw, 32px)"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.035em"
  title:
    fontFamily: 'Inter, "StockSense Thai", "Leelawadee UI", Tahoma, sans-serif'
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.4
  field-label:
    fontFamily: 'Inter, "StockSense Thai", "Leelawadee UI", Tahoma, sans-serif'
    fontSize: "14px"
    fontWeight: 700
    lineHeight: 1.6
  organization-label:
    fontFamily: 'Inter, "StockSense Thai", "Leelawadee UI", Tahoma, sans-serif'
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  sm: "8px"
  md: "10px"
  lg: "14px"
  panel: "20px"
  header: "0px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  page: "clamp(20px, 2.4vw, 36px)"
components:
  button-primary:
    backgroundColor: "#00866b"
    textColor: "#ffffff"
    rounded: "10px"
    padding: "10px 16px"
    height: "44px"
  button-secondary:
    backgroundColor: "#ffffff"
    textColor: "#00735b"
    rounded: "9px"
    padding: "8.8px 14.4px"
    height: "44px"
  input:
    backgroundColor: "#ffffff"
    textColor: "{colors.ink}"
    rounded: "10px"
    padding: "10px 12px"
    height: "44px"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "clamp(20px, 2vw, 28px)"
  nav-active:
    backgroundColor: "{colors.selection}"
    textColor: "#123b37"
    rounded: "8px"
    padding: "8px 12px"
    height: "44px"
---

# Design System: StockSense

## Overview

**Creative North Star: “The Mint Operations Workspace”**

The signed-in workspace uses a bright mint canvas, a pale navigation rail, deep blue-black text, and emerald actions. White rounded work surfaces and a low-contrast folded ribbon backdrop give operational pages room to breathe while keeping the current organization and task easy to identify.

The workspace scope is the signed-in `.app-shell`. Login uses its own root palette and styles: the sign-in action area has a 26px heading (22px on mobile), a pale mint identity guidance notice with a shield icon, a 56px emerald primary action (52px on mobile), a compact divider and a 52px outlined administrator action (48px on mobile). Content is capped at 400px, with 12–24px spacing. The BFF sign-in and administrator mail links retain their existing destinations. These styles describe presentation; business rules, data, permissions, routes, and operational states remain defined by the application.

**Key Characteristics:**
- Pale mint surfaces with emerald emphasis.
- Compact white operational panels and a light task rail.
- Inter paired with locally supplied Noto Sans Thai for Thai glyphs.

## Colors

The workspace pairs a quiet mint and blue-gray base with emerald actions; the amber root accent remains part of the unchanged base palette and is not the workspace action color.

### Primary
- **Workspace Emerald** (`{colors.primary}`): interactive emphasis, current breadcrumbs, and input focus within the signed-in workspace.
- **Deep Emerald** (`{colors.primary-deep}`): hover and stronger control emphasis.

### Neutral
- **Mint Canvas** (`{colors.canvas}`): signed-in workspace background.
- **White Surface** (`{colors.surface}`): header, panels, inputs, and other work surfaces.
- **Blue-Black Ink** (`{colors.ink}`): primary workspace text.
- **Blue-Gray Muted** (`{colors.muted}`): supporting text and breadcrumb context.
- **Pale Blue Line** (`{colors.line}`): form outlines and separators.
- **Pale Rail** (`{colors.sidebar-start}`, `{colors.sidebar-end}`): navigation rail gradient endpoints.
- **Mint Selection** (`{colors.selection}`): active navigation fill.

### Named Rules
**The Shell Scope Rule.** Apply this mint palette to the signed-in `.app-shell`; do not propagate it to the login surface, whose palette is defined by the root tokens and `styles.css`.

## Typography

**Display Font:** Inter (remote upstream stylesheet), with local `StockSense Thai`, `Leelawadee UI`, Tahoma, sans-serif fallbacks.
**Body Font:** Inter with the same Thai-capable fallback stack.
**Label/Mono Font:** No separate mono face is defined.

`StockSense Thai` maps local Noto Sans Thai TTF files at weights 400, 500, 600, and 700; the font assets include an OFL license. Inter remains referenced by the existing remote stylesheet.

### Hierarchy
- **Headline** (700, responsive 24–32px, 1.3): page heading.
- **Title** (700, 20px, 1.4): workspace panel heading; it reduces to 18px on narrow screens.
- **Body** (400, 15px, 1.6): default signed-in workspace text.
- **Field label** (700, 14px, 1.6): operational form labels.
- **Navigation** (500, 14px, 1.5): top-level menus; nested tasks use 13px in compact rows.
- **Input** (400, 15px): operational fields; 16px on narrow screens to preserve comfortable mobile entry.
- **Organization label:** visually hidden accessible label; the selected organization occupies one line beside its building icon.

## Layout

The full-width header sits above both the navigation rail and the content. Above 960px it is sticky at top 0, with a 72px main row and 52px breadcrumb row. Desktop header groups use 24px gaps (16px at 961–1180px), with navigation search capped at 440px and organization/creation capped at 300px so unused space separates search from organization/account utilities. Notification/language controls use a 16px gap; small-screen search remains full width. The white main row contains the approved logo, navigation search, organization selector/creation, stock notification bell, TH/EN controls and account dropdown. The pale mint second row starts with the navigation toggle in place of the home icon, followed by parent/current breadcrumbs and help. It has no outer margin or corner radius. The sidebar starts below the 124px header, uses a width clamped from 224px to 248px (16vw preferred), and scrolls within the remaining viewport height. The navigation toggle keeps the menu icon in both states, with a mint background and soft offset shadow while open, no shadow while closed, localized action titles and pressed feedback. Account/access and sign-out are available in the header account dropdown only. Desktop collapse changes only the rail and content offset; the header stays full width. The page remains capped at 1440px with 28px vertical padding and responsive horizontal padding (`clamp(20px, 2.4vw, 36px)`).

At 960px and below, the header scrolls with the page, the rail becomes a full-height drawer up to `min(264px, 88vw)`, and the header/content become inert while it is open. Search and organization controls share a second main row on tablets; explicit utility columns prevent long organization names from squeezing the brand or search. At 560px and below, search spans its own row, organization/creation share a row with account, breadcrumbs remain available, and page padding becomes 20px by 16px. Utility and language controls have 44px mobile targets. The search shortcut respects other editing fields and the drawer focus trap. Organization creation opens below its selector without changing the desktop header height.

The CSS is imported after `styles.css`, so `shell-theme.css` overrides shared presentation under `.app-shell`. Keep `packages/design-tokens/tokens.css` as the base token source and preserve its root values for surfaces outside this scope.

## Dashboard reference composition

The `/dashboard` surface follows the supplied reference within the existing mint workspace: five white summary cards, a wider sales-trend panel beside category sales, then product rankings, branch sales and inventory status. It uses the available content width, 12–14px panel gaps, 17–18px card/panel radii, compact 11–14px supporting text and a 26–34px responsive page title. Dashboard metrics use 25px numerals; chart observations use 27px numerals. The layout reduces to three/two metric columns and then a single column of panels on narrower screens.

Dashboard-specific tones extend the workspace palette: `#415d70` labels, `#607887` supporting text, `#365b50` empty-state emphasis, `#edf4f1` empty rings, `#269d7e` quantity chart lines and `#24816a` active chart intervals. White text on the active interval has a calculated 4.75:1 contrast ratio. These are local presentation choices for the supplied reference.

Only server-provided counts populate summary values. Sales money, profit, rankings and category shares remain explicitly unavailable until corresponding data exists; empty rings are neutral and never imply a distribution. Stock-health segments and low-stock totals use server-owned product/branch assessments, including a neutral unassessed segment. Red severity rails identify critical risk, amber warning and green healthy; each includes a textual status and icon. Date/branch scope is informational, with no unconnected dropdown affordance. CSV export contains the received supported metrics in their original integer units. The optional sales chart remains lazy-loaded, displays quantity thousandths, supports daily/weekly/monthly presentation and retains the original accessible observations table.

## Elevation & Depth

Depth is mostly tonal: white panels sit against mint, the rail uses a subtle gradient, and the ribbon backdrop stays low contrast. Shadows are restrained and primarily distinguish the header, the open organization form, and the mobile drawer. The panel's `box-shadow` uses `--ss-shadow`, which resolves to the softer value set on `.app-shell`.

### Shadow Vocabulary
- **Workspace header** (`0 8px 28px rgb(33 114 91 / .05)`): slight separation from the mint canvas.
- **Open organization form** (`0 12px 36px rgb(35 90 75 / .16)`): distinguishes the expanded creation form.
- **Workspace shell token** (`0 12px 36px rgb(35 139 110 / .06)`): soft shadow value declared by the shell.

## Shapes

Use gently rounded controls (8–10px), nested navigation rows (36px desktop, 44px on narrow screens), active navigation (8px), and larger panels (20px desktop, 16px on narrow screens). The header has square corners at every viewport so it meets the surrounding edges. Borders are light and reserved for controls, separators, and the rail edge; the workspace panels themselves have no border.

## Components

### Buttons
- **Primary:** emerald gradient from `#00866b` to `#00785e`, white text, 10px radius, 44px minimum height, 10px by 16px padding, and inherited bold weight; hover becomes a solid deeper emerald.
- **Secondary:** white surface, pale mint border, emerald text, 9px radius, 8.8px by 14.4px padding, at least 44px height, and inherited bold weight.
- **Focus:** workspace focus-visible outlines use deep emerald.

### Cards / Containers
- **Panels:** white, 20px radius, no border, and responsive 20–28px padding. Their base panel shadow resolves through the workspace shell's `--ss-shadow` override.
- **Metrics:** white, 16px radius, 20px padding.

### Inputs / Fields
- **Style:** white fill, pale blue-gray stroke, 10px radius, 10px by 12px padding and 40px desktop minimum height; mobile restores 44px for comfortable touch entry.
- **Focus:** border shifts to workspace emerald; caret uses workspace emerald.

### Navigation
The pale rail carries dark blue-gray labels and line icons. Current top-level items and the active nested task use the pale mint selection fill with emerald emphasis; the nested task keeps a compact box and a short, rounded primary rail marker. Navigation is aligned to the top without flex growth, so unused rail height does not stretch the gaps between groups. Desktop main rows are 40px and nested links 36px, with 4px gaps between rows; nested lists have 4px above and 8px below to separate groups. Narrow screens restore 44px main/nested controls and the application's drawer behavior. The header menu button exposes the same navigation state through `aria-expanded`; desktop collapse applies `inert` to the off-canvas rail while mobile uses the existing drawer focus management.

Breadcrumb parent links use existing routes and retain unsaved-change navigation protection; the header logo remains the dashboard link. Ctrl/Cmd+K focuses navigation/task search, and Escape dismisses its results. Help is a small EN/TH disclosure with outside-click, blur and Escape dismissal. The bell displays the server-provided unread stock-alert count and opens an in-app disclosure. Opening explicitly re-evaluates authorized stock; background reads never trigger mutations. Active alerts appear as text-only message boxes and link to the exact branch and product. Critical messages use the existing danger ink/background tokens and warnings use the warning ink/background tokens, with explicit severity text. The compact panel omits its toolbar, history toggle and acknowledgment actions; paging appears only when needed. Cards use 12px corners inside the 16px disclosure, with 14px product names, 13px reasons, 12px context/levels and 11px saved assessment times. Neutral empty states do not imply healthy stock. Retry controls remain available on errors, including retained uncertain evaluations. Escape restores bell focus. Loading, access errors and missing forecasts never imply healthy stock. The account uses the existing generic user icon rather than an inferred name or initial. Its disclosure follows the language controls and contains Profile (the existing read-only /settings route) and Sign out (the shared logout mutation). Tab follows native link/button order; outside pointer, blur and Escape dismiss it, with Escape restoring trigger focus. Pending sign-out disables the action; failure preserves the session and tenant data and shows a retryable error.

## Do's and Don'ts

### Do:
- **Do** keep the pale mint canvas, white work surfaces, and emerald interactive states within `.app-shell`.
- **Do** retain at least 44px targets for navigation and workspace utility controls where the shell defines them.
- **Do** preserve the existing Inter and local Thai-capable font fallback stack.

### Don't:
- **Don't** treat the workspace palette as the login palette; root values remain in effect outside the shell.
- **Don't** use this visual guide to redefine business behavior, authorization, or data states.
- **Don't** claim exact screenshot matching or WCAG conformance from these CSS values alone.
