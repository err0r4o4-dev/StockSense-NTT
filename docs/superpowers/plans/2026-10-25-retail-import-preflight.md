# Retail import preflight

Goal: prepare reproducible local import plans and bounded sales previews for the existing StockSense sales contract, without API/database writes.

Architecture: standalone Python standard-library CLI under `scripts/`, consuming immutable prepared manifests. Reuse the existing source-ID contract. Output plans, mapping templates and quality reports under ignored `.local/`; never change prepared artifacts. Saved-reference snapshots may resolve a local JSON preview, but never establish live authority.

References: `docs/data/retail-datasets.md`, `docs/workflows/sales-import.md`, `packages/contracts/openapi.json`.

Constraints: preserve concurrent user edits; no commits, branches, deployments, operational imports, new dependencies or cloud resources. Work sequentially in the existing workspace. AWS login and actual import remain separate gates. No synthetic UUIDs in real payloads.

Review focus: source isolation, manifest/hash binding, exact SKU and milli quantities, date preservation, path escapes, immutable outputs, request limits, tenant ownership and explicit snapshot limitations.

- [x] Write failing tests for manifest reconciliation, safe paths, immutable output and CSV/reference rejection. Initial RED: 17 expected missing-feature failures; GREEN: 17/17, extended focused suite: 21/21.
- [x] Implement `plan` and bounded `preview`; document exit codes and snapshot trust boundary.
- [x] Run focused 21/21 and full scripts 98/98; reconcile full manifests/file sizes and preview 4,000 real rows per source. Real Favorita CLI returns expected mapping-blocked exit 2.
- [x] Verify byte-identical deterministic reruns for all sources, review the owned diff and document AWS/API blockers. Owned diff whitespace and local documentation links pass. Full working-tree whitespace check separately detected an unrelated dashboard EOF blank line; concurrent changes were preserved.

This is local preflight preparation. It does not execute an import or replace server authorization.

Author review: no API/network execution path; immutable publication refuses changed outputs and stale payload directories; strict source/manifest bindings and exact SKU/unit matching; API size and row bounds enforced before publication. No task agents or independent review were used. See `.local/datasets/import-preflight-v1/verification-20261025.json` for run evidence.
