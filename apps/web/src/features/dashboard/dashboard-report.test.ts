import { expect, it } from "vitest";
import { createDashboardReport } from "./dashboard-report";

it("exports exact supplied metrics, preserving zero and thousandths without invented sales, profit or missing counts", () => {
  const report = createDashboardReport({ product_count: 1248, total_on_hand_milli: 12001, open_purchase_orders: 0, movement_count: 3, sales_total_milli: 24000, sales_series: [], extra_number: 999 }, (key) => key);
  expect(report).toBe('\uFEFF"Metric","Value","Unit"\r\n"product count","1248","count"\r\n"total on hand milli","12001","thousandths"\r\n"open purchase orders","0","count"\r\n"movement count","3","count"\r\n"sales total milli","24000","thousandths"');
});

it("quotes localized labels and prevents spreadsheet formula execution", () => {
  const report = createDashboardReport({ product_count: 2, branch_count: Number.NaN, movement_count: 1.5 }, (key) => key === "product count" ? '=HYPERLINK("example")' : key);
  expect(report).toContain('"\'=HYPERLINK(""example"")","2","count"');
  expect(report).not.toContain("NaN");
  expect(report).not.toContain("1.5");
});
