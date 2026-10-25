import { z } from "zod";
import { quantityText } from "../lib/decimal-input";

export function uniqueProductLines(items: { product_id: string }[], context: z.RefinementCtx) {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    if (seen.has(item.product_id)) context.addIssue({ code: "custom", path: [index, "product_id"], message: "Choose each product only once." });
    seen.add(item.product_id);
  });
}

export const documentLinesSchema = z.array(z.object({ product_id: z.string().uuid("Choose a saved product."), quantity_milli: quantityText(1) })).min(1).max(100).superRefine(uniqueProductLines);
