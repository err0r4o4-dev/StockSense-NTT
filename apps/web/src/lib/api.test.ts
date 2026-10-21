import { describe, expect, it, vi } from "vitest";

import { apiRequest } from "./api";

describe("apiRequest", () => {
  it("preserves an explicitly supplied logical mutation key across retries", async () => {
    const fetcher = vi.fn().mockImplementation(async () => new Response("{}"));
    const idempotencyKey = "00000000-0000-4000-8000-000000000001";
    for (let attempt = 0; attempt < 2; attempt++) await apiRequest("/inventory/adjustments", { method: "POST", body: { quantity_milli: 1250 }, idempotencyKey, fetcher });
    for (const [, options] of fetcher.mock.calls) expect(new Headers(options.headers).get("Idempotency-Key")).toBe(idempotencyKey);
  });
  it("sends organization, cookie, and idempotency headers for mutations", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "00000000-0000-4000-8000-000000000001" }), { status: 201 }),
    );

    await apiRequest("/products", {
      method: "POST",
      organizationId: "00000000-0000-4000-8000-000000000002",
      body: { sku: "SKU-1", name: "Widget", unit: "each", safety_stock_milli: 1000 },
      fetcher,
    });

    const [path, options] = fetcher.mock.calls[0];
    expect(path).toBe("/api/v1/products");
    expect(options).toMatchObject({ credentials: "include", method: "POST" });
    expect(new Headers(options.headers).get("X-Organization-ID")).toBe("00000000-0000-4000-8000-000000000002");
    expect(new Headers(options.headers).get("Idempotency-Key")).toMatch(/^[-a-f0-9]{36}$/i);
  });

  it("surfaces the documented API error message", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "forbidden", message: "You cannot adjust this branch." } }), { status: 403 }),
    );

    await expect(apiRequest("/inventory", { fetcher })).rejects.toMatchObject({
      code: "forbidden",
      message: "You cannot adjust this branch.",
    });
  });
});
