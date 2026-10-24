package application

import (
	"context"
	"testing"
)

func TestConstrainedSimulationValidatesSupplierTermsWithoutChangingStock(t *testing.T) {
	fixture := newOperationalFixture(t)
	insertPlanningForecast(t, fixture, fixture.branch, 1000)
	status, result := fixture.call("POST", "/suppliers", map[string]any{"name": "Simulation supplier", "lead_time_days": 2}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	supplier := result["id"].(string)
	status, result = fixture.call("POST", "/supplier-products", map[string]any{"supplier_id": supplier, "product_id": fixture.product, "unit_cost_minor": 100, "moq_milli": 2000, "pack_milli": 1000}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	body := map[string]any{"branch_id": fixture.branch, "product_id": fixture.product, "transfer_milli": 0, "purchase_milli": 1500, "arrival_day": 2, "supplier_id": supplier}
	status, result = fixture.call("POST", "/simulations", body, "")
	if status != 422 {
		t.Fatalf("invalid supplier constraints accepted %d %+v", status, result)
	}
	body["purchase_milli"] = 2000
	status, result = fixture.call("POST", "/simulations", body, "")
	if status != 200 {
		t.Fatalf("validated scenario rejected %d %+v", status, result)
	}
	outcome := result["result"].(map[string]any)
	if outcome["constraints_validated"] != true || outcome["cost_minor"] != float64(200) || outcome["baseline_projection"] == nil {
		t.Fatalf("constraint/cost/baseline metadata missing: %+v", outcome)
	}
	if outcome["timing_policy_validated"] != true || outcome["timing_feasible"] != true {
		t.Fatalf("configured timing not validated: %+v", outcome)
	}
	body["arrival_day"] = 0
	status, result = fixture.call("POST", "/simulations", body, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	outcome = result["result"].(map[string]any)
	if outcome["constraints_validated"] != false || outcome["timing_policy_validated"] != true || outcome["timing_feasible"] != false {
		t.Fatalf("impossible configured arrival labeled validated: %+v", outcome)
	}
	var hand, ledger, orders int64
	err := fixture.pool.QueryRow(context.Background(), `SELECT on_hand_milli,(SELECT sum(quantity_milli) FROM inventory_movements WHERE organization_id=$1),(SELECT count(*) FROM purchase_orders WHERE organization_id=$1) FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3`, fixture.org, fixture.location, fixture.product).Scan(&hand, &ledger, &orders)
	if err != nil {
		t.Fatal(err)
	}
	if hand != 10000 || ledger != 10000 || orders != 0 {
		t.Fatalf("scenario mutated operations: %d/%d/%d", hand, ledger, orders)
	}
}
