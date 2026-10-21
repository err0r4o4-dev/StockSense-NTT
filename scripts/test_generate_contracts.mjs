import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "..");
const source = JSON.parse(await readFile(resolve(root, "packages/contracts/openapi.json"), "utf8"));
const generated = JSON.parse(await readFile(resolve(root, "docs/swagger.json"), "utf8"));

test("receipt list preserves authoritative paging, filters and branch-denial contract", () => {
  const operation = generated.components["x-list"].Receipts;
  assert.equal(operation.operationId, "listReceipts");
  const schema = operation.responses[200].content["application/json"].schema;
  assert.ok(schema.required.includes("next_offset"));
  assert.equal(schema.properties.next_offset.nullable, true);
  assert.equal(schema.properties.items.items.$ref, "#/components/schemas/Receipt");
  assert.deepEqual(operation, source.components["x-list"].Receipts);
  assert.match(operation.description, /nonempty branch scope.*403/);
  for (const name of ["document_id", "document_type"]) assert.ok(operation.parameters.some((parameter) => parameter.name === name));
  for (const name of ["Organization", "Limit", "Offset"]) assert.ok(operation.parameters.some((parameter) => parameter.$ref === `#/components/parameters/${name}`));
});

test("receipt nested lines retain accepted and rejected quantities instead of creation line items", () => {
  assert.deepEqual(generated.components.schemas.Receipt, source.components.schemas.Receipt);
  assert.equal(generated.components.schemas.Receipt.properties.items.items.$ref, "#/components/schemas/GoodsReceiptItem");
  assert.deepEqual(generated.components.schemas.GoodsReceiptItem, source.components.schemas.GoodsReceiptItem);
});

test("product maintenance preserves guarded inputs and immutable base units", { timeout: 5000 }, () => {
  assert.deepEqual(generated.paths["/api/v1/products/{id}"], source.paths["/api/v1/products/{id}"]);
  const update = generated.paths["/api/v1/products/{id}"].patch;
  for (const status of [404, 409, 422]) assert.equal(update.responses[status].$ref, "#/components/responses/Error");
  const input = generated.components.schemas.ProductUpdateInput;
  assert.deepEqual(input.required, ["sku", "name", "safety_stock_milli", "expected_sku", "expected_name", "expected_safety_stock_milli"]);
  assert.equal(input.properties.unit, undefined);
  assert.equal(input.properties.category_id, undefined);
  assert.equal(input.additionalProperties, false);
});

test("supplier maintenance preserves tenant routes, explicit expected values and conflict responses", { timeout: 5000 }, () => {
  assert.deepEqual(generated.paths["/api/v1/suppliers/{id}"], source.paths["/api/v1/suppliers/{id}"]);
  const update = generated.paths["/api/v1/suppliers/{id}"].patch;
  for (const status of [404, 409, 422]) assert.equal(update.responses[status].$ref, "#/components/responses/Error");
  assert.deepEqual(generated.components.schemas.SupplierUpdateInput.required, ["name", "lead_time_days", "expected_name", "expected_lead_time_days"]);
});

test("generated supplier terms operation preserves authoritative filters and pagination", { timeout: 5000 }, () => {
  const operation = generated.components["x-list"].SupplierProducts;
  assert.deepEqual(operation, source.components["x-list"].SupplierProducts);
  const schema = operation.responses[200].content["application/json"].schema;
  assert.ok(schema.required.includes("next_offset"));
  assert.equal(schema.properties.next_offset.nullable, true);
  assert.equal(schema.properties.items.items.$ref, "#/components/schemas/SupplierProduct");
  assert.ok(operation.parameters.some((parameter) => parameter.name === "supplier_id"));
  assert.ok(operation.parameters.some((parameter) => parameter.name === "product_id"));
  assert.ok(operation.parameters.some((parameter) => parameter.$ref === "#/components/parameters/Limit"));
  assert.ok(operation.parameters.some((parameter) => parameter.$ref === "#/components/parameters/Offset"));
});

test("generated supplier terms documents missing tenant references for reads and writes", { timeout: 5000 }, () => {
  assert.equal(generated.components["x-list"].SupplierProducts.responses[404].$ref, "#/components/responses/Error");
  assert.equal(generated.components["x-mutation"].UpsertSupplierProduct.responses[404].$ref, "#/components/responses/Error");
});

test("supplier term schema matches exact API bounds and required explicit prices", { timeout: 5000 }, () => {
  const schemas = generated.components.schemas;
  assert.deepEqual(schemas.SupplierProductInput.required, ["supplier_id", "product_id", "unit_cost_minor", "moq_milli", "pack_milli"]);
  assert.equal(schemas.Minor.minimum, 0);
  assert.equal(schemas.Minor.maximum, 1_000_000_000);
  assert.equal(schemas.PositiveMilli.minimum, 1);
  assert.equal(schemas.PositiveMilli.maximum, 1_000_000_000_000);
  for (const property of ["sku", "supplier_name", "product_name"]) assert.equal(schemas.SupplierProduct.properties[property].type, "string");
});
