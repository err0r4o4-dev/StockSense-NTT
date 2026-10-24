package application

import (
	"context"
	"reflect"
	"strings"
	"testing"
	"time"
)

func supplierUpdateInput(name string, lead int, previousName string, previousLead int) map[string]any {
	return map[string]any{"name": name, "lead_time_days": lead, "expected_name": previousName, "expected_lead_time_days": previousLead}
}

func TestSupplierMaintenanceSnapshotsAndConcurrency(t *testing.T) {
	fixture := newOperationalFixture(t)
	supplier := metadataCreate(t, fixture, "/suppliers", map[string]any{"name": "Original farm", "lead_time_days": 2})["id"].(string)
	metadataCreate(t, fixture, "/supplier-products", supplierTermsInput(supplier, fixture.product))
	order := metadataCreate(t, fixture, "/purchase-orders", map[string]any{"supplier_id": supplier, "location_id": fixture.location, "expected_date": time.Now().UTC().AddDate(0, 0, 5).Format("2006-01-02"), "items": []map[string]any{{"product_id": fixture.product, "quantity_milli": 2000}}})
	path := "/suppliers/" + supplier
	status, before := fixture.call("GET", path, nil, "")
	if status != 200 || before["name"] != "Original farm" || before["lead_time_days"] != float64(2) {
		t.Fatalf("supplier detail: %d %+v", status, before)
	}
	input := supplierUpdateInput(" Revised farm ", 4, "Original farm", 2)
	status, updated := fixture.call("PATCH", path, input, "supplier-update-replay")
	if status != 200 || updated["name"] != "Revised farm" || updated["lead_time_days"] != float64(4) {
		t.Fatalf("supplier update: %d %+v", status, updated)
	}
	status, replay := fixture.call("PATCH", path, input, "supplier-update-replay")
	if status != 200 || !reflect.DeepEqual(updated, replay) {
		t.Fatalf("supplier replay: %d %+v", status, replay)
	}
	status, stale := fixture.call("PATCH", path, supplierUpdateInput("Stale farm", 1, "Original farm", 2), "")
	if status != 409 {
		t.Fatalf("stale supplier update accepted: %d %+v", status, stale)
	}
	var name string
	var lead, audit, outbox int
	if err := fixture.pool.QueryRow(context.Background(), "SELECT supplier_name,lead_time_days FROM purchase_orders WHERE organization_id=$1 AND id=$2", fixture.org, order["id"]).Scan(&name, &lead); err != nil {
		t.Fatal(err)
	}
	if name != "Original farm" || lead != 2 {
		t.Fatalf("saved order snapshot changed: %s/%d", name, lead)
	}
	if err := fixture.pool.QueryRow(context.Background(), "SELECT (SELECT count(*) FROM audit_events WHERE organization_id=$1 AND action=$2),(SELECT count(*) FROM outbox_events WHERE organization_id=$1 AND event_type=$2)", fixture.org, "PATCH /api/v1"+path).Scan(&audit, &outbox); err != nil {
		t.Fatal(err)
	}
	if audit != 1 || outbox != 1 {
		t.Fatalf("supplier replay or stale request produced extra evidence: %d/%d", audit, outbox)
	}
	newOrder := metadataCreate(t, fixture, "/purchase-orders", map[string]any{"supplier_id": supplier, "location_id": fixture.location, "expected_date": time.Now().UTC().AddDate(0, 0, 7).Format("2006-01-02"), "items": []map[string]any{{"product_id": fixture.product, "quantity_milli": 2000}}})
	if newOrder["supplier_name"] != "Revised farm" || newOrder["lead_time_days"] != float64(4) {
		t.Fatalf("new order ignored updated supplier: %+v", newOrder)
	}
}

func TestSupplierMaintenanceValidationAndTenantAuthority(t *testing.T) {
	fixture := newOperationalFixture(t)
	foreign := newOperationalFixture(t)
	supplier := metadataCreate(t, fixture, "/suppliers", map[string]any{"name": "Farm", "lead_time_days": 2})["id"].(string)
	foreignSupplier := metadataCreate(t, foreign, "/suppliers", map[string]any{"name": "Foreign farm", "lead_time_days": 2})["id"].(string)
	for _, input := range []map[string]any{
		{}, {"name": "Farm", "lead_time_days": 2},
		supplierUpdateInput(" ", 2, "Farm", 2), supplierUpdateInput(strings.Repeat("a", 201), 2, "Farm", 2),
		supplierUpdateInput("Farm", -1, "Farm", 2), supplierUpdateInput("Farm", 366, "Farm", 2),
		{"name": "Farm", "lead_time_days": nil, "expected_name": "Farm", "expected_lead_time_days": 2},
		{"name": "Farm", "lead_time_days": 1.5, "expected_name": "Farm", "expected_lead_time_days": 2},
	} {
		status, result := fixture.call("PATCH", "/suppliers/"+supplier, input, "")
		if status != 422 {
			t.Fatalf("invalid supplier input: %d %+v", status, result)
		}
	}
	for _, method := range []string{"GET", "PATCH"} {
		status, result := fixture.call(method, "/suppliers/"+foreignSupplier, supplierUpdateInput("Changed", 0, "Foreign farm", 2), "")
		if status != 404 {
			t.Fatalf("foreign supplier access: %s %d %+v", method, status, result)
		}
	}
	for _, role := range []string{"viewer", "inventory_operator", "branch_manager"} {
		if _, err := fixture.pool.Exec(context.Background(), "UPDATE memberships SET role=$2 WHERE organization_id=$1", fixture.org, role); err != nil {
			t.Fatal(err)
		}
		status, result := fixture.call("PATCH", "/suppliers/"+supplier, supplierUpdateInput("Changed", 0, "Farm", 2), "")
		if status != 403 {
			t.Fatalf("role %s updated supplier: %d %+v", role, status, result)
		}
	}
	if _, err := fixture.pool.Exec(context.Background(), "UPDATE memberships SET role='purchasing_manager' WHERE organization_id=$1", fixture.org); err != nil {
		t.Fatal(err)
	}
	status, result := fixture.call("PATCH", "/suppliers/"+supplier, supplierUpdateInput("Managed farm", 0, "Farm", 2), "")
	if status != 200 || result["lead_time_days"] != float64(0) {
		t.Fatalf("manager or explicit zero lead rejected: %d %+v", status, result)
	}
}

func TestSupplierMaintenanceSerializesCompetingSnapshots(t *testing.T) {
	fixture := newOperationalFixture(t)
	supplier := metadataCreate(t, fixture, "/suppliers", map[string]any{"name": "Concurrent farm", "lead_time_days": 2})["id"].(string)
	start := make(chan struct{})
	results := make(chan int, 2)
	for _, name := range []string{"First farm", "Second farm"} {
		go func(name string) {
			<-start
			status, _ := fixture.call("PATCH", "/suppliers/"+supplier, supplierUpdateInput(name, 3, "Concurrent farm", 2), "supplier-race-"+name)
			results <- status
		}(name)
	}
	close(start)
	statuses := map[int]int{}
	for range 2 {
		statuses[<-results]++
	}
	if statuses[200] != 1 || statuses[409] != 1 {
		t.Fatalf("competing supplier snapshots did not serialize: %+v", statuses)
	}
}
