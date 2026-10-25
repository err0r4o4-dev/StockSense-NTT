import { z } from "zod";
import { apiRequest } from "../../lib/api";

const quantity = z.number().int().safe().nonnegative();
export const stockSeverity = z.enum(["critical", "warning", "healthy", "unknown"]);
export const healthSchema = z.object({
  branch_id: z.string().uuid(), branch_name: z.string().min(1), product_id: z.string().uuid(),
  product_name: z.string().min(1), sku: z.string().min(1), forecast_id: z.string().uuid().optional(),
  on_hand_milli: quantity, reserved_milli: quantity, available_milli: quantity, safety_stock_milli: quantity,
  severity: stockSeverity, reason: z.string().min(1), assessment_basis: z.enum(["current_stock", "forecast"]),
  stockout_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), evaluated_at: z.string().datetime({ offset: true }),
  projection: z.object({ daily_milli: z.array(z.number().int().safe()).max(7), first_stockout_day: z.number().int().min(-1).max(6), shortage_milli: quantity, ending_milli: z.number().int().safe(), safety_stock_milli: quantity }).optional(),
}).refine((item) => item.reserved_milli <= item.on_hand_milli && item.available_milli + item.reserved_milli === item.on_hand_milli);
export type StockHealth = z.infer<typeof healthSchema>;
export const healthSummary = z.object({ healthy_stock_count: quantity, warning_stock_count: quantity, critical_stock_count: quantity, unknown_stock_count: quantity, low_stock_count: quantity, stock_pair_count: quantity });
const pageSchema = z.object({ items: z.array(healthSchema).max(100), summary: healthSummary, next_offset: z.number().int().nonnegative().nullable() });
export async function readStockHealth(organizationId: string, filter: { branch_id: string; product_id: string }, offset: number, signal?: AbortSignal) {
  const params = new URLSearchParams({ limit: "20", offset: String(offset) });
  if (filter.branch_id) params.set("branch_id", filter.branch_id);
  if (filter.product_id) params.set("product_id", filter.product_id);
  const page = pageSchema.parse(await apiRequest<unknown>(`/stock-health?${params}`, { organizationId, signal }));
  if (page.items.some((item) => (filter.branch_id && item.branch_id !== filter.branch_id) || (filter.product_id && item.product_id !== filter.product_id))) throw new Error("Invalid stock health scope.");
  if (new Set(page.items.map((item) => `${item.branch_id}:${item.product_id}`)).size !== page.items.length) throw new Error("Duplicate stock health records.");
  return page;
}

export const riskLabel: Record<StockHealth["severity"], string> = { critical: "Critical stock risk", warning: "Warning stock risk", healthy: "Healthy stock", unknown: "Stock risk not assessed" };
export function stockRiskURL(item: Pick<StockHealth, "branch_id" | "product_id">) {
  return `/intelligence/risks?${new URLSearchParams({ branch_id: item.branch_id, product_id: item.product_id })}`;
}
