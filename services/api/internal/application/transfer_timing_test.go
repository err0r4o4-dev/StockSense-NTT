package application

import (
	"testing"
	"time"
)

func TestRiskCountsOnlyDispatchedTransferArrivalsAndPartialRemainder(t *testing.T) {
	fixture := newOperationalFixture(t)
	configureTransferApproval(t, fixture)
	insertPlanningForecast(t, fixture, fixture.branch, 1000)
	create := func(path string, body any) string {
		status, result := fixture.call("POST", path, body, "")
		if status >= 300 {
			t.Fatal(path, status, result)
		}
		return result["id"].(string)
	}
	sourceBranch := create("/branches", map[string]any{"code": "TRANSIT", "name": "Transfer source"})
	source := create("/locations", map[string]any{"branch_id": sourceBranch, "name": "Warehouse", "kind": "warehouse"})
	status, result := fixture.call("POST", "/inventory/adjustments", map[string]any{"location_id": source, "product_id": fixture.product, "quantity_milli": 5000, "reason": "Transfer source stock"}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	transfer := create("/transfers", map[string]any{"source_location_id": source, "destination_location_id": fixture.location, "expected_date": time.Now().UTC().AddDate(0, 0, 1).Format("2006-01-02"), "items": []item{{Product: fixture.product, Quantity: 4000}}})
	riskPath := "/risks?branch_id=" + fixture.branch + "&product_id=" + fixture.product
	getRisk := func() map[string]any {
		status, result := fixture.call("GET", riskPath, nil, "")
		if status != 200 {
			t.Fatal(status, result)
		}
		return result["items"].([]any)[0].(map[string]any)
	}
	if len(getRisk()["arrivals"].([]any)) != 0 {
		t.Fatal("undispatched stock treated as incoming")
	}
	approveSecurityTransfer(t, fixture, transfer)
	status, result = fixture.call("POST", "/transfers/"+transfer+"/dispatch", map[string]any{}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	arrivals := getRisk()["arrivals"].([]any)
	if len(arrivals) != 1 || arrivals[0].(map[string]any)["day"] != float64(1) || arrivals[0].(map[string]any)["quantity_milli"] != float64(4000) {
		t.Fatal("dated transfer excluded from projection", arrivals)
	}
	status, result = fixture.call("POST", "/transfers/"+transfer+"/receive", map[string]any{"items": []item{{Product: fixture.product, Quantity: 1000}}}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	risk := getRisk()
	arrivals = risk["arrivals"].([]any)
	if risk["on_hand_milli"] != float64(11000) || arrivals[0].(map[string]any)["quantity_milli"] != float64(3000) {
		t.Fatalf("partial receipt double-counted: %+v", risk)
	}
}
