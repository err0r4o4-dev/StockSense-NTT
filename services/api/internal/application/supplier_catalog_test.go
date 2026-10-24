package application

import (
	"context"
	"fmt"
	"reflect"
	"testing"
	"time"
)

func supplierTermsInput(supplier, product string) map[string]any {
	return map[string]any{"supplier_id": supplier, "product_id": product, "unit_cost_minor": 125, "moq_milli": 2000, "pack_milli": 1000}
}

func TestSupplierCatalogFiltersPagesAndTenantReferences(t *testing.T) {
	fixture := newOperationalFixture(t)
	supplier := metadataCreate(t, fixture, "/suppliers", map[string]any{"name": "Catalog supplier", "lead_time_days": 2})["id"].(string)
	otherSupplier := metadataCreate(t, fixture, "/suppliers", map[string]any{"name": "Other catalog supplier", "lead_time_days": 1})["id"].(string)
	products := []string{fixture.product}
	for index := 0; index < 3; index++ {
		products = append(products, metadataCreate(t, fixture, "/products", map[string]any{"sku": fmt.Sprintf("TERM-%d", index), "name": "Catalog item"})["id"].(string))
	}
	for _, product := range products {
		metadataCreate(t, fixture, "/supplier-products", supplierTermsInput(supplier, product))
	}
	metadataCreate(t, fixture, "/supplier-products", supplierTermsInput(otherSupplier, fixture.product))
	path := "/supplier-products?supplier_id=" + supplier
	status, first := fixture.call("GET", path+"&limit=2", nil, "")
	if status != 200 || len(first["items"].([]any)) != 2 || first["next_offset"] != float64(2) {
		t.Fatalf("first catalog page: %d %+v", status, first)
	}
	status, second := fixture.call("GET", path+"&limit=2&offset=2", nil, "")
	if status != 200 || len(second["items"].([]any)) != 2 || second["next_offset"] != nil {
		t.Fatalf("second catalog page: %d %+v", status, second)
	}
	seen := map[string]bool{}
	for _, page := range []map[string]any{first, second} {
		for _, value := range page["items"].([]any) {
			row := value.(map[string]any)
			product := row["product_id"].(string)
			if row["supplier_id"] != supplier || row["id"] != product || row["supplier_name"] != "Catalog supplier" || seen[product] {
				t.Fatalf("leaked, unidentified or repeated catalog row: %+v", row)
			}
			seen[product] = true
		}
	}
	status, filtered := fixture.call("GET", path+"&product_id="+fixture.product, nil, "")
	if status != 200 || len(filtered["items"].([]any)) != 1 {
		t.Fatalf("combined supplier/product filter: %d %+v", status, filtered)
	}
	for _, query := range []string{"supplier_id=invalid", "supplier_id=", "supplier_id=" + supplier + "&supplier_id=" + otherSupplier, "product_id=" + fixture.product + "&product_id=" + fixture.product} {
		status, result := fixture.call("GET", "/supplier-products?"+query, nil, "")
		if status != 422 {
			t.Fatalf("invalid catalog filter: %d %+v", status, result)
		}
	}
	foreign := newOperationalFixture(t)
	foreignSupplier := metadataCreate(t, foreign, "/suppliers", map[string]any{"name": "Private supplier"})["id"].(string)
	for _, query := range []string{"supplier_id=" + foreignSupplier, "product_id=" + foreign.product} {
		status, result := fixture.call("GET", "/supplier-products?"+query, nil, "")
		if status != 404 {
			t.Fatalf("foreign catalog filter exposed: %d %+v", status, result)
		}
	}
	for _, input := range []map[string]any{supplierTermsInput(foreignSupplier, fixture.product), supplierTermsInput(supplier, foreign.product)} {
		status, result := fixture.call("POST", "/supplier-products", input, "")
		if status != 404 {
			t.Fatalf("foreign catalog mutation: %d %+v", status, result)
		}
	}
}

func TestSupplierCatalogRequiresExactBoundedTerms(t *testing.T) {
	fixture := newOperationalFixture(t)
	supplier := metadataCreate(t, fixture, "/suppliers", map[string]any{"name": "Catalog bounds"})["id"].(string)
	for _, field := range []string{"unit_cost_minor", "moq_milli", "pack_milli"} {
		t.Run("missing_"+field, func(t *testing.T) {
			input := supplierTermsInput(supplier, fixture.product)
			delete(input, field)
			status, result := fixture.call("POST", "/supplier-products", input, "")
			if status != 422 {
				t.Fatalf("missing %s: %d %+v", field, status, result)
			}
		})
	}
	for _, example := range []struct {
		field string
		value any
	}{
		{"unit_cost_minor", -1}, {"unit_cost_minor", 1000000001}, {"unit_cost_minor", 1.25},
		{"moq_milli", 0}, {"moq_milli", 1000000000001}, {"pack_milli", 0}, {"pack_milli", 1000000000001},
	} {
		input := supplierTermsInput(supplier, fixture.product)
		input[example.field] = example.value
		status, result := fixture.call("POST", "/supplier-products", input, "")
		if status != 422 {
			t.Fatalf("invalid %s=%v: %d %+v", example.field, example.value, status, result)
		}
	}
	var persisted, audit, outbox int
	if err := fixture.pool.QueryRow(context.Background(), "SELECT (SELECT count(*) FROM supplier_products WHERE organization_id=$1),(SELECT count(*) FROM audit_events WHERE organization_id=$1 AND action='POST /api/v1/supplier-products'),(SELECT count(*) FROM outbox_events WHERE organization_id=$1 AND event_type='POST /api/v1/supplier-products')", fixture.org).Scan(&persisted, &audit, &outbox); err != nil {
		t.Fatal(err)
	}
	if persisted != 0 || audit != 0 || outbox != 0 {
		t.Fatalf("invalid terms left partial evidence: %d/%d/%d", persisted, audit, outbox)
	}
	input := supplierTermsInput(supplier, fixture.product)
	input["unit_cost_minor"] = 0
	metadataCreate(t, fixture, "/supplier-products", input)
}

