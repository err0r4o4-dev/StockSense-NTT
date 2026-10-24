package application

import (
	"context"
	"testing"
	"time"
)

func TestTransferPolicyMatchesBranchesCategoriesAndDestinationRisk(t *testing.T) {
	create := func(t *testing.T, fixture operationalFixture, path string, body any) string {
		t.Helper()
		status, result := fixture.call("POST", path, body, "")
		if status != 200 {
			t.Fatalf("POST %s: %d %+v", path, status, result)
		}
		return result["id"].(string)
	}
	createTransfer := func(t *testing.T, fixture operationalFixture, source, destination string) map[string]any {
		t.Helper()
		status, result := fixture.call("POST", "/transfers", map[string]any{
			"source_location_id":      source,
			"destination_location_id": destination,
			"items":                   []item{{Product: fixture.product, Quantity: 1000}},
		}, "")
		if status != 200 {
			t.Fatalf("create transfer: %d %+v", status, result)
		}
		return result
	}
	createLocations := func(t *testing.T, fixture operationalFixture) (string, string, string, string) {
		t.Helper()
		sourceBranch := create(t, fixture, "/branches", map[string]any{"code": "MATCH-S", "name": "Matching source"})
		destinationBranch := create(t, fixture, "/branches", map[string]any{"code": "MATCH-D", "name": "Matching destination"})
		source := create(t, fixture, "/locations", map[string]any{"branch_id": sourceBranch, "name": "Matching source warehouse", "kind": "warehouse"})
		destination := create(t, fixture, "/locations", map[string]any{"branch_id": destinationBranch, "name": "Matching destination warehouse", "kind": "warehouse"})
		status, result := fixture.call("POST", "/inventory/adjustments", map[string]any{"location_id": source, "product_id": fixture.product, "quantity_milli": 10000, "reason": "Matching stock"}, "")
		if status != 200 {
			t.Fatalf("stock source: %d %+v", status, result)
		}
		return sourceBranch, destinationBranch, source, destination
	}
	createPolicy := func(t *testing.T, fixture operationalFixture, values map[string]any) string {
		t.Helper()
		values["min_amount_minor"] = 0
		values["approver_role"] = "organization_admin"
		values["allow_self_approval"] = true
		return create(t, fixture, "/approval-policies", values)
	}

	t.Run("source branch", func(t *testing.T) {
		fixture := newOperationalFixture(t)
		priceTransferProduct(t, fixture, fixture.product, 100)
		sourceBranch, _, source, destination := createLocations(t, fixture)
		policy := createPolicy(t, fixture, map[string]any{"name": "Source branch transfer", "branch_id": sourceBranch})
		if result := createTransfer(t, fixture, source, destination); result["approval_policy_id"] != policy {
			t.Fatalf("source policy was not selected: %+v", result)
		}
	})

	t.Run("destination branch", func(t *testing.T) {
		fixture := newOperationalFixture(t)
		priceTransferProduct(t, fixture, fixture.product, 100)
		_, destinationBranch, source, destination := createLocations(t, fixture)
		policy := createPolicy(t, fixture, map[string]any{"name": "Destination branch transfer", "branch_id": destinationBranch})
		if result := createTransfer(t, fixture, source, destination); result["approval_policy_id"] != policy {
			t.Fatalf("destination policy was not selected: %+v", result)
		}
	})

	t.Run("unrelated branch does not match", func(t *testing.T) {
		fixture := newOperationalFixture(t)
		priceTransferProduct(t, fixture, fixture.product, 100)
		_, _, source, destination := createLocations(t, fixture)
		otherBranch := create(t, fixture, "/branches", map[string]any{"code": "MATCH-X", "name": "Unrelated branch"})
		createPolicy(t, fixture, map[string]any{"name": "Unrelated branch transfer", "branch_id": otherBranch})
		status, result := fixture.call("POST", "/transfers", map[string]any{"source_location_id": source, "destination_location_id": destination, "items": []item{{Product: fixture.product, Quantity: 1000}}}, "")
		if status != 409 {
			t.Fatalf("unrelated branch policy matched: %d %+v", status, result)
		}
	})

	t.Run("product category", func(t *testing.T) {
		fixture := newOperationalFixture(t)
		priceTransferProduct(t, fixture, fixture.product, 100)
		category := create(t, fixture, "/product-categories", map[string]any{"name": "Transfer category"})
		status, result := fixture.call("PATCH", "/products/"+fixture.product+"/metadata", map[string]any{"category_id": category}, "")
		if status != 200 {
			t.Fatalf("set product category: %d %+v", status, result)
		}
		policy := createPolicy(t, fixture, map[string]any{"name": "Category transfer", "category_id": category})
		if result := createTransfer(t, fixture, fixture.location, fixture.shelf); result["approval_policy_id"] != policy {
			t.Fatalf("category policy was not selected: %+v", result)
		}
	})

	t.Run("other product category does not match", func(t *testing.T) {
		fixture := newOperationalFixture(t)
		priceTransferProduct(t, fixture, fixture.product, 100)
		category := create(t, fixture, "/product-categories", map[string]any{"name": "Other transfer category"})
		createPolicy(t, fixture, map[string]any{"name": "Other category transfer", "category_id": category})
		status, result := fixture.call("POST", "/transfers", map[string]any{"source_location_id": fixture.location, "destination_location_id": fixture.shelf, "items": []item{{Product: fixture.product, Quantity: 1000}}}, "")
		if status != 409 {
			t.Fatalf("other category policy matched: %d %+v", status, result)
		}
	})

	t.Run("critical destination risk", func(t *testing.T) {
		fixture := newOperationalFixture(t)
		priceTransferProduct(t, fixture, fixture.product, 100)
		if _, err := fixture.pool.Exec(context.Background(), "UPDATE products SET safety_stock_milli=10000 WHERE organization_id=$1 AND id=$2", fixture.org, fixture.product); err != nil {
			t.Fatal(err)
		}
		today := time.Now().UTC().Truncate(24 * time.Hour)
		points := make([]map[string]any, 0, 7)
		for day := 0; day < 7; day++ {
			points = append(points, map[string]any{"date": today.AddDate(0, 0, day).Format("2006-01-02"), "quantity_milli": 5000})
		}
		forecast := map[string]any{"model": "chronological_testing", "model_version": "1.0", "points": points}
		if _, err := fixture.pool.Exec(context.Background(), "INSERT INTO forecast_runs(organization_id,branch_id,product_id,result) VALUES($1,$2,$3,$4)", fixture.org, fixture.branch, fixture.product, jsonBytes(forecast)); err != nil {
			t.Fatal(err)
		}
		policy := createPolicy(t, fixture, map[string]any{"name": "Critical destination transfer", "risk_level": "critical"})
		if result := createTransfer(t, fixture, fixture.location, fixture.shelf); result["approval_policy_id"] != policy {
			t.Fatalf("critical-risk policy was not selected: %+v", result)
		}
	})

	t.Run("critical policy does not match healthy destination", func(t *testing.T) {
		fixture := newOperationalFixture(t)
		priceTransferProduct(t, fixture, fixture.product, 100)
		createPolicy(t, fixture, map[string]any{"name": "Critical-only destination transfer", "risk_level": "critical"})
		status, result := fixture.call("POST", "/transfers", map[string]any{"source_location_id": fixture.location, "destination_location_id": fixture.shelf, "items": []item{{Product: fixture.product, Quantity: 1000}}}, "")
		if status != 409 {
			t.Fatalf("critical policy matched healthy destination: %d %+v", status, result)
		}
	})
}
