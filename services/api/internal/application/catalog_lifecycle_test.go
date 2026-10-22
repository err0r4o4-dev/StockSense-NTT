package application

import (
	"context"
	"net/http/httptest"
	"reflect"
	"testing"
)

func TestCatalogLifecycleRoutesRequireAuthentication(t *testing.T) {
	handler := New(nil, "", "", func(context.Context) string { return "" }).Handler()
	for _, path := range []string{
		"/api/v1/products/00000000-0000-4000-8000-000000000001/archive",
		"/api/v1/products/00000000-0000-4000-8000-000000000001/restore",
		"/api/v1/suppliers/00000000-0000-4000-8000-000000000001/archive",
		"/api/v1/suppliers/00000000-0000-4000-8000-000000000001/restore",
	} {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest("POST", path, nil))
		if response.Code != 401 {
			t.Fatalf("%s: expected 401, got %d", path, response.Code)
		}
	}
}

func TestCatalogLifecycleStatusParser(t *testing.T) {
	for _, test := range []struct {
		query, want string
		invalid     bool
	}{
		{"", catalogStatusActive, false},
		{"status=active", catalogStatusActive, false},
		{"status=archived", catalogStatusArchived, false},
		{"status=all", catalogStatusAll, false},
		{"status=", "", true},
		{"status=active&status=all", "", true},
		{"status=unknown", "", true},
		{"status=%FF", "", true},
	} {
		got, err := parseCatalogStatus(httptest.NewRequest("GET", "/api/v1/products?"+test.query, nil))
		if (err != nil) != test.invalid || got != test.want {
			t.Errorf("query %q: status=%q err=%v", test.query, got, err)
		}
	}
}

