package application

import (
	"context"
	"fmt"
	"testing"
	"time"
)

func insertPlanningForecast(t *testing.T, fixture operationalFixture, branch string, demand int64) {
	t.Helper()
	points := []forecastPoint{}
	for day := 0; day < 7; day++ {
		points = append(points, forecastPoint{time.Now().UTC().AddDate(0, 0, day).Format("2006-01-02"), demand})
	}
	_, err := fixture.pool.Exec(context.Background(), "INSERT INTO forecast_runs(organization_id,branch_id,product_id,result) VALUES($1,$2,$3,$4)", fixture.org, branch, fixture.product, jsonBytes(forecastResult{Model: "test-only planning fixture", Version: "fixture-v1", Points: points}))
	if err != nil {
		t.Fatal(err)
	}
}

func TestRecommendationsRespectExistingIncomingAndRankTimedTransfer(t *testing.T) {
	fixture := newOperationalFixture(t)
	status, result := fixture.call("POST", "/inventory/adjustments", map[string]any{"location_id": fixture.location, "product_id": fixture.product, "quantity_milli": -9000, "reason": "Demand fixture"}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	insertPlanningForecast(t, fixture, fixture.branch, 1000)
	create := func(path string, body any) string {
		status, result := fixture.call("POST", path, body, "")
		if status >= 300 {
			t.Fatal(path, status, result)
		}
		return result["id"].(string)
	}
	supplier := create("/suppliers", map[string]any{"name": "Slow supplier", "lead_time_days": 10})
	status, result = fixture.call("POST", "/supplier-products", map[string]any{"supplier_id": supplier, "product_id": fixture.product, "unit_cost_minor": 100, "moq_milli": 1000, "pack_milli": 1000}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	sourceBranch := create("/branches", map[string]any{"code": "SOURCE", "name": "Surplus branch"})
	sourceLocation := create("/locations", map[string]any{"branch_id": sourceBranch, "name": "Source warehouse", "kind": "warehouse"})
	status, result = fixture.call("POST", "/inventory/adjustments", map[string]any{"location_id": sourceLocation, "product_id": fixture.product, "quantity_milli": 20000, "reason": "Source inventory"}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	insertPlanningForecast(t, fixture, sourceBranch, 1000)
	status, result = fixture.call("POST", "/transfer-policies", map[string]any{"source_branch_id": sourceBranch, "destination_branch_id": fixture.branch, "lead_time_days": 1, "cost_minor": 200}, "")
	if status != 200 {
		t.Fatalf("transfer policy: %d %+v", status, result)
	}
	path := "/recommendations?branch_id=" + fixture.branch + "&product_id=" + fixture.product
	status, result = fixture.call("GET", path, nil, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	groups := result["items"].([]any)
	if len(groups) != 1 {
		t.Fatalf("expected one ranked product plan group: %+v", groups)
	}
	plans := groups[0].(map[string]any)["plans"].([]any)
	if len(plans) < 2 {
		t.Fatalf("missing alternatives: %+v", plans)
	}
	first := plans[0].(map[string]any)
	if first["name"] != "transfer" || first["timing_feasible"] != true || first["source_location_id"] != sourceLocation || first["cost_minor"] != float64(200) {
		t.Fatalf("incorrect ranking: %+v", first)
	}
	supplierFound := false
	for _, value := range plans {
		plan := value.(map[string]any)
		if plan["name"] == "supplier_purchase" {
			supplierFound = true
			if plan["timing_feasible"] != false {
				t.Fatal("late supplier incorrectly feasible", plan)
			}
		}
	}
	if !supplierFound {
		t.Fatal("supplier alternative omitted")
	}
	_, err := fixture.pool.Exec(context.Background(), `INSERT INTO purchase_orders(organization_id,supplier_id,location_id,status,total_minor,currency,supplier_name,lead_time_days,expected_date,created_by) VALUES($1,$2,$3,'released',1000,'THB','Fixture supplier',0,$4,'inventory-count-test-owner')`, fixture.org, supplier, fixture.location, time.Now().UTC().Format("2006-01-02"))
	if err != nil {
		t.Fatal(err)
	}
	_, err = fixture.pool.Exec(context.Background(), `INSERT INTO purchase_order_items(organization_id,purchase_order_id,product_id,quantity_milli,unit_cost_minor) SELECT organization_id,id,$2,10000,100 FROM purchase_orders WHERE organization_id=$1 AND status='released'`, fixture.org, fixture.product)
	if err != nil {
		t.Fatal(err)
	}
	status, result = fixture.call("GET", path, nil, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	if len(result["items"].([]any)) != 0 {
		t.Fatalf("incoming purchase ignored, duplicate recommendation: %s", fmt.Sprint(result))
	}
}
