# System action dialogs

Operational forms open in centered native dialogs. Lists, results, search and filters remain on their pages. The existing mint/emerald theme is retained; destructive confirmation buttons use the danger color.

## Flow and coverage

Open an action → load permitted references → enter or review values → validate → confirm once → wait for the server → close and refresh saved data. Opening a dialog does not submit a business mutation.

| Area | Dialog actions |
| --- | --- |
| Organization and locations | Create organization, branch and storage location |
| Catalog | Create/edit products and suppliers; archive/restore; create/rename/assign categories; create barcode and descriptive-unit metadata; create/edit supplier terms |
| Inventory | Adjust stock; create count drafts; confirm count application/cancellation |
| Purchasing and transfers | Create documents; submit/cancel; release approved orders; dispatch transfers; record receipts; revise/recall purchase drafts |
| Approvals | Review purchase/transfer requests and record decisions; create/edit/deactivate/reactivate policies |
| Sales and intelligence | Review/import sales files; request forecasts; confirm forecast explanations; apply replenishment actions |

Direct `/sales/new`, `/purchase-orders/new`, `/transfers/new` and `/replenishments/new` URLs open above their list page. Closing returns to the corresponding list. Row-add/remove controls remain inside the active document or policy form.

## Interaction and recovery

- Native modality prevents interaction with background controls, focuses the first available field and restores the opener on close. Backdrop clicks do not dismiss the dialog. Select popups portal inside their owning dialog.
- Unsent dirty forms ask to keep editing or discard. Explicit discard resets the draft before a route closes, avoiding a second navigation prompt.
- Validation and pending requests disable dismissal and footer submission. Long forms scroll internally while actions remain available, including at 320px and with reduced motion.
- Validation errors retain inputs. An uncertain outcome may be concealed; its original request remains recoverable for the current session. Retry uses the original endpoint, body, organization, version/approval step and idempotency key, even if a refreshed list has a newer version. Pending retained requests prevent concurrent sends after remount.
- The shared UI reports lifecycle explicitly; feature code retains permissions, quantity/version checks and server-authoritative business behavior. Session recovery does not promise persistence after a page reload.

## Verification

Final commands from `apps/web`:

- `npm test -- --reporter=dot`: 84 files, 1,364 tests passed.
- `npm run lint`, `npm run typecheck`, `npm run build`: exit 0.

From the repository root:

- `node --test scripts/test_web_bundle.mjs`: 3/3 passed.
- `node scripts/generate-contracts.mjs --check`: generated artifacts current.
- `git diff --check`: passed after removing three whitespace-only lines.
- `node .local/verify/action-dialogs/verify.cjs`: 80/80 Chromium checks, comprising 72 EN/TH launcher combinations across desktop/mobile widths and eight behavior checks. Screenshots of desktop/mobile product forms and the long Thai policy form were inspected together after the layout fix.

Focused RED→GREEN evidence includes async validation dismissal protection, forecast explanation confirmation, pending request overlap after remount and original policy retry after a newer list version. The final approval cluster passes 53/53. Independent source review identified the async validation gap and inline explanation action; both were fixed and re-reviewed, followed by a scoped review of stable retained-request keys. No outstanding finding remains in that review scope. Detailed logs and review are under `.local/dialogs/`; browser artifacts are under `.local/verify/action-dialogs/`.

The build retains its main-chunk warning above 500 kB. Passing tests emit query-fixture, duplicate-ID and React `act` warnings; the negative duplicate-ID case continues to fail closed. No warning suppression or weakened assertion was introduced to obtain success.

Browser checks use local Vite/Chromium and intercepted identity/reference APIs. They establish presentation and client interaction behavior, not real Cognito/PostgreSQL acceptance, Safari, physical-device or screen-reader acceptance. Backend tests and signed-session business acceptance were not run for this frontend change. No dependency, API/schema, deployment or database mutation was introduced.
