# Website audit remediation — completed local scope

The 25 October 2026 audit found 15 groups of issues. The local remediation now covers the original batch and its follow-up work for quantities, money, multi-line workflows, forecast history, readable references and account branch identity. It does not certify the deployed application. Original evidence is in `.local/website-audit-20261025/report.th.md`; the implementation plan is `docs/superpowers/plans/2026-10-25-website-remediation.md`.

UUIDs remain API identifiers. Operational screens use authorized names, SKUs, branch/location labels or server references. Technical IDs remain copyable inside explicit details where support or reconciliation needs the exact value. Missing metadata is shown as unavailable; no business names or numbers are invented.

| Audit group | Batch outcome |
| --- | --- |
| 01: branch choices | Separate infinite and validated query cache contracts; both selectors coexist without losing strict branch validation. |
| 02–03: product UUIDs | PO draft dropdowns and receipt/transfer product labels; saved out-of-page choices survive removal of an earlier draft line. |
| 04: quantity units | Workflow, receipt, count, ledger and dashboard inputs/displays use product units while requests retain exact integer thousandths. Decimal bounds and large values are covered by focused regressions. |
| 05: money | Recommendation and supplier prices use the organization's currency and exact integer minor units, including currency-specific precision and large totals. |
| 06: forecast results | Render saved names, daily product-unit quantities, model/version, training rows and limitations. |
| 07: first-page choices | Operational selectors explicitly page through products, suppliers, branches and locations. Other consumers retain their existing contract. |
| 08: old collections | Replenishments and forecast history use bounded continuation pages; forecast checks reach offsets 0 through 120 and stop on the server cursor. |
| 09: session outage | Network/429/5xx hide protected content and allow retry without clearing the selected organization. Invalid identity, 401/403 and subject replacement retain clearing behavior. |
| 10–11: document/account IDs and multiple lines | Create, transfer, replenishment and receiving forms support up to 100 lines, reject duplicate products, and keep immutable retry bodies/keys. Operational references are readable with technical-ID details. |
| 12–13: mobile/Thai | Reset mobile footer flex basis and translate audited static UI labels. Server-supplied arbitrary prose can still remain in its source language. |
| 14: explanation | Render selected saved facts and caveats; provenance remains in details. No live paid inference was called. |
| 15: initial loading | Catalog and organization creation remain lazy; the current production build reports a 714.29 kB initial entry and keeps Vite's >500 kB warning. No Core Web Vitals claim is made. |

Verification commands and scope:

- `npm test --workspace @stocksense/web`: 105 files, 1,533 tests passed. Regression coverage includes cache coexistence, authorized product identity, session outages, saved-line removal, exact request quantities, retries, multi-line duplicate rejection, forecast paging and collection continuation.
- `npm run typecheck`, `npm run lint` and `npm run build`: passed; build includes TypeScript. `node scripts/test_web_bundle.mjs`: 3/3 passed. `node scripts/generate-contracts.mjs --check`: generated artifacts current. `node scripts/test_forecast_pagination_contract.mjs`: passed.
- `node .local/website-audit-20261025/remediation-scan.cjs`: 128/128 route/locale/viewport cases, EN/TH at 1440/390 px. No document overflow, page errors, visible alerts, unnamed controls in the DOM scan or unexpected writes. This is not a full WCAG or contrast certification.
- `node .local/website-audit-20261025/remediation-focused.cjs`: 36/36 Chromium checks, EN/TH at 1440/390 px. Covers coexisting branch selectors, PO product choices, authorized receipt product names, product 105 via six pages, replenishment continuation, daily forecast units, EUR minor-unit conversion, session 503/retry and mobile footer height (19.19 px). No unexpected writes, page errors, Google Fonts requests or document overflow. Early harness failures from ambiguous selectors and incorrect translated labels were corrected without weakening production authorization or request validation.
- `node .local/website-audit-20261025/remediation-all-20261025/remediation-all.cjs`: 24/24 Chromium checks, EN/TH at 1440/390 px. Covers multi-line PO/transfer/replenishment creation, duplicate validation, product-unit labels, receipt retry body/idempotency retention, forecast offsets 0–120 and account branch resolution. No unexpected writes, page errors, unlabeled controls or horizontal overflow. Browser APIs were intercepted local fixtures.
- `npm run typecheck` and final `git diff --check`: passed. Logs and screenshots use distinct remediation filenames under `.local/website-audit-20261025/`.
- Independent read-only reviews found and helped close the saved-product fallback/index defect; the regression failed before correction and the full suite passed afterward. Follow-up reviews found no additional actionable defect within the assigned source scope.

All results describe the current uncommitted workspace. Browser data uses intercepted local API fixtures. Real Cognito, PostgreSQL, deployed workflows, load testing and paid AI acceptance were not run. Go runtime checks remain subject to the host's Windows Application Control restriction. No backend/schema mutation, deployment, commit or push was performed. Concurrent user changes were preserved. The remaining limitations are recorded in the existing `TODO.md`.
