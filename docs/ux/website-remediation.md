# Website audit remediation — first batch

The initial 25 October 2026 audit found 15 groups of issues. This batch repairs broken choices and selected identity, recovery and presentation paths. It does not certify the whole website or the deployed application. Original evidence is in `.local/website-audit-20261025/report.th.md`; the implementation plan is `docs/superpowers/plans/2026-10-25-website-remediation.md`.

UUIDs remain API identifiers. Operational product selection now uses names/SKUs, and receipt/transfer product lines resolve authorized product details. Missing metadata is explicitly unavailable. Full document/account identities still require follow-up; no business document numbers or names were invented.

| Audit group | Batch outcome |
| --- | --- |
| 01: branch choices | Separate infinite and validated query cache contracts; both selectors coexist without losing strict branch validation. |
| 02–03: product UUIDs | PO draft dropdowns and receipt/transfer product labels; saved out-of-page choices survive removal of an earlier draft line. |
| 04: quantity units | Open; workflow inputs, receipt/count/ledger/dashboard displays need consistent exact unit conversion. |
| 05: money | Recommendation costs use the actual organization currency; absent currency is explicit. Supplier price inputs remain open. |
| 06: forecast results | Render saved names, daily product-unit quantities, model/version, training rows and limitations. |
| 07: first-page choices | Operational selectors explicitly page through products, suppliers, branches and locations. Other consumers retain their existing contract. |
| 08: old collections | Replenishments use 20-row pages with a sentinel. Forecast history still needs API/UI pagination beyond the latest 100. |
| 09: session outage | Network/429/5xx hide protected content and allow retry without clearing the selected organization. Invalid identity, 401/403 and subject replacement retain clearing behavior. |
| 10–11: document/account IDs and multiple lines | Open; PO revisions already support multiple lines, but creation/receiving remains one line. |
| 12–13: mobile/Thai | Reset mobile footer flex basis and translate audited static UI labels. Server-supplied arbitrary prose can still remain in its source language. |
| 14: explanation | Render selected saved facts and caveats; provenance remains in details. No live paid inference was called. |
| 15: initial loading | Defer catalog implementation and use the existing local font. Main JS falls from 845.69 to 743.05 kB, gzip 231.72 to 206.65 kB. Existing >500 kB warning remains; no CWV claim. |

Verification commands and scope:

- `npm test --workspace @stocksense/web`: 96 files, 1,445 tests passed. Regression coverage includes cache coexistence, authorized product identity, session outages, saved-line removal, exact request quantities, retries and collection continuation.
- `npm run lint` and `npm run build`: passed; build includes TypeScript. `node --test scripts/test_web_bundle.mjs`: 3/3 passed. `node scripts/generate-contracts.mjs --check`: generated artifacts current.
- `node .local/website-audit-20261025/remediation-scan.cjs`: 128/128 route/locale/viewport cases, EN/TH at 1440/390 px. No document overflow, page errors, visible alerts, unnamed controls in the DOM scan or unexpected writes. This is not a full WCAG or contrast certification.
- `node .local/website-audit-20261025/remediation-focused.cjs`: 36/36 Chromium checks, EN/TH at 1440/390 px. Covers coexisting branch selectors, PO product choices, authorized receipt product names, product 105 via six pages, replenishment continuation, daily forecast units, EUR minor-unit conversion, session 503/retry and mobile footer height (19.19 px). No unexpected writes, page errors, Google Fonts requests or document overflow. Early harness failures from ambiguous selectors and incorrect translated labels were corrected without weakening production authorization or request validation.
- `npm run typecheck` and final `git diff --check`: passed. Logs and screenshots use distinct remediation filenames under `.local/website-audit-20261025/`.
- An independent read-only review found the saved-product fallback/index bug; a regression failed before correction and the full suite passed afterward. The reviewer found no other concrete defect within the assigned source scope and did not execute tests.

All results describe their recorded workspace runs while concurrent work continued, rather than a committed or deployed revision. Browser data uses intercepted local API fixtures. Real Cognito, PostgreSQL, deployed workflows, load testing and paid AI acceptance were not run. No backend/schema mutation, deployment, commit or push was performed. Concurrent user changes were preserved. Follow-up tasks remain in the existing `TODO.md`.
