import assert from "node:assert/strict";
import { before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "vite";

let chunks;
before(async () => {
  const result = await build({ root: fileURLToPath(new URL("../apps/web", import.meta.url)), logLevel: "error", build: { write: false } });
  chunks = result.output.filter((output) => output.type === "chunk");
});

function reachable(start, includeDynamic = false) {
  const visited = new Set();
  function visit(chunk) {
    if (visited.has(chunk)) return;
    visited.add(chunk);
    for (const filename of [...chunk.imports, ...(includeDynamic ? chunk.dynamicImports : [])]) {
      const dependency = chunks.find((candidate) => candidate.fileName === filename);
      assert.ok(dependency, `missing emitted chunk: ${filename}`);
      visit(dependency);
    }
  }
  visit(start);
  return [...visited];
}

test("production entry graph excludes the optional chart and Recharts", () => {
  const entry = chunks.find((chunk) => chunk.isEntry);
  assert.ok(entry);
  const modules = reachable(entry).flatMap((chunk) => Object.keys(chunk.modules));
  assert.ok(!modules.some((name) => /sales-trend-chart|node_modules[/\\]recharts/.test(name)));
});

test("production chart remains dynamically reachable with its rendering dependency", () => {
  const entry = chunks.find((chunk) => chunk.isEntry);
  const chart = chunks.find((chunk) => Object.keys(chunk.modules).some((name) => name.endsWith("/sales-trend-chart.tsx")));
  assert.ok(chart, "optional chart chunk must exist");
  assert.ok(reachable(entry, true).includes(chart));
  assert.ok(reachable(chart).some((chunk) => Object.keys(chunk.modules).some((name) => /node_modules[/\\]recharts/.test(name))));
});

test("production entry defers operational route implementations", () => {
  const entry = chunks.find((chunk) => chunk.isEntry);
  const deferred = ["/features/dashboard/dashboard-overview.tsx", "/features/organizations/create-organization.tsx", "/features/products/catalog-tasks.tsx", "/features/products/catalog-directory.tsx", "/features/operations.tsx", "/features/workflows.tsx", "/features/approvals/approvals.tsx", "/features/imports/sales-import.tsx", "/features/settings/account-settings.tsx", "/features/audit/audit-trail.tsx"];
  console.info(`Initial JavaScript: ${reachable(entry).reduce((total, chunk) => total + Buffer.byteLength(chunk.code), 0)} bytes`);
  const initialModules = reachable(entry).flatMap((chunk) => Object.keys(chunk.modules));
  const allModules = reachable(entry, true).flatMap((chunk) => Object.keys(chunk.modules));
  for (const feature of deferred) {
    assert.ok(!initialModules.some((name) => name.endsWith(feature)), `${feature} must not be in the initial graph`);
    assert.ok(allModules.some((name) => name.endsWith(feature)), `${feature} must remain reachable`);
  }
});
