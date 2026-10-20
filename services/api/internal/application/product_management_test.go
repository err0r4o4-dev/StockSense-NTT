package application

import (
	"bytes"
	"context"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"
)

func productUpdateInput(sku, name string, safety int64) map[string]any {
	return map[string]any{"sku": sku, "name": name, "safety_stock_milli": safety, "expected_sku": "COUNT-ITEM", "expected_name": "Count item", "expected_safety_stock_milli": 0}
}

func productHistory(t *testing.T, fixture operationalFixture) string {
	t.Helper()
	var snapshot string
	err := fixture.pool.QueryRow(context.Background(), `SELECT jsonb_build_object(
'balances',(SELECT jsonb_agg(to_jsonb(history) ORDER BY location_id,product_id) FROM inventory_balances history WHERE organization_id=$1),
'movements',(SELECT jsonb_agg(to_jsonb(history) ORDER BY id) FROM inventory_movements history WHERE organization_id=$1),
'sales',(SELECT jsonb_agg(to_jsonb(history) ORDER BY source_id) FROM sales_records history WHERE organization_id=$1),
'orders',(SELECT jsonb_agg(to_jsonb(history) ORDER BY id) FROM purchase_orders history WHERE organization_id=$1),
'items',(SELECT jsonb_agg(to_jsonb(history) ORDER BY purchase_order_id,product_id) FROM purchase_order_items history WHERE organization_id=$1),
'terms',(SELECT jsonb_agg(to_jsonb(history) ORDER BY supplier_id,product_id) FROM supplier_products history WHERE organization_id=$1),
'barcodes',(SELECT jsonb_agg(to_jsonb(history) ORDER BY id) FROM product_barcodes history WHERE organization_id=$1),
'units',(SELECT jsonb_agg(to_jsonb(history) ORDER BY id) FROM product_units history WHERE organization_id=$1))::text`, fixture.org).Scan(&snapshot)
	if err != nil {
		t.Fatal(err)
	}
	return snapshot
}

