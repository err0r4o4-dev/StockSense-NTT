const fields = [
  ["product_count", "count"],
  ["branch_count", "count"],
  ["total_on_hand_milli", "thousandths"],
  ["open_purchase_orders", "count"],
  ["movement_count", "count"],
  ["sales_total_milli", "thousandths"],
] as const;

/** Export the received snapshot in its original units; unavailable metrics stay absent. */
export function createDashboardReport(data: Record<string, unknown>, translate: (key: string) => string): string {
  const rows = [[translate("Metric"), translate("Value"), translate("Unit")]];
  for (const [key, unit] of fields) {
    const value = data[key];
    if (typeof value === "number" && Number.isSafeInteger(value)) rows.push([translate(key.replaceAll("_", " ")), String(value), translate(unit)]);
  }
  const cell = (value: string) => `"${(/^[\s]*[=+\-@\t\r\n]/.test(value) ? "'" + value : value).replaceAll('"', '""')}"`;
  return "\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\r\n");
}
