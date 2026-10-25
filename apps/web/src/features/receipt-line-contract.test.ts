import { expect, it } from "vitest";
import { receiptSchema } from "./receipt-line-contract";
const id = "00000000-0000-4000-8000-000000000001";
const second = "00000000-0000-4000-8000-000000000002";
const line = { product_id: id, quantity_milli: "1.25", rejected_milli: "0", rejection_reason: "" };
it("converts each line of a multi-product receipt to exact API values", () => {
  expect(receiptSchema.parse({ id, items: [line, { ...line, product_id: second, quantity_milli: "0.001", rejected_milli: "0.5", rejection_reason: "Damaged" }] }).items).toEqual([
    { ...line, quantity_milli: 1250, rejected_milli: 0 },
    { ...line, product_id: second, quantity_milli: 1, rejected_milli: 500, rejection_reason: "Damaged" },
  ]);
});
it("rejects duplicate receipt products and invalid per-line quantities/reasons", () => {
  for (const items of [[line, line], [{ ...line, quantity_milli: "0" }], [{ ...line, rejected_milli: "1" }], [{ ...line, quantity_milli: "1.0001" }], [{ ...line, quantity_milli: "-1" }], []]) {
    expect(receiptSchema.safeParse({ id, items }).success).toBe(false);
  }
});
it("bounds the number of receipt lines to 100", () => {
  const items = Array.from({ length: 101 }, (_, i) => ({ ...line, product_id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}` }));
  expect(receiptSchema.safeParse({ id, items }).success).toBe(false);
});
