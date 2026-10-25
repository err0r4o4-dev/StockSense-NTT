# StockSense dropdowns

All 22 production select sites use `apps/web/src/ui/select.tsx`. It enhances a real single-value `<select>` with a StockSense popup, without adding dependencies or changing feature-owned query, authorization or mutation handlers.

## Reuse

Import `Select` from `ui/select` and pass the same select props, native option children and `HTMLSelectElement` ref. `Field` continues to supply the control ID, error relationship and invalid state. Keep registration and feature validation on `onChange`. RHF reset, native `FormData`, selected options and unsaved-draft detection continue to use the native element.

`searchable` overrides automatic search for lists with more than eight options. Search filters only loaded options; existing server search inputs, paging and load-more buttons keep their own scope. An option's `data-description` supplies a separate secondary line. `optionIcon` accepts a Lucide component; organization choices use `Building2` and localized role descriptions. Full organization names, including embedded IDs, remain intact.

## Interaction

- Click, tap, Enter or an arrow key opens the list. Arrows highlight enabled options; Enter or clicking an option commits through the real select's change event. Typing highlights short-list matches or starts searching a long list.
- Escape and outside interaction close without changing the value. Selection/Escape return focus to the control. Tab and Shift+Tab continue from the original field's position in the form.
- The popup is portalled to `document.body`, placed against the field, constrained to the visual viewport and repositioned on resize/scroll. Long text wraps in options and truncates in the closed field.
- Native options are hidden from accessibility APIs only while the popup exposes its own listbox/options. Labels, descriptions, active choices, selected state and disabled state remain explicit. Disabled/permission changes close the popup. The control remains the source of form validity and values.
- Opening takes 170ms; reduced-motion preferences remove the popup/chevron animation. Controls and rows have a minimum 44px height. Local Thai fonts match the workspace. Mobile organization selection uses available space beside the account control.

## Verification (2026-10-25)

The original organization-popup test failed because no listbox existed before implementation. Focused regressions cover commit/cancel, controlled rejection, keyboard typeahead, refs, RHF reset, native events, loaded-choice search, Tab order, disabled/re-enabled transitions, localization, multiple dropdowns and assistive click activation. A navigation regression verifies that cancelled previews permit leaving while committed changes trigger the existing unsaved-changes guard.

Final web checks from `apps/web`: `npm test` passes 1,372/1,372 tests across 82 files; `npm run typecheck`, `npm run lint` and `npm run build` exit 0. `git diff --check` passes. The initial full-suite invocation hit a 20-second command timeout; the final 180-second allowance completed in 43.8 seconds. An initial build caught an unsupported Testing Library `exact` option in a new test; the corrected assertion is included in the passing checks.

Chromium presentation checks: `node .local/verify/dropdowns/run.cjs e2e/workspace-search.spec.ts` passes 12 tests. The five dropdown checks cover EN/TH at 1440/768/390/320px, long names, keyboard, synthesized touch opening/selection, popup pointer coverage, overflow containment, reference paging, RHF reset and reduced motion. Seven existing workspace-search checks remain green at 320–1920px. Screenshots are under `.local/verify/dropdowns/results/`.

Browser checks intercept identity/API responses; they do not establish real Cognito/PostgreSQL acceptance or physical mobile/screen-reader acceptance. No backend, stock calculation or permission policy changed.

The design detector ran once on the new component/CSS. It flagged Inter (the existing, intentionally retained workspace face), plus palette/radius/type advisories. The implementation was aligned with documented line/danger colors, local Thai fonts and radius steps; 12px supporting text and 16px mobile input text follow existing workspace conventions. This was a source scan, not a complete accessibility audit. The existing Vite warning for a main chunk above 500kB remains.
