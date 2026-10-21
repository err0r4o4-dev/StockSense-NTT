import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../services/api/internal/application/inventory.go", import.meta.url), "utf8");
const balanceRead = source.slice(source.indexOf('"GET", "/inventory"'), source.indexOf('"POST", "/inventory/adjustments"'));
const counts = await readFile(new URL("../services/api/internal/application/counts.go", import.meta.url), "utf8");
const countRead = counts.slice(counts.indexOf('"GET", "/inventory/counts"'), counts.indexOf('"POST", "/inventory/counts"'));

test("count history preserves complete tenant-owned lines, branch scope and unique page order (source wiring only)", () => {
  assert.match(countRead, /limit, offset := bounds\(request\)/);
  assert.match(countRead, /to_jsonb\(i\).*'sku',p\.sku,'product_name',p\.name/);
  assert.match(countRead, /p\.organization_id=i\.organization_id AND p\.id=i\.product_id/);
  assert.match(countRead, /i\.organization_id=c\.organization_id AND i\.stock_count_id=c\.id/);
  assert.match(countRead, /l\.organization_id=c\.organization_id AND l\.id=c\.location_id/);
  assert.match(countRead, /WHERE c\.organization_id=\$1 AND \(cardinality\(\$2::uuid\[\]\)=0 OR l\.branch_id=ANY\(\$2::uuid\[\]\)\)/);
  assert.match(countRead, /ORDER BY c\.created_at DESC,c\.id LIMIT \$3 OFFSET \$4/);
  assert.match(countRead, /session\.org, session\.branches, limit, offset/);
});

test("inventory balance SQL has unique tie-breakers for equal display names (source wiring only)", () => {
  assert.match(balanceRead, /ORDER BY p\.sku,l\.name,p\.id,l\.id LIMIT \$3 OFFSET \$4/);
});

test("balance read preserves scoped joins, branch filtering and server availability (source wiring only)", () => {
  assert.match(balanceRead, /b\.on_hand_milli-b\.reserved_milli AS available_milli/);
  assert.match(balanceRead, /p\.organization_id=b\.organization_id AND p\.id=b\.product_id/);
  assert.match(balanceRead, /l\.organization_id=b\.organization_id AND l\.id=b\.location_id/);
  assert.match(balanceRead, /WHERE b\.organization_id=\$1 AND \(cardinality\(\$2::uuid\[\]\)=0 OR l\.branch_id=ANY\(\$2::uuid\[\]\)\)/);
  assert.match(balanceRead, /session\.org, session\.branches, limit, offset/);
});
