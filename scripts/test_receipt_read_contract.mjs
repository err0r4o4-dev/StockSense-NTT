import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

const application = new URL("../services/api/internal/application/", import.meta.url);
const files = (await readdir(application)).filter((name) => name.endsWith(".go") && !name.endsWith("_test.go"));
const sources = await Promise.all(files.map((name) => readFile(new URL(name, application), "utf8")));
const receiving = await readFile(new URL("receiving.go", application), "utf8");
const receiptRoute = receiving.slice(receiving.indexOf('func (api *API) receiptRoutes('));

test("receipt GET has one authoritative registration (source wiring only)", () => {
  const registrations = sources.flatMap((source) => [...source.matchAll(/api\.route\(router, "GET", "\/receipts",/g)]);
  assert.equal(registrations.length, 1, "duplicate registrations can replace authorization guards");
});

test("receipt read denies every branch-scoped membership before query handling (source wiring only)", () => {
  assert.match(receiptRoute, /"GET", "\/receipts", "read", func\(session \*session, request \*http\.Request, _ \[\]byte\) \(any, error\) \{\s*if len\(session\.branches\) > 0 \{\s*return nil, denied\(\)\s*\}\s*limit, offset := bounds\(request\)/);
});

test("receipt pagination, filters and tenant-owned lines remain wired (source wiring only)", () => {
  assert.match(receiptRoute, /session\.paginatedList/);
  assert.match(receiptRoute, /i\.organization_id=r\.organization_id AND i\.goods_receipt_id=r\.id/);
  assert.match(receiptRoute, /WHERE r\.organization_id=\$1/);
  assert.match(receiptRoute, /ORDER BY r\.created_at DESC, r\.id/);
  assert.match(receiptRoute, /limit, offset, session\.org, nilIfEmpty\(docID\), nilIfEmpty\(docType\), limit\+1, offset/);
});
