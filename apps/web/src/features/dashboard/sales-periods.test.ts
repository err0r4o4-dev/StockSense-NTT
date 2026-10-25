import { expect, it } from "vitest";
import { groupSalesObservations } from "./sales-periods";

it("groups chart observations into Monday-based UTC weeks without filling missing dates or losing zero sales", () => {
  const series = [{ date: "2026-10-18", quantity_milli: 1001 }, { date: "2026-10-19", quantity_milli: 2002 }, { date: "2026-10-20", quantity_milli: 0 }, { date: "2026-10-27", quantity_milli: 3003 }];
  expect(groupSalesObservations(series, "weekly")).toEqual([{ date: "2026-10-12", quantity_milli: 1001 }, { date: "2026-10-19", quantity_milli: 2002 }, { date: "2026-10-26", quantity_milli: 3003 }]);
  expect(groupSalesObservations(series, "monthly")).toEqual([{ date: "2026-10-01", quantity_milli: 6006 }]);
  expect(series[0].date).toBe("2026-10-18");
});

it("preserves the source rows in the daily view and rejects malformed or unsafe chart totals", () => {
  const series = [{ date: "2026-10-19", quantity_milli: 1000 }];
  expect(groupSalesObservations(series, "daily")).toEqual(series);
  expect(groupSalesObservations([{ date: "2026-02-30", quantity_milli: 1000 }], "monthly")).toEqual([]);
  expect(groupSalesObservations([{ date: "2026-10-19", quantity_milli: 1.5 }], "weekly")).toEqual([]);
  expect(groupSalesObservations([{ date: "2026-10-19", quantity_milli: Number.MAX_SAFE_INTEGER }, { date: "2026-10-20", quantity_milli: 1 }], "weekly")).toEqual([]);
});
