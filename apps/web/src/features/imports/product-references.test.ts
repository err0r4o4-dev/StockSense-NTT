import { afterEach, expect, it, vi } from "vitest";
import { parseSalesCSV } from "./csv";
import { loadProductReferences, resolveProductReferences } from "./product-references";

const organization = "00000000-0000-4000-8000-000000000001";
const product = "00000000-0000-4000-8000-000000000002";
const other = "00000000-0000-4000-8000-000000000003";
const mapping = { source_id: 0, product_id: 1, date: 2, quantity_milli: 3 };
afterEach(() => { vi.unstubAllGlobals(); });

it("loads all tenant-scoped pages and preserves exact SKU characters", async () => {
  const pages = [Array.from({ length: 500 }, (_, index) => ({ id: product, organization_id: organization, sku: `SKU-${index}` })), [{ id: other, organization_id: organization, sku: "00001" }]];
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify({ items: pages.shift() })));
  vi.stubGlobal("fetch", fetch);
  const signal = new AbortController().signal;
  const lookup = await loadProductReferences(organization, "sku", signal);
  expect(lookup.get("00001")).toBe(other);
  expect(lookup.get("1")).toBeUndefined();
  expect(fetch.mock.calls).toHaveLength(2);
  expect(fetch.mock.calls[1][0]).toBe("/api/v1/products?limit=500&offset=500&status=all");
  expect((fetch.mock.calls[0][1]!.headers as Headers).get("X-Organization-ID")).toBe(organization);
  expect(fetch.mock.calls[0][1]!.signal).toBe(signal);
});

it("uses saved barcode product IDs and refuses ambiguous matches", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [
    { product_id: product, organization_id: organization, barcode: "00123" },
    { product_id: product, organization_id: organization, barcode: "duplicate" },
    { product_id: other, organization_id: organization, barcode: "duplicate" },
  ] }))));
  const lookup = await loadProductReferences(organization, "barcode", new AbortController().signal);
  expect(lookup.get("00123")).toBe(product);
  expect(lookup.get("duplicate")).toBeNull();
  const parsed = parseSalesCSV("id,barcode,date,quantity\n1,00123,2026-01-01,0\n2,duplicate,2026-01-01,1\n3,unknown,2026-01-01,2");
  const resolved = resolveProductReferences(parsed, mapping, lookup);
  expect(resolved.parsed.records[0][1]).toBe(product);
  expect(parsed.records[0][1]).toBe("00123");
  expect(resolved.issues).toEqual([
    expect.objectContaining({ row: 3, field: "product_id", message: expect.stringMatching(/ambiguous/i) }),
    expect.objectContaining({ row: 4, field: "product_id", message: expect.stringMatching(/not found/i) }),
  ]);
});

it.each([
  [{ id: product, organization_id: other, sku: "SKU" }],
  [{ id: "not-a-uuid", organization_id: organization, sku: "SKU" }],
  [{ id: product, sku: "SKU" }],
])("rejects malformed or foreign organization reference pages", async (items) => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items }))));
  await expect(loadProductReferences(organization, "sku", new AbortController().signal)).rejects.toThrow();
});

it("bounds catalog traversal and rejects partial reference indexes", async () => {
  const fetch = vi.fn(async () => new Response(JSON.stringify({ items: Array.from({ length: 500 }, (_, index) => ({ id: product, organization_id: organization, sku: `SKU-${index}` })) })));
  vi.stubGlobal("fetch", fetch);
  await expect(loadProductReferences(organization, "sku", new AbortController().signal)).rejects.toThrow(/10000/);
  expect(fetch.mock.calls.length).toBeLessThanOrEqual(21);
});

it("does not resolve invalid mapped product columns", () => {
  const parsed = parseSalesCSV("id,reference\n1,SKU");
  expect(resolveProductReferences(parsed, { ...mapping, product_id: -1 }, new Map())).toEqual({ parsed, issues: [] });
});

it("rejects the whole lookup when a later catalog page fails", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(new Response(JSON.stringify({ items: Array.from({ length: 500 }, (_, index) => ({ id: product, organization_id: organization, sku: `SKU-${index}` })) })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: "unavailable", message: "Next catalog page failed" } }), { status: 503 }));
  vi.stubGlobal("fetch", fetch);
  await expect(loadProductReferences(organization, "sku", new AbortController().signal)).rejects.toThrow("Next catalog page failed");
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("honors cancellation before a request and before publishing a received index", async () => {
  const controller = new AbortController();
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    controller.abort();
    return new Response(JSON.stringify({ items: [{ id: product, organization_id: organization, sku: "SKU" }] }));
  });
  vi.stubGlobal("fetch", fetch);
  await expect(loadProductReferences(organization, "sku", controller.signal)).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(1);
  await expect(loadProductReferences(organization, "sku", controller.signal)).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("accepts exactly 10000 references only after confirming the terminal page", async () => {
  let page = 0;
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    const offset = page++ * 500;
    return new Response(JSON.stringify({ items: offset < 10_000 ? Array.from({ length: 500 }, (_, position) => ({ id: product, organization_id: organization, sku: `SKU-${offset + position}` })) : [] }));
  });
  vi.stubGlobal("fetch", fetch);
  const index = await loadProductReferences(organization, "sku", new AbortController().signal);
  expect(index.size).toBe(10_000);
  expect(index.get("SKU-9999")).toBe(product);
  expect(fetch).toHaveBeenCalledTimes(21);
  expect(fetch.mock.calls[20][0]).toBe("/api/v1/products?limit=500&offset=10000&status=all");
});

it("rejects a malformed late page instead of exposing the earlier valid references", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(new Response(JSON.stringify({ items: Array.from({ length: 500 }, (_, index) => ({ id: product, organization_id: organization, sku: `SKU-${index}` })) })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ items: [{ id: product, organization_id: other, sku: "foreign" }] })));
  vi.stubGlobal("fetch", fetch);
  await expect(loadProductReferences(organization, "sku", new AbortController().signal)).rejects.toThrow(/validated for this organization/);
});