func TestProductMaintenancePreservesIdentityHistoryAndReplay(t *testing.T) {
	fixture := newOperationalFixture(t)
	category := metadataCreate(t, fixture, "/product-categories", map[string]any{"name": "Pantry"})["id"]
	if status, result := fixture.call("PATCH", "/products/"+fixture.product+"/metadata", map[string]any{"category_id": category}, ""); status != 200 {
		t.Fatalf("prepare product category: %d %+v", status, result)
	}
	metadataCreate(t, fixture, "/product-barcodes", map[string]any{"product_id": fixture.product, "barcode": "000123456"})
	metadataCreate(t, fixture, "/product-units", map[string]any{"product_id": fixture.product, "name": "carton", "conversion_milli": 12000})
	supplier := metadataCreate(t, fixture, "/suppliers", map[string]any{"name": "History farm", "lead_time_days": 1})["id"].(string)
	metadataCreate(t, fixture, "/supplier-products", supplierTermsInput(supplier, fixture.product))
	metadataCreate(t, fixture, "/purchase-orders", map[string]any{"supplier_id": supplier, "location_id": fixture.location, "expected_date": time.Now().UTC().AddDate(0, 0, 3).Format("2006-01-02"), "items": []map[string]any{{"product_id": fixture.product, "quantity_milli": 2000}}})
	metadataCreate(t, fixture, "/sales/import", map[string]any{"source": "product history fixture", "rows": []map[string]any{{"source_id": "product-history-sale", "branch_id": fixture.branch, "product_id": fixture.product, "date": time.Now().UTC().AddDate(0, 0, -1).Format("2006-01-02"), "quantity_milli": 1000}}})
	before := productHistory(t, fixture)
	path := "/products/" + fixture.product
	status, original := fixture.call("GET", path, nil, "")
	if status != 200 || original["sku"] != "COUNT-ITEM" {
		t.Fatalf("product read: %d %+v", status, original)
	}
	input := productUpdateInput(" NEW-ITEM ", " Updated item ", 2500)
	status, saved := fixture.call("PATCH", path, input, "product-maintenance-replay")
	if status != 200 || saved["id"] != fixture.product || saved["sku"] != "NEW-ITEM" || saved["name"] != "Updated item" || saved["safety_stock_milli"] != float64(2500) || saved["unit"] != "unit" || saved["category_id"] != category {
		t.Fatalf("product save: %d %+v", status, saved)
	}
	status, replay := fixture.call("PATCH", path, input, "product-maintenance-replay")
	if status != 200 || !reflect.DeepEqual(saved, replay) {
		t.Fatalf("product replay: %d %+v", status, replay)
	}
	if after := productHistory(t, fixture); after != before {
		t.Fatal("product maintenance rewrote operational history, metadata or purchasing terms")
	}
	input["name"] = "Another item"
	status, result := fixture.call("PATCH", path, input, "product-maintenance-replay")
	if status != 409 {
		t.Fatalf("changed replay accepted: %d %+v", status, result)
	}
	status, result = fixture.call("PATCH", path, input, "")
	if status != 409 {
		t.Fatalf("stale product snapshot accepted: %d %+v", status, result)
	}
	var audit, outbox int
	if err := fixture.pool.QueryRow(context.Background(), "SELECT (SELECT count(*) FROM audit_events WHERE organization_id=$1 AND action=$2),(SELECT count(*) FROM outbox_events WHERE organization_id=$1 AND event_type=$2)", fixture.org, "PATCH /api/v1"+path).Scan(&audit, &outbox); err != nil || audit != 1 || outbox != 1 {
		t.Fatalf("product replay/stale mutation evidence: %d/%d %v", audit, outbox, err)
	}
	status, list := fixture.call("GET", "/products?search=NEW-ITEM", nil, "")
	if status != 200 || len(list["items"].([]any)) != 1 {
		t.Fatalf("updated SKU not searchable: %d %+v", status, list)
	}
	status, list = fixture.call("GET", "/products?search=COUNT-ITEM", nil, "")
	if status != 200 || len(list["items"].([]any)) != 0 {
		t.Fatalf("old SKU still matched current catalog: %d %+v", status, list)
	}
}

func TestProductMaintenanceValidationAndTenantRoles(t *testing.T) {
	fixture := newOperationalFixture(t)
	foreign := newOperationalFixture(t)
	path := "/products/" + fixture.product
	for _, input := range []map[string]any{
		{}, {"sku": "NEW", "name": "New", "safety_stock_milli": 0},
		productUpdateInput(" ", "Name", 0), productUpdateInput("NEW", " ", 0),
		productUpdateInput(strings.Repeat("a", 81), "Name", 0), productUpdateInput("NEW", strings.Repeat("a", 201), 0),
		productUpdateInput("NEW", "Name", -1), productUpdateInput("NEW", "Name", 1000000000001),
	} {
		status, result := fixture.call("PATCH", path, input, "")
		if status != 422 {
			t.Fatalf("invalid product input: %d %+v", status, result)
		}
	}
	for _, value := range []any{nil, 1.5, "1000"} {
		input := productUpdateInput("NEW", "Name", 0)
		input["safety_stock_milli"] = value
		status, result := fixture.call("PATCH", path, input, "")
		if status != 422 {
			t.Fatalf("noninteger product safety: %d %+v", status, result)
		}
	}
	input := productUpdateInput("NEW", "Name", 0)
	input["unit"] = "carton"
	status, result := fixture.call("PATCH", path, input, "")
	if status != 422 {
		t.Fatalf("base unit reinterpretation accepted: %d %+v", status, result)
	}
	metadataCreate(t, fixture, "/products", map[string]any{"sku": "TAKEN", "name": "Already exists"})
	status, result = fixture.call("PATCH", path, productUpdateInput("TAKEN", "Name", 0), "")
	if status != 409 {
		t.Fatalf("duplicate tenant SKU accepted: %d %+v", status, result)
	}
	for _, method := range []string{"GET", "PATCH"} {
		status, result := fixture.call(method, "/products/"+foreign.product, productUpdateInput("NEW", "Name", 0), "")
		if status != 404 {
			t.Fatalf("foreign product %s: %d %+v", method, status, result)
		}
	}
	for _, role := range []string{"viewer", "inventory_operator", "branch_manager"} {
		if _, err := fixture.pool.Exec(context.Background(), "UPDATE memberships SET role=$2 WHERE organization_id=$1", fixture.org, role); err != nil {
			t.Fatal(err)
		}
		status, result := fixture.call("PATCH", path, productUpdateInput("NEW", "Name", 0), "")
		if status != 403 {
			t.Fatalf("role %s product update: %d %+v", role, status, result)
		}
		status, result = fixture.call("GET", path, nil, "")
		if status != 200 || result["sku"] != "COUNT-ITEM" {
			t.Fatalf("role %s product read: %d %+v", role, status, result)
		}
	}
	if _, err := fixture.pool.Exec(context.Background(), "UPDATE memberships SET role='purchasing_manager' WHERE organization_id=$1", fixture.org); err != nil {
		t.Fatal(err)
	}
	status, result = fixture.call("PATCH", path, productUpdateInput("MANAGED", "Managed item", 0), "")
	if status != 200 || result["safety_stock_milli"] != float64(0) {
		t.Fatalf("manager or explicit zero safety rejected: %d %+v", status, result)
	}
}

