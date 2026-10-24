# Submission readiness — 2026-10-25 (Bangkok)

The system contains real demand forecasting, but a healthy deployed worker and passing local tests do not establish a complete signed-user AWS workflow. Bedrock explanations remain disabled. No deployment, migration, Git commit/push, business-data write, synthetic seed or paid Bedrock request was performed during this verification.

## Scope and versions

- Verified committed source: `c49a0eb481841b2a620d4c21710583b0d6d9dcd7`, archived under `.local/readiness-20261025-c49a0eb/source`. Concurrent uncommitted changes, including simulation removal, were preserved and excluded from these source test results.
- Live frontend at 2026-10-24 19:27:48 UTC / 2026-10-25 02:27:48 Bangkok: HTTP 200, source header `d4bc7a349929bda8d23140fe0a2c411af927b03e`.
- Lambda: `Active`, last update `Successful`, code checksum `CAjbQqlh0Yy/wcfi9UDxy84Iiv5H8dA65Z1FxLFsDBE=`, unchanged from the recorded Application deployment.
- ECS worker: desired/running 1, pending 0, rollout `COMPLETED`, task and container `HEALTHY`; task definition revision 2 and digest `sha256:95035156dbeaf7d488fe4b3f84d53d62e94feae0109795349ad757c9ac0b7559`.
- The deployed task definition contains no Bedrock provider/live-inference/model overrides. The provider defaults to disabled. Nova 2 Lite configuration and the newer rolling evaluation are not established as deployed.

## Actual verification

Commands below ran against the committed snapshot unless stated otherwise. Raw logs are under `.local/readiness-20261025-c49a0eb/`.

| Command/check | Result |
| --- | --- |
| `npm.cmd test -- --reporter=dot` | PASS: 1,372 tests in 82 files. |
| `npm.cmd run lint` | PASS, exit 0. |
| `npm.cmd run typecheck` | PASS, exit 0. |
| `npm.cmd run contracts -- --check` | Initial local archive check failed because `git archive` emitted CRLF in `docs/swagger.json`; the committed blob uses LF. Regeneration changes only line endings, and `node scripts/generate-contracts.mjs --check` then passes. This is not evidence of a GitHub/Linux contract failure. |
| `npm.cmd run build` | PASS, exit 0. Existing large-chunk advisory remains. |
| `node --test scripts/test_web_bundle.mjs` | PASS: 3/3. |
| `docker run --pull never --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 256 --memory 1g --cpus 2 --tmpfs /tmp:rw,nosuid,nodev,size=128m --mount type=bind,source=<snapshot>,target=/workspace,readonly --workdir /workspace/services/ai-worker --env PYTHONDONTWRITEBYTECODE=1 stocksense-ai-model-upgrade-tests:local python -m pytest tests -q -p no:cacheprovider --basetemp=/tmp/pytest` | PASS: 80/80 in the existing local image, no network or primary database. This does not verify Bedrock inference or the deployed worker's forecast response. |
| Existing `smoke-api-approved-20261024.mjs`, with output redirected to a new evidence filename | PASS: 13/13 live HTTP checks. Health 200, direct/CloudFront missing/invalid sessions 401, Cognito S256/secure-state redirects 302, hosted login 200, missing callback state 400. This smoke script uses no signed account. |
| Selected-field CloudFormation/Lambda/ECS reads and public frontend fetch | PASS: version/health observations above. No secret environment values were requested. |
| Normal browser-context `GET /api/v1/me` and `GET /api/v1/organizations` after interactive sign-in | Both HTTP 200. Account has 0 memberships and 0 accessible organizations; selected organization is empty. No profile, token, cookie or business data was exported. |
| `node scripts/generate-contracts.mjs --check` in the working tree | PASS for the concurrent workspace state at the time of checking; this does not accept its other uncommitted changes. |

The first runtime evidence wrapper failed before any AWS call because it mixed CommonJS `require` with top-level `await`; the corrected ESM wrapper succeeded. Raw live evidence: `api-smoke.json`, `runtime.json` and sanitized `signed-session.json` in the local readiness directory. The full test suite was not rerun against the changing working tree. Go/PostgreSQL/race, the signed-user business workflow, receipt/approval transactions, session reload/refresh/logout and a new worker vulnerability scan were not run in this verification.

## AI behavior that can be described accurately

Forecasting compares LightGBM with a seven-day Seasonal Naive baseline using chronological historical errors. Committed source now evaluates up to three recent rolling holdouts and refits the winner. With fewer than 28 contiguous daily observations, the worker returns a labeled last-observation fallback with null error metrics; it must not be presented as a measured trained-model result.

The Go API rejects missing history, gaps between daily records, and history ending before yesterday in UTC. Zero-demand days must come from an explicitly checked sales history. No days or metrics are invented. Recommendations and operational stock mutations follow backend business rules; the LLM does not choose or apply stock quantities.

## Signed-session handoff

The Computer Use connector reported no available browser and `Browser is not available: iab`. The installed Playwright CLI and Chromium provide an existing supported browser path. A separate visible, in-memory session was opened successfully:

```powershell
playwright-cli -s=stocksense-submit-20261025 open https://d2j4h8wckxlww0.cloudfront.net --headed
```

The user completed interactive sign-in in that window. At 2026-10-24 19:31:28 UTC / 2026-10-25 02:31:28 Bangkok, the page was on `/dashboard`, `/api/v1/me` returned 200 with 0 memberships, and `/api/v1/organizations` returned 200 with 0 items. There is no organization available to select, so organization-scoped catalog/sales/forecast acceptance cannot proceed yet. This is stronger evidence than anonymous health, but it does not establish a successful forecast, token refresh or transactional flow.

Resume after the user supplies the organization name/target and authorized real catalog/sales inputs; create only agreed records or arrange membership in an agreed existing organization through its normal administrator. Do not choose a different Cognito identity, fabricate sales or bypass membership. Keep using this same named session. Passwords, OTPs, cookies and tokens must not be sent in chat or exported to storage files.

Before submission, complete and record these steps using authorized real data:

1. Confirm the selected organization, branch and product, and that signed page reload retains the session.
2. Verify an existing sales import or import authorized history, with at least 28 contiguous daily observations through yesterday UTC for measured model selection.
3. Create a forecast; verify the returned model/version, seven future dates, training rows, measured metrics or explicit fallback, and persistence after reload.
4. Open risks and recommendations for the same branch/product. Check that reads do not change inventory. Describe Bedrock as disabled.
5. If purchase/transfer/receiving is part of the submitted demo, agree on a test organization and verify its approval, receipt and ledger flow separately. Do not create stock movements merely to claim the flow passed.

Interactive login is verified; organization selection and the remaining steps are blocked by the empty account and missing authorized business inputs. Session reload/refresh/logout and a second branch-restricted identity remain untested. No successful signed forecast or business transaction is claimed by this report.

## Release gates

The four local commits include server-side inventory search/filter/sort and the matching frontend. Publishing that frontend alone against the old API would not establish correct filtering. Coordinate the API/schema compatibility review with a frontend release. The previously recorded shared schema is version 16; source includes migration 17, whose execution/compatibility and recovery must be reviewed before a new backend release.

The existing worker-replacement gate remains open after the previously documented HIGH=3 image findings; no gate was relaxed. Keep the existing LightGBM/baseline for today's acceptance rather than claiming an unbenchmarked Chronos-2 or inactive Nova 2 Lite upgrade. A deployment authorization already exists in the conversation, but it does not turn these unverified dependencies into a verified release candidate.
