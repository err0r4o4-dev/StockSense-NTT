# Operational route isolation checkpoint — October 20, 2026

This extends the optional-chart checkpoint without changing feature APIs, authorization or persistence. `apps/web/src/routes.tsx` composes existing feature modules through React lazy imports; `main.tsx` remains a thin provider/session/router entrypoint. Existing operations and workflows stay cohesive chunks rather than being split into duplicated features. Dashboard/catalog/shared application primitives remain eager; further extraction is not required for this slice.

Session validation and the application shell stay outside route Suspense/error containment. Loading is announced with `role=status`. Failed modules expose a generic message, explicit reload, and retained navigation/sign-out; no automatic mutation retry occurs. The boundary resets on organization or path change. Existing feature-level tenant/role protections are unchanged.

## Verification

- RED: production graph regression detected `/features/operations.tsx` in the eager graph before refactoring. Evidence `.local/verify/20261020T214239-9f7fe3c6/`.
- GREEN: `node --test scripts/test_web_bundle.mjs` verifies chart isolation plus deferred operations/workflows/approvals/import graph reachability: 3 passed, exit 0. Evidence `.local/verify/20261020T214319-b24dcc96/`.
- Route component tests verify eager dashboard, announced loading, navigation before lazy resolution, no stale resolved page, contained failure and navigation recovery. Full suite `node node_modules/vitest/vitest.mjs run --root apps/web`: 132 passed / 23 files, exit 0. Evidence `.local/verify/20261020T214453-a59c9a20/`.
- Under `apps/web`, direct TypeScript build and full ESLint commands documented in the chart checkpoint both exit 0. An initial invocation mistakenly used workspace-relative Node paths from the repository root and failed to resolve the tools; the corrected workspace commands actually ran and passed.
- `python scripts/verify_local.py web-ui --spec login.spec.ts --spec sales-import.spec.ts --spec dashboard-bundle.spec.ts --timeout 45 --build-timeout 45 --ready-timeout 15`: build passed, 7 intercepted presentation tests passed, 1 real CSV test skipped, owned Vite cleanup passed, exit 0. Evidence `.local/verify/20261020T214439-7c3bdc8f/`.

The build entry is 445.65 kB (135.02 kB gzip); optional chart 375.73 kB, approvals 20.27 kB, workflows 18.56 kB, operations 13.37 kB, import page 10.10 kB and shared feature code 2.36 kB. CSS is split between base 12.45 kB and import 0.75 kB. No chunk exceeds the default 500 kB advisory in this run. This does not establish runtime speed, Core Web Vitals or backend/business acceptance. No deployment, remote execution or Go-policy retry occurred.
