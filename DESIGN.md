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
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.6
  headline:
    fontFamily: 'Inter, "StockSense Thai", "Leelawadee UI", Tahoma, sans-serif'
    fontSize: "clamp(30px, 3vw, 48px)"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.035em"
  title:
    fontFamily: 'Inter, "StockSense Thai", "Leelawadee UI", Tahoma, sans-serif'
    fontSize: "28px"
    fontWeight: 700
    lineHeight: 1.4
  field-label:
    fontFamily: 'Inter, "StockSense Thai", "Leelawadee UI", Tahoma, sans-serif'
    fontSize: "18px"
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
  header: "18px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  page: "clamp(24px, 3.3vw, 58px)"
components:
  button-primary:
    backgroundColor: "#00866b"
    textColor: "#ffffff"
    rounded: "10px"
    padding: "12px 18px"
    height: "56px"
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
    padding: "13px 16px"
    height: "56px"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "clamp(24px, 2.4vw, 40px)"
  nav-active:
    backgroundColor: "{colors.selection}"
    textColor: "#123b37"
    rounded: "12px"
    padding: "12px 16px"
    height: "50px"
---

# Design System: StockSense

## Overview

**Creative North Star: “The Mint Operations Workspace”**

The signed-in workspace uses a bright mint canvas, a pale navigation rail, deep blue-black text, and emerald actions. White rounded work surfaces and a low-contrast folded ribbon backdrop give operational pages room to breathe while keeping the current organization and task easy to identify.

The scope is the signed-in `.app-shell` only. The login experience retains the existing root palette and styles. These styles describe presentation; business rules, data, permissions, routes, and operational states remain defined by the application.

**Key Characteristics:**
- Pale mint surfaces with emerald emphasis.
- Spacious white operational panels and a light task rail.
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
- **Headline** (700, responsive 30–48px, 1.3): page heading.
- **Title** (700, 28px, 1.4): workspace panel heading; it reduces to 21px on narrow screens.
- **Body** (400, 17px, 1.6): default signed-in workspace text.
- **Field label** (700, 18px, 1.5): operational form labels; it reduces to 16px on narrow screens.
- **Organization label** (400, 11px, 1.5): compact label inside the organization selector.

## Layout

At widths above 960px, the fixed navigation rail uses a width clamped from 260px to 324px (19.4vw preferred); the content area offsets by that width. The page is capped at 1440px and uses responsive horizontal padding (`clamp(24px, 3.3vw, 58px)`). The header is a rounded white card near the top of the content. At 960px and below, the existing rail becomes a drawer up to `min(304px, 88vw)`, and content fills the viewport. At 560px and below, breadcrumbs hide, header utilities wrap, and page padding becomes 16px horizontally.

The CSS is imported after `styles.css`, so `shell-theme.css` overrides shared presentation under `.app-shell`. Keep `packages/design-tokens/tokens.css` as the base token source and preserve its root values for surfaces outside this scope.

## Elevation & Depth

Depth is mostly tonal: white panels sit against mint, the rail uses a subtle gradient, and the ribbon backdrop stays low contrast. Shadows are restrained and primarily distinguish the header, the open organization form, and the mobile drawer. The panel's `box-shadow` uses `--ss-shadow`, which resolves to the softer value set on `.app-shell`.

### Shadow Vocabulary
- **Workspace header** (`0 8px 28px rgb(33 114 91 / .05)`): slight separation from the mint canvas.
- **Open organization form** (`0 12px 36px rgb(35 90 75 / .16)`): distinguishes the expanded creation form.
- **Workspace shell token** (`0 12px 36px rgb(35 139 110 / .06)`): soft shadow value declared by the shell.

## Shapes

Use gently rounded controls (8–10px), active navigation (12px), and larger panels (20px desktop, 16px on narrow screens). The desktop header uses an 18px radius and reduces to 14px on tablet/mobile. Borders are light and reserved for controls, separators, and the rail edge; the workspace panels themselves have no border.

## Components

### Buttons
- **Primary:** emerald gradient from `#00866b` to `#00785e`, white text, 10px radius, 56px minimum height, 12px by 18px padding, and inherited bold weight; hover becomes a solid deeper emerald.
- **Secondary:** white surface, pale mint border, emerald text, 9px radius, 8.8px by 14.4px padding, at least 44px height, and inherited bold weight.
- **Focus:** workspace focus-visible outlines use deep emerald.

### Cards / Containers
- **Panels:** white, 20px radius, no border, and responsive 24–40px padding. Their base panel shadow resolves through the workspace shell's `--ss-shadow` override.
- **Metrics:** white, 16px radius, 24px padding.

### Inputs / Fields
- **Style:** white fill, pale blue-gray stroke, 10px radius, and 56px minimum height.
- **Focus:** border shifts to workspace emerald; caret uses workspace emerald.

### Navigation
The pale rail carries dark blue-gray labels and line icons. Current top-level items use a pale mint fill and bold dark text; nested active tasks use a mint fill, emerald text, and a short emerald rail marker. Interactive controls and nested links have at least 44px height. On narrow screens the rail uses the application's drawer behavior.

## Do's and Don'ts

### Do:
- **Do** keep the pale mint canvas, white work surfaces, and emerald interactive states within `.app-shell`.
- **Do** retain at least 44px targets for navigation and workspace utility controls where the shell defines them.
- **Do** preserve the existing Inter and local Thai-capable font fallback stack.

### Don't:
- **Don't** treat the workspace palette as the login palette; root values remain in effect outside the shell.
- **Don't** use this visual guide to redefine business behavior, authorization, or data states.
- **Don't** claim exact screenshot matching or WCAG conformance from these CSS values alone.
