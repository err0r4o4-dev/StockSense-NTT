import { z } from "zod";
import { quantityText } from "../lib/decimal-input";
import { uniqueProductLines } from "./document-line-contract";

export const receiptSchema = z.object({
  id: z.string().uuid("Enter a UUID from a saved resource."),
  items: z.array(z.object({
    product_id: z.string().uuid("Choose a saved product."),
    quantity_milli: quantityText(), rejected_milli: quantityText(),
    rejection_reason: z.string().max(500),
  }).superRefine((item, context) => {
    if (item.quantity_milli + item.rejected_milli <= 0) context.addIssue({ code: "custom", path: ["quantity_milli"], message: "Accepted or rejected quantity must be greater than zero." });
    if (item.rejected_milli > 0 && !item.rejection_reason.trim()) context.addIssue({ code: "custom", path: ["rejection_reason"], message: "A reason is required when recording damaged or rejected goods." });
  })).min(1).max(100).superRefine(uniqueProductLines),
});
