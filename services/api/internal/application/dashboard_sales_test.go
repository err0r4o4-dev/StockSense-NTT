package application

import (
	"context"
	"fmt"
	"reflect"
	"testing"
)

func TestDashboardSalesTopTenUsesAllProductsForShares(t *testing.T) {
	f := newOperationalFixture(t)
	rows := []any{}
	for i := 1; i <= 11; i++ {
		status, p := f.call("POST", "/products", map[string]any{"sku": fmt.Sprintf("RANK-%02d", i), "name": fmt.Sprintf("Rank %d", i)}, "")
		if status != 200 {
			t.Fatal(status, p)
		}
		rows = append(rows, map[string]any{"source_id": fmt.Sprintf("rank-%d", i), "branch_id": f.branch, "product_id": p["id"], "date": "2026-10-24", "quantity_milli": i * 1000})
	}
	if status, r := f.call("POST", "/sales/import", map[string]any{"source": "Top ten", "rows": rows}, ""); status != 200 {
		t.Fatal(status, r)
	}
	status, r := f.call("GET", "/dashboard", nil, "")
	if status != 200 {
		t.Fatal(status, r)
	}
	items := r["best_selling_products"].([]any)
	if len(items) != 10 || r["sales_total_milli"] != float64(66000) {
		t.Fatal(r)
	}
	top := items[0].(map[string]any)
	if top["sku"] != "RANK-11" || top["share_bps"] != float64(1667) {
		t.Fatal(top)
	}
}

func TestDashboardSalesEmptyAndExplicitZero(t *testing.T) {
	f := newOperationalFixture(t)
	status, r := f.call("GET", "/dashboard", nil, "")
	if status != 200 {
		t.Fatal(status, r)
	}
	for _, key := range []string{"best_selling_products", "sales_by_branch", "sales_by_category"} {
		if items, ok := r[key].([]any); !ok || len(items) != 0 {
			t.Fatal(key, r[key])
		}
	}
	if status, r := f.call("POST", "/sales/import", map[string]any{"source": "Explicit zero", "rows": []any{map[string]any{"source_id": "zero-sale", "branch_id": f.branch, "product_id": f.product, "date": "2026-10-24", "quantity_milli": 0}}}, ""); status != 200 {
		t.Fatal(status, r)
	}
	status, r = f.call("GET", "/dashboard", nil, "")
	if status != 200 {
		t.Fatal(status, r)
	}
	for _, key := range []string{"best_selling_products", "sales_by_branch", "sales_by_category"} {
		items := r[key].([]any)
		if len(items) != 1 {
			t.Fatal(key, items)
		}
		row := items[0].(map[string]any)
		if row["quantity_milli"] != float64(0) || row["share_bps"] != float64(0) {
			t.Fatal(row)
		}
	}
}

func TestDashboardSalesBreakdownsReconcileAndRespectBranchScope(t *testing.T) {
	f := newOperationalFixture(t)
	create := func(path string, body any) map[string]any {
		t.Helper()
		status, result := f.call("POST", path, body, "")
		if status >= 300 {
			t.Fatalf("%s: %d %+v", path, status, result)
		}
		return result
	}
	category := create("/product-categories", map[string]any{"name": "Demo beverages"})["id"].(string)
	if status, result := f.call("PATCH", "/products/"+f.product+"/metadata", map[string]any{"category_id": category}, ""); status != 200 {
		t.Fatal(status, result)
	}
	otherProduct := create("/products", map[string]any{"sku": "OTHER", "name": "Uncategorized demo"})["id"].(string)
	otherBranch := create("/branches", map[string]any{"code": "OTHER", "name": "Other branch"})["id"].(string)
	create("/sales/import", map[string]any{"source": "Breakdown", "rows": []any{
		map[string]any{"source_id": "breakdown-1", "branch_id": f.branch, "product_id": f.product, "date": "2026-10-24", "quantity_milli": 6000},
		map[string]any{"source_id": "breakdown-2", "branch_id": f.branch, "product_id": otherProduct, "date": "2026-10-24", "quantity_milli": 4000},
		map[string]any{"source_id": "breakdown-3", "branch_id": otherBranch, "product_id": otherProduct, "date": "2026-10-24", "quantity_milli": 10000},
	}})
	foreign := newOperationalFixture(t)
	if status, result := foreign.call("POST", "/sales/import", map[string]any{"source": "Foreign sales", "rows": []any{map[string]any{"source_id": "foreign-breakdown", "branch_id": foreign.branch, "product_id": foreign.product, "date": "2026-10-24", "quantity_milli": 999000}}}, ""); status != 200 {
		t.Fatal(status, result)
	}
	check := func(total float64, branchCount int, topID string, topQuantity, topShare float64) {
		t.Helper()
		status, result := f.call("GET", "/dashboard", nil, "")
		if status != 200 {
			t.Fatal(status, result)
		}
		if result["sales_total_milli"] != total {
			t.Fatal(result)
		}
		for _, key := range []string{"best_selling_products", "sales_by_branch", "sales_by_category"} {
			items, ok := result[key].([]any)
			if !ok || len(items) == 0 {
				t.Fatalf("missing %s: %+v", key, result)
			}
			var sum float64
			for _, item := range items {
				sum += item.(map[string]any)["quantity_milli"].(float64)
			}
			if sum != total {
				t.Fatalf("%s sum %v != %v", key, sum, total)
			}
		}
		branches := result["sales_by_branch"].([]any)
		if len(branches) != branchCount {
			t.Fatal(branches)
		}
		top := result["best_selling_products"].([]any)[0].(map[string]any)
		if top["product_id"] != topID || top["quantity_milli"] != topQuantity || top["share_bps"] != topShare {
			t.Fatal(top)
		}
		categories := result["sales_by_category"].([]any)
		if len(categories) != 2 {
			t.Fatal(categories)
		}
		for _, item := range categories {
			row := item.(map[string]any)
			if row["category_id"] == nil && row["name"] != nil {
				t.Fatal(row)
			}
		}
	}
	check(20000, 2, otherProduct, 14000, 7000)
	if _, err := f.pool.Exec(context.Background(), "UPDATE memberships SET branch_ids=ARRAY[$2::uuid] WHERE organization_id=$1 AND subject='inventory-count-test-owner'", f.org, f.branch); err != nil {
		t.Fatal(err)
	}
	check(10000, 1, f.product, 6000, 6000)
}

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