func TestCatalogLifecycleArchiveRestoreReplayAndFilteredHistory(t *testing.T) {
	fixture := newOperationalFixture(t)
	productPath := "/products/" + fixture.product
	supplier := metadataCreate(t, fixture, "/suppliers", map[string]any{"name": "Lifecycle supplier", "lead_time_days": 2})["id"].(string)

	status, archived := fixture.call("POST", productPath+"/archive", map[string]any{"expected_version": 1}, "catalog-archive-once")
	if status != 200 || archived["id"] != fixture.product || archived["organization_id"] != fixture.org || archived["archived_at"] == nil || archived["lifecycle_version"] != float64(2) {
		t.Fatalf("archive: %d %+v", status, archived)
	}
	status, replay := fixture.call("POST", productPath+"/archive", map[string]any{"expected_version": 1}, "catalog-archive-once")
	if status != 200 || !reflect.DeepEqual(archived, replay) {
		t.Fatalf("archive replay: %d %+v", status, replay)
	}

	status, active := fixture.call("GET", "/products?limit=20", nil, "")
	if status != 200 || len(active["items"].([]any)) != 0 {
		t.Fatalf("default active directory exposed archived product: %d %+v", status, active)
	}
	status, historical := fixture.call("GET", "/products?status=archived&limit=20", nil, "")
	if status != 200 || len(historical["items"].([]any)) != 1 || historical["items"].([]any)[0].(map[string]any)["id"] != fixture.product {
		t.Fatalf("archived directory: %d %+v", status, historical)
	}
	status, result := fixture.call("POST", "/forecasts", map[string]any{"branch_id": fixture.branch, "product_id": fixture.product}, "catalog-archived-forecast")
	if status != 404 {
		t.Fatalf("forecast creation accepted archived product: %d %+v", status, result)
	}
	status, detail := fixture.call("GET", productPath, nil, "")
	if status != 200 || detail["id"] != fixture.product || detail["archived_at"] == nil {
		t.Fatalf("archived detail: %d %+v", status, detail)
	}

	status, restored := fixture.call("POST", productPath+"/restore", map[string]any{"expected_version": 2}, "catalog-restore-once")
	if status != 200 || restored["id"] != fixture.product || restored["archived_at"] != nil || restored["lifecycle_version"] != float64(3) {
		t.Fatalf("restore: %d %+v", status, restored)
	}
	status, replay = fixture.call("POST", productPath+"/restore", map[string]any{"expected_version": 2}, "catalog-restore-once")
	if status != 200 || !reflect.DeepEqual(restored, replay) {
		t.Fatalf("restore replay: %d %+v", status, replay)
	}
	status, result = fixture.call("POST", productPath+"/archive", map[string]any{"expected_version": 1}, "catalog-stale-version")
	if status != 409 {
		t.Fatalf("stale lifecycle transition accepted: %d %+v", status, result)
	}
	status, result = fixture.call("POST", productPath+"/archive", map[string]any{"expected_version": 3}, "catalog-archive-again")
	if status != 200 {
		t.Fatalf("second archive: %d %+v", status, result)
	}
	status, result = fixture.call("POST", productPath+"/archive", map[string]any{"expected_version": 4}, "catalog-duplicate-target")
	if status != 409 {
		t.Fatalf("duplicate archive accepted: %d %+v", status, result)
	}
	supplierPath := "/suppliers/" + supplier
	status, result = fixture.call("POST", supplierPath+"/archive", map[string]any{"expected_version": 1}, "supplier-archive-once")
	if status != 200 || result["archived_at"] == nil || result["lifecycle_version"] != float64(2) {
		t.Fatalf("supplier archive: %d %+v", status, result)
	}
	status, result = fixture.call("GET", "/suppliers?status=archived&limit=20", nil, "")
	if status != 200 || len(result["items"].([]any)) != 1 || result["items"].([]any)[0].(map[string]any)["id"] != supplier {
		t.Fatalf("supplier archived directory: %d %+v", status, result)
	}
	status, result = fixture.call("POST", supplierPath+"/restore", map[string]any{"expected_version": 2}, "supplier-restore-once")
	if status != 200 || result["archived_at"] != nil || result["lifecycle_version"] != float64(3) {
		t.Fatalf("supplier restore: %d %+v", status, result)
	}

	var audit, outbox int
	if err := fixture.pool.QueryRow(context.Background(), `SELECT
		(SELECT count(*) FROM audit_events WHERE organization_id=$1 AND action IN ('POST /api/v1/products/`+fixture.product+`/archive','POST /api/v1/products/`+fixture.product+`/restore','POST /api/v1/suppliers/`+supplier+`/archive','POST /api/v1/suppliers/`+supplier+`/restore')),
		(SELECT count(*) FROM outbox_events WHERE organization_id=$1 AND event_type IN ('POST /api/v1/products/`+fixture.product+`/archive','POST /api/v1/products/`+fixture.product+`/restore','POST /api/v1/suppliers/`+supplier+`/archive','POST /api/v1/suppliers/`+supplier+`/restore'))`, fixture.org).Scan(&audit, &outbox); err != nil || audit != 5 || outbox != 5 {
		t.Fatalf("lifecycle replay audit/outbox: %d/%d %v", audit, outbox, err)
	}
}

func TestCatalogLifecycleTenantAndRoleGuards(t *testing.T) {
	fixture := newOperationalFixture(t)
	foreign := newOperationalFixture(t)
	path := "/products/" + fixture.product + "/archive"
	if _, err := fixture.pool.Exec(context.Background(), "UPDATE memberships SET role='viewer' WHERE organization_id=$1", fixture.org); err != nil {
		t.Fatal(err)
	}
	status, result := fixture.call("POST", path, map[string]any{"expected_version": 1}, "catalog-viewer")
	if status != 403 {
		t.Fatalf("viewer archive accepted: %d %+v", status, result)
	}
	if _, err := fixture.pool.Exec(context.Background(), "UPDATE memberships SET role='organization_admin' WHERE organization_id=$1", fixture.org); err != nil {
		t.Fatal(err)
	}
	status, result = fixture.call("POST", "/products/"+foreign.product+"/archive", map[string]any{"expected_version": 1}, "catalog-foreign")
	if status != 404 {
		t.Fatalf("foreign product lifecycle disclosed: %d %+v", status, result)
	}
}
