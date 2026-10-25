# Readable operational tables

Operational tables use a shared reading pattern. The row shows the fields needed for the immediate decision; long identifiers, provenance and nested values are available from **View details** without leaving the current page.

- Dates use a compact date line and a secondary server time line. The original ISO value remains in the semantic `datetime` attribute.
- Product, location and source cells use a primary label with a short secondary reference. UUIDs and request paths are not allowed to force narrow columns to wrap every character.
- Headers and cells from the second column onward are centered across all pages; the first column retains its existing alignment. Quantities and money remain tabular and retain their exact integer-unit semantics. Signed movements show `+` or `−` and use text plus color for state.
- Status and severity retain their semantic badges. Color does not carry the meaning alone.
- Full IDs, actors, references, timestamps and nested metrics open in a read-only centered detail dialog. Copy actions use the clipboard when permitted and leave the full selectable value visible.
- Search, filters, pagination, tenant checks and server ordering remain unchanged. Opening details performs no network request or mutation.
- On small screens, tables scroll inside their own region. Detail dialogs reflow to one column and keep 44px controls.

The shared pieces are `ui/record-table.tsx`, `ui/table-content.tsx` and `ui/data-tables.css`. Feature-owned tables use the same primitives when their domain-specific columns need explicit formatting. The pattern currently covers inventory movements and balances, audit events, import history, receipt and count lines, receiving quantities, location directories, catalog references and forecast/risk/recommendation tables.

Column alignment is shared in `operational-ux.css`; centered block content uses automatic inline margins, and action dialogs reset text alignment so their contents retain the normal reading direction. Local Chromium checks cover all 32 navigation routes in EN/TH at 1440px and 390px: 128 route checks, 60 rendered tables and 552 cells after the first column pass. First-column alignment matches the original CSS in the same rendered document. Evidence: `.local/verify/table-alignment/after.json`; command: `node .local/verify/table-alignment/check.mjs after`. `npm run build` passes with the existing large-chunk warning. These checks intercept APIs; the full unit suite and live integrations were not run for this CSS change.

Verification: the web suite passes 1,369/1,369 tests across 85 files; lint, typecheck and build pass. Focused table/history coverage passes 83 tests. Browser action-dialog verification remains 80/80. The existing operational UX browser matrix is 9/10 because one older test attempts to click the shell account menu while a native action dialog is open; native modality correctly blocks that pointer interaction. This is a test expectation mismatch, not a table rendering failure. No API, schema, permission, database or deployment change was made.
