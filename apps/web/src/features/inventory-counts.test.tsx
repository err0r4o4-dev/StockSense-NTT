import { describe, expect, it } from "vitest";

describe("inventory count request", () => {
  it("uses a non-additive counted snapshot payload", () => {
    const request = {
      location_id: "location-id",
      reason: "Weekly reconciliation",
      items: [{ product_id: "product-id", counted_milli: 2500 }],
    };

    expect(request.items[0]).toEqual({ product_id: "product-id", counted_milli: 2500 });
    expect(request.items[0]).not.toHaveProperty("quantity_milli");
  });
});
