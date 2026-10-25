import type { SalesObservation } from "./sales-trend";
export type SalesPeriod = "daily" | "weekly" | "monthly";
/** Chart presentation only. Gaps remain gaps; this never changes operational stock. */
export function groupSalesObservations(series: SalesObservation[], period: SalesPeriod): SalesObservation[] {
  const grouped = new Map<string, number>();
  for (const observation of series) {
    const { date, quantity_milli: quantity } = observation;
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || typeof quantity !== "number" || !Number.isSafeInteger(quantity)) return [];
    const parsed = new Date(`${date}T00:00:00Z`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return [];
    if (period === "weekly") parsed.setUTCDate(parsed.getUTCDate() - (parsed.getUTCDay() + 6) % 7);
    if (period === "monthly") parsed.setUTCDate(1);
    const key = parsed.toISOString().slice(0, 10);
    const total = (grouped.get(key) ?? 0) + quantity;
    if (!Number.isSafeInteger(total)) return [];
    grouped.set(key, total);
  }
  if (period === "daily") return series;
  return [...grouped].sort(([a], [b]) => a.localeCompare(b)).map(([date, quantity_milli]) => ({ date, quantity_milli }));
}
