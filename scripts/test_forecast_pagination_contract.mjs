import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const api = await readFile(new URL("../services/api/internal/application/intelligence.go", import.meta.url), "utf8");
const spec = JSON.parse(await readFile(new URL("../packages/contracts/openapi.json", import.meta.url), "utf8"));

test("forecast history is scoped before stable bounded pagination", () => {
  const route = api.slice(api.indexOf('"GET", "/forecasts"'), api.indexOf('"POST", "/forecasts"'));
  assert.match(route, /limit, offset := bounds\(request\)/);
  assert.match(route, /WHERE f\.organization_id=\$1 AND \(cardinality\(\$2::uuid\[\]\)=0 OR f\.branch_id=ANY\(\$2::uuid\[\]\)\)/);
  assert.match(route, /ORDER BY f\.created_at DESC,f\.id DESC LIMIT \$3 OFFSET \$4/);
  assert.match(route, /session\.paginatedList\(/);

  const contract = spec.components["x-list"].Forecasts;
  assert.deepEqual(contract.parameters.slice(0, 3).map((parameter) => parameter.$ref), [
    "#/components/parameters/Organization",
    "#/components/parameters/Limit",
    "#/components/parameters/Offset"
  ]);
  const response = contract.responses["200"].content["application/json"].schema;
  assert.deepEqual(response.required, ["items", "next_offset"]);
  assert.equal(response.properties.next_offset.nullable, true);
  assert.equal(response.properties.next_offset.minimum, 0);
});
