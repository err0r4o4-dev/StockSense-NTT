import { z } from "zod";

const quantity = z.number().int().safe().min(0).max(1_000_000_000_000);
const timestamp = z.string().datetime({ offset: true });
export const countLineSchema = z.object({
  organization_id: z.string().uuid(), stock_count_id: z.string().uuid(), product_id: z.string().uuid(),
  counted_milli: quantity, expected_on_hand_milli: quantity, expected_reserved_milli: quantity,
  variance_milli: z.number().int().safe().min(-1_000_000_000_000).max(1_000_000_000_000), balance_updated_at: timestamp,
});
export const countResourceBase = z.object({
  id: z.string().uuid(), organization_id: z.string().uuid(), location_id: z.string().uuid(),
  actor: z.string().min(1).max(500), reason: z.string().min(1).max(500),
  status: z.enum(["draft", "applied", "cancelled"]), created_at: timestamp, applied_at: timestamp.nullable(), observed_at: timestamp.nullable(),
  source: z.string().min(1).max(200).nullable(), snapshot_id: z.string().min(1).max(200).nullable(),
  items: z.array(countLineSchema).min(1).max(100),
});
export function validateCountResult(count: z.infer<typeof countResourceBase>, context: z.RefinementCtx) {
  if ((count.status === "applied") !== (count.applied_at !== null)
      || (count.source === null) !== (count.snapshot_id === null)
      || new Set(count.items.map((item) => item.product_id)).size !== count.items.length
      || count.items.some((item) => item.organization_id !== count.organization_id || item.stock_count_id !== count.id
        || item.expected_reserved_milli > item.expected_on_hand_milli
        || item.counted_milli - item.expected_on_hand_milli !== item.variance_milli)) {
    context.addIssue({ code: "custom", message: "Inconsistent saved count." });
  }
}
export const countResultSchema = countResourceBase.superRefine(validateCountResult);
