package application

import (
	"reflect"
	"testing"
)

func TestAggregateDashboardSalesGroupsDatesInOrder(t *testing.T) {
	got := aggregateDashboardSales([]dashboardSalesObservation{
		{Date: "2026-10-21", QuantityMilli: 500},
		{Date: "2026-10-20", QuantityMilli: 1200},
		{Date: "2026-10-20", QuantityMilli: 800},
	})
	want := []dashboardSalesObservation{{Date: "2026-10-20", QuantityMilli: 2000}, {Date: "2026-10-21", QuantityMilli: 500}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("aggregateDashboardSales = %#v, want %#v", got, want)
	}
}

func TestDashboardIncludesAuthorizedDailySalesSeries(t *testing.T) {
	f := newOperationalFixture(t)
	rows := []any{
		map[string]any{"source_id": "dashboard-sales-1", "branch_id": f.branch, "product_id": f.product, "date": "2026-10-20", "quantity_milli": 1200},
		map[string]any{"source_id": "dashboard-sales-2", "branch_id": f.branch, "product_id": f.product, "date": "2026-10-20", "quantity_milli": 800},
		map[string]any{"source_id": "dashboard-sales-3", "branch_id": f.branch, "product_id": f.product, "date": "2026-10-21", "quantity_milli": 500},
	}
	if status, result := f.call("POST", "/sales/import", map[string]any{"source": "dashboard sales", "rows": rows}, ""); status != 200 {
		t.Fatalf("sales import: %d %+v", status, result)
	}

	status, result := f.call("GET", "/dashboard", nil, "")
	if status != 200 {
		t.Fatalf("dashboard: %d %+v", status, result)
	}
	series, ok := result["sales_series"].([]any)
	if !ok || len(series) != 2 {
		t.Fatalf("dashboard sales series = %#v", result["sales_series"])
	}
	first := series[0].(map[string]any)
	second := series[1].(map[string]any)
	if first["date"] != "2026-10-20" || first["quantity_milli"] != float64(2000) || second["date"] != "2026-10-21" || second["quantity_milli"] != float64(500) {
		t.Fatalf("dashboard sales series = %#v", series)
	}
}