func TestProductMaintenanceSerializesCompetingSnapshots(t *testing.T) {
	fixture := newOperationalFixture(t)
	start := make(chan struct{})
	results := make(chan int, 2)
	handler := New(fixture.pool, "", "", func(context.Context) string { return "inventory-count-test-owner" }).Handler()
	for _, name := range []string{"First item", "Second item"} {
		go func(name string) {
			<-start
			request := httptest.NewRequest("PATCH", "/api/v1/products/"+fixture.product, bytes.NewReader(jsonBytes(productUpdateInput("NEW", name, 1000))))
			request.Header.Set("X-Organization-ID", fixture.org)
			request.Header.Set("Idempotency-Key", "competing-product-"+name)
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, request)
			results <- response.Code
		}(name)
	}
	close(start)
	statuses := map[int]int{}
	for range 2 {
		statuses[<-results]++
	}
	if statuses[200] != 1 || statuses[409] != 1 {
		t.Fatalf("product edits failed to serialize: %+v", statuses)
	}
}

func TestProductMaintenanceSafetyStockChangesCurrentPlanning(t *testing.T) {
	fixture := newOperationalFixture(t)
	insertPlanningForecast(t, fixture, fixture.branch, 1000)
	supplier := metadataCreate(t, fixture, "/suppliers", map[string]any{"name": "Safety supplier", "lead_time_days": 1})["id"].(string)
	metadataCreate(t, fixture, "/supplier-products", supplierTermsInput(supplier, fixture.product))
	path := "/recommendations?branch_id=" + fixture.branch + "&product_id=" + fixture.product
	status, before := fixture.call("GET", path, nil, "")
	if status != 200 || len(before["items"].([]any)) != 0 {
		t.Fatalf("unexpected initial recommendations: %d %+v", status, before)
	}
	status, saved := fixture.call("PATCH", "/products/"+fixture.product, productUpdateInput("COUNT-ITEM", "Count item", 5000), "")
	if status != 200 {
		t.Fatalf("safety stock update: %d %+v", status, saved)
	}
	status, after := fixture.call("GET", path, nil, "")
	if status != 200 || len(after["items"].([]any)) != 1 {
		t.Fatalf("current planning ignored new safety stock: %d %+v", status, after)
	}
	var onHand int64
	if err := fixture.pool.QueryRow(context.Background(), "SELECT on_hand_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", fixture.org, fixture.location, fixture.product).Scan(&onHand); err != nil || onHand != 10000 {
		t.Fatalf("safety policy changed stock: %d %v", onHand, err)
	}
}
