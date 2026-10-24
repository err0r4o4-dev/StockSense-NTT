package application

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

func TestApprovalPolicyCategoryConditions(t *testing.T) {
	fixture := policyLifecycleFixture(t)

	// 1. Validation: non-existent category should return 422
	status, errResult := fixture.call("POST", "/approval-policies", map[string]any{
		"name":                "Bad category policy",
		"approver_role":       "organization_admin",
		"category_id":         "00000000-0000-0000-0000-000000000099",
		"allow_self_approval": true,
	}, "")
	if status != 422 {
		t.Fatalf("expected 422 for non-existent category, got %d %+v", status, errResult)
	}

	// 2. Validation: invalid risk level should return 422
	status, errResult = fixture.call("POST", "/approval-policies", map[string]any{
		"name":                "Bad risk policy",
		"approver_role":       "organization_admin",
		"risk_level":          "extreme",
		"allow_self_approval": true,
	}, "")
	if status != 422 {
		t.Fatalf("expected 422 for invalid risk level, got %d %+v", status, errResult)
	}

	// Create two categories
	status, catA := fixture.call("POST", "/product-categories", map[string]any{"name": "Beverages"}, "")
	if status != 200 {
		t.Fatalf("create category A: %d %+v", status, catA)
	}
	catAID := catA["id"].(string)

	status, catB := fixture.call("POST", "/product-categories", map[string]any{"name": "Bakery"}, "")
	if status != 200 {
		t.Fatalf("create category B: %d %+v", status, catB)
	}
	catBID := catB["id"].(string)

	// Create product A in Category A
	status, prodA := fixture.call("POST", "/products", map[string]any{"sku": "BEV-001", "name": "Soda", "unit": "bottle", "safety_stock_milli": 0}, "")
	if status != 200 {
		t.Fatalf("create product A: %d %+v", status, prodA)
	}
	prodAID := prodA["id"].(string)
	statusMetaA, metaA := fixture.call("PATCH", fmt.Sprintf("/products/%s/metadata", prodAID), map[string]any{"category_id": catAID}, "")
	if statusMetaA != 200 {
		t.Fatalf("patch metadata A: %d %+v", statusMetaA, metaA)
	}

	// Create product B in Category B
	status, prodB := fixture.call("POST", "/products", map[string]any{"sku": "BAK-001", "name": "Bread", "unit": "loaf", "safety_stock_milli": 0}, "")
	if status != 200 {
		t.Fatalf("create product B: %d %+v", status, prodB)
	}
	prodBID := prodB["id"].(string)
	fixture.call("PATCH", fmt.Sprintf("/products/%s/metadata", prodBID), map[string]any{"category_id": catBID}, "")

	// Setup supplier & supplier-products
	status, supp := fixture.call("POST", "/suppliers", map[string]any{"name": "Global Foods", "lead_time_days": 1}, "")
	suppID := supp["id"].(string)
	fixture.call("POST", "/supplier-products", map[string]any{"supplier_id": suppID, "product_id": prodAID, "unit_cost_minor": 50, "moq_milli": 1000, "pack_milli": 1000}, "")
	fixture.call("POST", "/supplier-products", map[string]any{"supplier_id": suppID, "product_id": prodBID, "unit_cost_minor": 50, "moq_milli": 1000, "pack_milli": 1000}, "")

	// Create generic policy: org-wide, no category, steps: organization_admin
	status, genPolicy := fixture.call("POST", "/approval-policies", map[string]any{
		"name":                "Generic Policy",
		"min_amount_minor":    0,
		"approver_role":       "organization_admin",
		"allow_self_approval": true,
	}, "")
	if status != 200 || genPolicy["category_id"] != nil || genPolicy["risk_level"] != nil {
		t.Fatalf("create generic policy: %d %+v", status, genPolicy)
	}

	// Create Category A policy: category A, steps: branch_manager
	status, catAPolicy := fixture.call("POST", "/approval-policies", map[string]any{
		"name":                "Beverages Policy",
		"min_amount_minor":    0,
		"category_id":         catAID,
		"approver_role":       "branch_manager",
		"allow_self_approval": true,
	}, "")
	if status != 200 || catAPolicy["category_id"] != catAID {
		t.Fatalf("create category A policy: %d %+v", status, catAPolicy)
	}

	// Order with Product A (Beverages) -> should match Category A policy (branch_manager)
	expectedDate := time.Now().Add(48 * time.Hour).UTC().Format("2006-01-02")
	status, orderA := fixture.call("POST", "/purchase-orders", map[string]any{
		"supplier_id":   suppID,
		"location_id":   fixture.location,
		"expected_date": expectedDate,
		"items":         []any{map[string]any{"product_id": prodAID, "quantity_milli": 1000}},
	}, "")
	if status != 200 {
		t.Fatalf("create order A: %d %+v", status, orderA)
	}
	orderAID := orderA["id"].(string)

	status, submittedA := fixture.call("POST", fmt.Sprintf("/purchase-orders/%s/submit", orderAID), map[string]any{}, "")
	if status != 200 {
		t.Fatalf("submit order A: %d %+v", status, submittedA)
	}
	if submittedA["approver_role"] != "branch_manager" {
		t.Fatalf("order A should match category policy (branch_manager), got %v", submittedA["approver_role"])
	}

	// Order with Product B (Bakery) -> should match Generic policy (organization_admin)
	status, orderB := fixture.call("POST", "/purchase-orders", map[string]any{
		"supplier_id":   suppID,
		"location_id":   fixture.location,
		"expected_date": expectedDate,
		"items":         []any{map[string]any{"product_id": prodBID, "quantity_milli": 1000}},
	}, "")
	if status != 200 {
		t.Fatalf("create order B: %d %+v", status, orderB)
	}
	orderBID := orderB["id"].(string)

	status, submittedB := fixture.call("POST", fmt.Sprintf("/purchase-orders/%s/submit", orderBID), map[string]any{}, "")
	if status != 200 {
		t.Fatalf("submit order B: %d %+v", status, submittedB)
	}
	if submittedB["approver_role"] != "organization_admin" {
		t.Fatalf("order B should match generic policy (organization_admin), got %v", submittedB["approver_role"])
	}

	// Test PATCH /approval-policies/{id} to update category
	status, editedCatA := fixture.call("PATCH", fmt.Sprintf("/approval-policies/%s", catAPolicy["id"]), map[string]any{
		"name":                "Updated Beverages Policy",
		"min_amount_minor":    0,
		"category_id":         catBID, // re-target to Bakery
		"approver_role":       "purchasing_manager",
		"allow_self_approval": true,
		"version":             catAPolicy["version"],
	}, "")
	if status != 200 || editedCatA["category_id"] != catBID || editedCatA["version"] != float64(2) {
		t.Fatalf("edit category policy: %d %+v", status, editedCatA)
	}
}

