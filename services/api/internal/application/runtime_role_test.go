package application

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestRuntimeRoleCompletesOperationalWorkflow(t *testing.T) {
	databaseURL := os.Getenv("STOCKSENSE_TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("STOCKSENSE_TEST_DATABASE_URL is required for restricted runtime-role integration")
	}
	ctx := context.Background()
	adminPool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(adminPool.Close)

	role := fmt.Sprintf("stocksense_runtime_test_%d", time.Now().UnixNano())
	if _, err = adminPool.Exec(ctx, "CREATE ROLE "+role+" NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := adminPool.Exec(ctx, "DROP OWNED BY "+role); err != nil {
			t.Errorf("drop runtime test role ownership: %v", err)
		}
		if _, err := adminPool.Exec(ctx, "DROP ROLE "+role); err != nil {
			t.Errorf("drop runtime test role: %v", err)
		}
	})
	if _, err = adminPool.Exec(ctx, "GRANT "+role+" TO CURRENT_USER"); err != nil {
		t.Fatal(err)
	}
	if _, err = adminPool.Exec(ctx, "GRANT UPDATE, DELETE ON approval_decisions, audit_events, outbox_events, inventory_movements TO "+role); err != nil {
		t.Fatal(err)
	}
	if _, err = adminPool.Exec(ctx, "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO "+role); err != nil {
		t.Fatal(err)
	}
	grantRuntimeTestPrivileges(t, ctx, adminPool, role)

	config, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	config.AfterConnect = func(ctx context.Context, conn *pgx.Conn) error {
		_, err := conn.Exec(ctx, "SET ROLE "+role)
		return err
	}
	runtimePool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(runtimePool.Close)

	actor := "runtime-workflow-" + role
	handler := New(runtimePool, "", "", func(context.Context) string { return actor }).Handler()
	organization := ""
	send := func(method, path string, body any) map[string]any {
		t.Helper()
		request := httptest.NewRequest(method, "/api/v1"+path, bytes.NewReader(jsonBytes(body)))
		request.Header.Set("X-Organization-ID", organization)
		request.Header.Set("Idempotency-Key", fmt.Sprintf("runtime-%d", time.Now().UnixNano()))
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		var result map[string]any
		if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
			t.Fatalf("%s returned invalid JSON: %v", path, err)
		}
		if response.Code >= 300 {
			t.Fatalf("%s returned %d: %+v", path, response.Code, result)
		}
		return result
	}
	call := func(path string, body any) map[string]any { return send("POST", path, body) }

	organization = call("/organizations", map[string]any{"name": "Restricted runtime workflow"})["id"].(string)
	branch := call("/branches", map[string]any{"name": "Runtime branch", "code": "RUNTIME"})["id"].(string)
	sourceBranch := call("/branches", map[string]any{"name": "Runtime source", "code": "RUNTIME-SOURCE"})["id"].(string)
	call("/transfer-policies", map[string]any{"source_branch_id": sourceBranch, "destination_branch_id": branch, "lead_time_days": 1, "cost_minor": 100})
	location := call("/locations", map[string]any{"branch_id": branch, "name": "Runtime backroom", "kind": "backroom"})["id"].(string)
	shelf := call("/locations", map[string]any{"branch_id": branch, "name": "Runtime shelf", "kind": "shelf"})["id"].(string)
	product := call("/products", map[string]any{"sku": "RUNTIME-SKU", "name": "Runtime product"})["id"].(string)
	call("/inventory/adjustments", map[string]any{"location_id": location, "product_id": product, "quantity_milli": 5000, "reason": "Opening stock"})
	count := call("/inventory/counts", map[string]any{"location_id": location, "reason": "Restricted count", "items": []any{map[string]any{"product_id": product, "counted_milli": 3000}}})["id"].(string)
	call("/inventory/counts/"+count+"/apply", map[string]any{})
	replenishment := call("/replenishments", map[string]any{"source_location_id": location, "destination_location_id": shelf, "items": []any{map[string]any{"product_id": product, "quantity_milli": 1000}}})["id"].(string)
	call("/replenishments/"+replenishment+"/confirm", map[string]any{})
	category := call("/product-categories", map[string]any{"name": "Runtime category"})["id"].(string)
	send("PATCH", "/products/"+product+"/metadata", map[string]any{"category_id": category})
	call("/product-barcodes", map[string]any{"product_id": product, "barcode": "RUNTIME-BARCODE"})
	call("/product-units", map[string]any{"product_id": product, "name": "Case", "conversion_milli": 12000})
	supplier := call("/suppliers", map[string]any{"name": "Runtime supplier", "lead_time_days": 1})["id"].(string)
	call("/supplier-products", map[string]any{"supplier_id": supplier, "product_id": product, "unit_cost_minor": 100, "moq_milli": 1000, "pack_milli": 1000})
	order := map[string]any{"supplier_id": supplier, "location_id": location, "expected_date": time.Now().UTC().AddDate(0, 0, 2).Format("2006-01-02"), "items": []item{{Product: product, Quantity: 2000}}}
	orderID := call("/purchase-orders", order)["id"].(string)
	order["version"] = 1
	order["items"] = []item{{Product: product, Quantity: 1000}}
	send("PATCH", "/purchase-orders/"+orderID, order)
	call("/approval-policies", map[string]any{"name": "Runtime approval", "min_amount_minor": 0, "approver_role": "organization_admin", "allow_self_approval": true})
	call("/purchase-orders/"+orderID+"/submit", map[string]any{})
	call("/purchase-orders/"+orderID+"/approve", map[string]any{"version": 2, "step_index": 0})
	call("/purchase-orders/"+orderID+"/release", map[string]any{})
	for _, table := range []string{"inventory_movements", "approval_decisions", "audit_events", "outbox_events"} {
		for _, operation := range []string{"UPDATE", "DELETE"} {
			statement := "DELETE FROM " + table + " WHERE false"
			if operation == "UPDATE" {
				statement = "UPDATE " + table + " SET organization_id=organization_id WHERE false"
			}
			if _, err := runtimePool.Exec(ctx, statement); err == nil || !strings.Contains(err.Error(), "permission denied") {
				t.Errorf("append-only %s allowed %s: %v", table, operation, err)
			}
		}
	}
	future, err := adminPool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer future.Rollback(ctx)
	futureTable := pgx.Identifier{"runtime_future_" + role}.Sanitize()
	if _, err := future.Exec(ctx, "CREATE TABLE "+futureTable+" (id integer)"); err != nil {
		t.Fatal(err)
	}
	for _, operation := range []string{"SELECT", "INSERT", "UPDATE", "DELETE"} {
		var permitted bool
		if err := future.QueryRow(ctx, "SELECT has_table_privilege($1,$2,$3)", role, futureTable, operation).Scan(&permitted); err != nil {
			t.Fatal(err)
		}
		if permitted {
			t.Errorf("new table implicitly grants %s to runtime role", operation)
		}
	}

	var hand int64
	if err := adminPool.QueryRow(ctx, "SELECT on_hand_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", organization, location, product).Scan(&hand); err != nil {
		t.Fatal(err)
	}
	if hand != 2000 {
		t.Fatalf("count and replenishment did not reconcile through restricted runtime role: got %d want 2000", hand)
	}
}

func grantRuntimeTestPrivileges(t *testing.T, ctx context.Context, pool *pgxpool.Pool, role string) {
	t.Helper()
	script, err := os.ReadFile("../../../../infra/local/runtime-role.sql")
	if err != nil {
		t.Fatal(err)
	}
	_, grants, found := strings.Cut(string(script), "GRANT USAGE ON SCHEMA public")
	if !found {
		t.Fatal("runtime role script has no grants section")
	}
	grants = "GRANT USAGE ON SCHEMA public" + grants
	grants = strings.ReplaceAll(grants, "stocksense_runtime", pgx.Identifier{role}.Sanitize())
	grants = strings.ReplaceAll(grants, `:"migration_role"`, "CURRENT_USER")
	if _, err := pool.Exec(ctx, grants); err != nil {
		t.Fatal(err)
	}
}
