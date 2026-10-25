# System action dialogs

User-approved scope: every existing add/create/edit/operational action form opens in a centered popup. Lists, search and filters remain the page. This includes organizations; catalog identities/categories/barcodes/units/terms; branches/locations; inventory adjustments/counts; purchase/transfer/replenishment workflows; approvals/policies; import review; and forecast requests.

Use the existing mint/emerald design and existing React/TypeScript stack. Ordinary forms use a medium dialog, document/policy/import forms a large dialog, and consequential confirmations a small dialog. Native dialogs keep keyboard focus inside, make the background inert, and restore focus on close. Mobile dialogs fit the viewport, scroll internally and keep actions available. Never close on backdrop clicks.

Open -> check current access/load references -> edit -> validate -> submit once -> await server confirmation -> close and refresh the page data. Validation/rejection retains inputs. Uncertain outcomes retain the immutable original request and recovery actions. Closing an unsent dirty form asks to continue editing or discard. Pending work cannot be dismissed; uncertain work can be concealed without discarding its recovery state. Discard is never allowed for pending/uncertain operations.

Keep feature-owned authorization, Zod/RHF, expected-version/quantity guards, idempotency, recovery and server-authoritative calculations. No API/schema changes, new business features, fabricated data, commit, push or deployment. Existing action URLs must open over a useful list page and close to their parent list. Existing row-add controls stay inside their owning form.

Shared presentation owns native-dialog lifecycle, close protection, title, responsive size, focus/scroll and sticky actions. Features explicitly report dirty/busy/uncertain state and confirmed success; never infer success from generic DOM text or network interception. Render inline under the existing main DOM boundary so navigation guards keep working. Select popups must portal inside the nearest open native dialog.

Acceptance: full form inventory mapped; representative create/edit/action/import/direct-URL regressions; keyboard/focus/dropdown/dirty/recovery checks; EN/TH at desktop/mobile widths; full web tests/lint/typecheck/build/bundle and diff review. Browser fixtures prove presentation, not signed-session/PostgreSQL business acceptance.