func TestApprovalConditionsDowngradeGuard(t *testing.T) {
	fixture := policyLifecycleFixture(t)

	// Create a category
	status, cat := fixture.call("POST", "/product-categories", map[string]any{"name": "Dairy"}, "")
	if status != 200 {
		t.Fatalf("create category: %d %+v", status, cat)
	}
	catID := cat["id"].(string)

	// Create policy with category condition
	status, policy := fixture.call("POST", "/approval-policies", map[string]any{
		"name":                "Conditioned Policy",
		"category_id":         catID,
		"approver_role":       "organization_admin",
		"allow_self_approval": true,
	}, "")
	if status != 200 {
		t.Fatalf("create policy: %d %+v", status, policy)
	}

	downMigration, err := os.ReadFile("../../migrations/000011_approval_conditions.down.sql")
	if err != nil {
		t.Fatalf("read down migration: %v", err)
	}

	// Attempting downgrade with configured conditions must fail closed with SQLSTATE 55000
	_, err = fixture.pool.Exec(context.Background(), string(downMigration))
	if err == nil {
		t.Fatal("expected downgrade to fail when condition exists, but it succeeded")
	}
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "55000" {
		t.Fatalf("expected SQLSTATE 55000 from downgrade guard, got %v", err)
	}

	// Clear conditions and retry downgrade -> must succeed
	_, err = fixture.pool.Exec(context.Background(), "UPDATE approval_policies SET category_id=NULL, risk_level=NULL")
	if err != nil {
		t.Fatalf("clear policy conditions: %v", err)
	}
	_, err = fixture.pool.Exec(context.Background(), string(downMigration))
	if err != nil {
		t.Fatalf("expected downgrade to succeed after clearing conditions: %v", err)
	}
}
func TestApprovalPolicyRiskConditions(t *testing.T) {
	fixture := policyLifecycleFixture(t)

	// Create products
	status, prodCrit := fixture.call("POST", "/products", map[string]any{"sku": "CRIT-001", "name": "Critical Product", "unit": "unit", "safety_stock_milli": 10000}, "")
	if status != 200 {
		t.Fatalf("create critical product: %d %+v", status, prodCrit)
	}
	critID := prodCrit["id"].(string)

	status, prodHealthy := fixture.call("POST", "/products", map[string]any{"sku": "HLTH-001", "name": "Healthy Product", "unit": "unit", "safety_stock_milli": 0}, "")
	if status != 200 {
		t.Fatalf("create healthy product: %d %+v", status, prodHealthy)
	}
	hlthID := prodHealthy["id"].(string)

	// Setup supplier & supplier-products
	status, supp := fixture.call("POST", "/suppliers", map[string]any{"name": "Risk Supplier", "lead_time_days": 1}, "")
	suppID := supp["id"].(string)
	fixture.call("POST", "/supplier-products", map[string]any{"supplier_id": suppID, "product_id": critID, "unit_cost_minor": 100, "moq_milli": 1000, "pack_milli": 1000}, "")
	fixture.call("POST", "/supplier-products", map[string]any{"supplier_id": suppID, "product_id": hlthID, "unit_cost_minor": 100, "moq_milli": 1000, "pack_milli": 1000}, "")

	// Seed forecast run for Critical product: demand of 5000/day, on-hand is 0, safety is 10000 -> critical deficit
	today := time.Now().UTC().Truncate(24 * time.Hour)
	points := []map[string]any{}
	for i := 0; i < 7; i++ {
		points = append(points, map[string]any{
			"date":           today.AddDate(0, 0, i).Format("2006-01-02"),
			"quantity_milli": 5000,
		})
	}
	forecastResult := map[string]any{
		"model":         "chronological_testing",
		"model_version": "1.0",
		"points":        points,
	}
	_, err := fixture.pool.Exec(context.Background(), "INSERT INTO forecast_runs(organization_id,branch_id,product_id,result) VALUES($1,$2,$3,$4)", fixture.org, fixture.branch, critID, jsonBytes(forecastResult))
	if err != nil {
		t.Fatalf("seed critical forecast: %v", err)
	}

	// Create generic policy: org-wide, no risk condition, role: branch_manager
	status, genPolicy := fixture.call("POST", "/approval-policies", map[string]any{
		"name":                "Routine Purchases",
		"min_amount_minor":    0,
		"approver_role":       "branch_manager",
		"allow_self_approval": true,
	}, "")
	if status != 200 {
		t.Fatalf("create generic policy: %d %+v", status, genPolicy)
	}

	// Create critical risk policy: risk_level='critical', role: organization_admin
	status, critPolicy := fixture.call("POST", "/approval-policies", map[string]any{
		"name":                "Critical Stockout Policy",
		"min_amount_minor":    0,
		"risk_level":          "critical",
		"approver_role":       "organization_admin",
		"allow_self_approval": true,
	}, "")
	if status != 200 || critPolicy["risk_level"] != "critical" {
		t.Fatalf("create critical policy: %d %+v", status, critPolicy)
	}

	expectedDate := time.Now().Add(48 * time.Hour).UTC().Format("2006-01-02")

	// Order with critical product -> should match Critical Stockout Policy (organization_admin)
	status, orderCrit := fixture.call("POST", "/purchase-orders", map[string]any{
		"supplier_id":   suppID,
		"location_id":   fixture.location,
		"expected_date": expectedDate,
		"items":         []any{map[string]any{"product_id": critID, "quantity_milli": 1000}},
	}, "")
	if status != 200 {
		t.Fatalf("create critical order: %d %+v", status, orderCrit)
	}
	orderCritID := orderCrit["id"].(string)

	status, submittedCrit := fixture.call("POST", fmt.Sprintf("/purchase-orders/%s/submit", orderCritID), map[string]any{}, "")
	if status != 200 {
		t.Fatalf("submit critical order: %d %+v", status, submittedCrit)
	}
	if submittedCrit["approver_role"] != "organization_admin" {
		t.Fatalf("critical order should match critical risk policy (organization_admin), got %v", submittedCrit["approver_role"])
	}

	// Order with healthy product -> should match Routine Purchases (branch_manager)
	status, orderHlth := fixture.call("POST", "/purchase-orders", map[string]any{
		"supplier_id":   suppID,
		"location_id":   fixture.location,
		"expected_date": expectedDate,
		"items":         []any{map[string]any{"product_id": hlthID, "quantity_milli": 1000}},
	}, "")
	if status != 200 {
		t.Fatalf("create healthy order: %d %+v", status, orderHlth)
	}
	orderHlthID := orderHlth["id"].(string)

	status, submittedHlth := fixture.call("POST", fmt.Sprintf("/purchase-orders/%s/submit", orderHlthID), map[string]any{}, "")
	if status != 200 {
		t.Fatalf("submit healthy order: %d %+v", status, submittedHlth)
	}
	if submittedHlth["approver_role"] != "branch_manager" {
		t.Fatalf("healthy order should match routine policy (branch_manager), got %v", submittedHlth["approver_role"])
	}

	// Test PATCH /approval-policies/{id} to update risk_level
	status, editedCrit := fixture.call("PATCH", fmt.Sprintf("/approval-policies/%s", critPolicy["id"]), map[string]any{
		"name":                "Elevated Stockout Policy",
		"min_amount_minor":    0,
		"risk_level":          "warning",
		"approver_role":       "purchasing_manager",
		"allow_self_approval": true,
		"version":             critPolicy["version"],
	}, "")
	if status != 200 || editedCrit["risk_level"] != "warning" || editedCrit["version"] != float64(2) {
		t.Fatalf("edit risk policy: %d %+v", status, editedCrit)
	}
}
