package application

import (
	"context"
	"sort"
	"testing"
)

func TestInventoryBalancePagesPreserveBranchScopeAndUniqueOrdering(t *testing.T) {
	fixture := newOperationalFixture(t)
	otherTenant := newOperationalFixture(t)
	expectedLocations := []string{fixture.location}
	for index := 0; index < 22; index++ {
		status, result := fixture.call("POST", "/locations", map[string]any{"branch_id": fixture.branch, "name": "Backroom", "kind": "backroom"}, "")
		if status != 200 {
			t.Fatal(status, result)
		}
		location := result["id"].(string)
		expectedLocations = append(expectedLocations, location)
		status, result = fixture.call("POST", "/inventory/adjustments", map[string]any{"location_id": location, "product_id": fixture.product, "quantity_milli": 1250, "reason": "Duplicate-name pagination fixture"}, "")
		if status != 200 {
			t.Fatal(status, result)
		}
	}
	status, branch := fixture.call("POST", "/branches", map[string]any{"name": "Outside scope", "code": "OUTSIDE"}, "")
	if status != 200 {
		t.Fatal(status, branch)
	}
	status, location := fixture.call("POST", "/locations", map[string]any{"branch_id": branch["id"], "name": "Backroom", "kind": "backroom"}, "")
	if status != 200 {
		t.Fatal(status, location)
	}
	status, result := fixture.call("POST", "/inventory/adjustments", map[string]any{"location_id": location["id"], "product_id": fixture.product, "quantity_milli": 5000, "reason": "Outside branch fixture"}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	_, err := fixture.pool.Exec(context.Background(), "UPDATE memberships SET role='branch_manager',branch_ids=ARRAY[$2::uuid] WHERE organization_id=$1 AND subject='inventory-count-test-owner'", fixture.org, fixture.branch)
	if err != nil {
		t.Fatal(err)
	}
	sort.Strings(expectedLocations)
	actualLocations := make([]string, 0, len(expectedLocations))
	for _, page := range []struct {
		path string
		take int
		rows int
	}{{"/inventory?limit=21&offset=0", 20, 21}, {"/inventory?limit=21&offset=20", 3, 3}} {
		status, result = fixture.call("GET", page.path, nil, "")
		if status != 200 {
			t.Fatal(status, result)
		}
		items, ok := result["items"].([]any)
		if !ok || len(items) != page.rows {
			t.Fatalf("invalid balance page: %+v", result)
		}
		for index, raw := range items {
			item := raw.(map[string]any)
			if item["organization_id"] != fixture.org || item["organization_id"] == otherTenant.org || item["branch_id"] != fixture.branch || item["product_id"] != fixture.product {
				t.Fatalf("balance scope leaked: %+v", item)
			}
			if item["available_milli"] != item["on_hand_milli"] || item["reserved_milli"] != float64(0) {
				t.Fatalf("server availability incorrect for unreserved fixture: %+v", item)
			}
			if index < page.take {
				actualLocations = append(actualLocations, item["location_id"].(string))
			}
		}
	}
	if len(actualLocations) != len(expectedLocations) {
		t.Fatalf("balance page length: %d != %d", len(actualLocations), len(expectedLocations))
	}
	for index, expected := range expectedLocations {
		if actualLocations[index] != expected {
			t.Fatalf("duplicate-name balance order at %d: %s != %s", index, actualLocations[index], expected)
		}
	}
}