func TestSupplierCatalogReplayRolesAndPriceSnapshots(t *testing.T) {
	fixture := newOperationalFixture(t)
	supplier := metadataCreate(t, fixture, "/suppliers", map[string]any{"name": "Priced supplier"})["id"].(string)
	input := supplierTermsInput(supplier, fixture.product)
	status, saved := fixture.call("POST", "/supplier-products", input, "supplier-terms-replay")
	if status != 200 {
		t.Fatal(status, saved)
	}
	status, replayed := fixture.call("POST", "/supplier-products", input, "supplier-terms-replay")
	if status != 200 || !reflect.DeepEqual(saved, replayed) {
		t.Fatalf("catalog replay: %d %+v", status, replayed)
	}
	var persisted, audit, outbox int
	if err := fixture.pool.QueryRow(context.Background(), "SELECT (SELECT count(*) FROM supplier_products WHERE organization_id=$1),(SELECT count(*) FROM audit_events WHERE organization_id=$1 AND action='POST /api/v1/supplier-products'),(SELECT count(*) FROM outbox_events WHERE organization_id=$1 AND event_type='POST /api/v1/supplier-products')", fixture.org).Scan(&persisted, &audit, &outbox); err != nil {
		t.Fatal(err)
	}
	if persisted != 1 || audit != 1 || outbox != 1 {
		t.Fatalf("replay duplicated terms/audit/outbox: %d/%d/%d", persisted, audit, outbox)
	}
	order := metadataCreate(t, fixture, "/purchase-orders", map[string]any{"supplier_id": supplier, "location_id": fixture.location, "expected_date": time.Now().UTC().AddDate(0, 0, 3).Format("2006-01-02"), "items": []map[string]any{{"product_id": fixture.product, "quantity_milli": 2000}}})
	if order["total_minor"] != float64(250) {
		t.Fatal("order did not use saved terms", order)
	}
	for _, role := range []string{"viewer", "inventory_operator", "branch_manager", "purchasing_manager"} {
		actor := "supplier-catalog-" + role
		_, err := fixture.pool.Exec(context.Background(), "INSERT INTO users(subject) VALUES($1) ON CONFLICT DO NOTHING", actor)
		if err == nil {
			_, err = fixture.pool.Exec(context.Background(), "INSERT INTO memberships(organization_id,subject,role) VALUES($1,$2,$3)", fixture.org, actor, role)
		}
		if err != nil {
			t.Fatal(err)
		}
		status, result := fixtureCallAs(t, fixture, actor, "/supplier-products", input)
		if role == "purchasing_manager" && status != 200 || role != "purchasing_manager" && status != 403 {
			t.Fatalf("%s catalog authorization: %d %+v", role, status, result)
		}
	}
	input["unit_cost_minor"] = 175
	status, changedReplay := fixture.call("POST", "/supplier-products", input, "supplier-terms-replay")
	if status != 409 {
		t.Fatalf("changed replay: %d %+v", status, changedReplay)
	}
	metadataCreate(t, fixture, "/supplier-products", input)
	var savedCost, savedTotal int64
	if err := fixture.pool.QueryRow(context.Background(), "SELECT i.unit_cost_minor,p.total_minor FROM purchase_order_items i JOIN purchase_orders p ON p.organization_id=i.organization_id AND p.id=i.purchase_order_id WHERE i.organization_id=$1 AND i.purchase_order_id=$2", fixture.org, order["id"]).Scan(&savedCost, &savedTotal); err != nil {
		t.Fatal(err)
	}
	if savedCost != 125 || savedTotal != 250 {
		t.Fatalf("catalog update silently repriced existing order: %d/%d", savedCost, savedTotal)
	}
	var stock int64
	if err := fixture.pool.QueryRow(context.Background(), "SELECT on_hand_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", fixture.org, fixture.location, fixture.product).Scan(&stock); err != nil || stock != 10000 {
		t.Fatal("catalog terms changed stock", stock, err)
	}
}
