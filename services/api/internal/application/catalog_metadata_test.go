package application

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func catalogMetadataTestRouter(api *API) http.Handler {
	router := chi.NewRouter()
	api.catalogMetadataRoutes(router)
	return router
}

func TestCatalogMetadataRoutesRequireAuthentication(t *testing.T) {
	handler := catalogMetadataTestRouter(New(nil, "", "", func(context.Context) string { return "" }))
	for _, operation := range []struct{ method, path string }{
		{"GET", "/product-categories"},
		{"POST", "/product-categories"},
		{"PATCH", "/product-categories/00000000-0000-0000-0000-000000000001"},
		{"PATCH", "/products/00000000-0000-0000-0000-000000000001/metadata"},
		{"GET", "/product-barcodes"},
		{"POST", "/product-barcodes"},
		{"GET", "/product-units"},
		{"POST", "/product-units"},
	} {
		t.Run(operation.method+operation.path, func(t *testing.T) {
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, httptest.NewRequest(operation.method, "/api/v1"+operation.path, nil))
			if response.Code != http.StatusUnauthorized {
				t.Fatalf("expected 401, got %d: %s", response.Code, response.Body.String())
			}
		})
	}
}

func TestProductionRouterRegistersCatalogMetadata(t *testing.T) {
	handler := New(nil, "", "", func(context.Context) string { return "" }).Handler()
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, httptest.NewRequest("GET", "/api/v1/product-categories", nil))
	if response.Code != http.StatusUnauthorized {
		t.Fatalf("catalog metadata route missing from production router: %d", response.Code)
	}
}

func newCatalogMetadataFixture(t *testing.T) operationalFixture {
	t.Helper()
	fixture := newOperationalFixture(t)
	otherRoutes := fixture.call
	handler := catalogMetadataTestRouter(New(fixture.pool, "", "", func(context.Context) string { return "inventory-count-test-owner" }))
	fixture.call = func(method, path string, body any, key string) (int, map[string]any) {
		t.Helper()
		if !strings.HasPrefix(path, "/product-categories") && !strings.HasPrefix(path, "/product-barcodes") && !strings.HasPrefix(path, "/product-units") && !strings.HasSuffix(path, "/metadata") {
			return otherRoutes(method, path, body, key)
		}
		if key == "" {
			key = fmt.Sprintf("metadata-%d", time.Now().UnixNano())
		}
		request := httptest.NewRequest(method, "/api/v1"+path, bytes.NewReader(jsonBytes(body)))
		request.Header.Set("X-Organization-ID", fixture.org)
		request.Header.Set("Idempotency-Key", key)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		var result map[string]any
		if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
			t.Fatalf("%s returned %d: %s", path, response.Code, response.Body.String())
		}
		return response.Code, result
	}
	return fixture
}

func metadataCreate(t *testing.T, fixture operationalFixture, path string, body any) map[string]any {
	t.Helper()
	status, result := fixture.call("POST", path, body, "")
	if status != 200 {
		t.Fatalf("create %s: %d %+v", path, status, result)
	}
	return result
}

func TestCatalogMetadataCategoryLifecycleAndReplay(t *testing.T) {
	fixture := newCatalogMetadataFixture(t)
	body := map[string]any{"name": " Grocery "}
	status, category := fixture.call("POST", "/product-categories", body, "metadata-category-once")
	if status != 200 || category["name"] != "Grocery" || category["organization_id"] != fixture.org {
		t.Fatalf("create category: %d %+v", status, category)
	}
	id := category["id"].(string)
	status, replay := fixture.call("POST", "/product-categories", body, "metadata-category-once")
	if status != 200 || replay["id"] != id {
		t.Fatalf("category replay: %d %+v", status, replay)
	}
	status, updated := fixture.call("PATCH", "/product-categories/"+id, map[string]any{"name": "Pantry"}, "")
	if status != 200 || updated["name"] != "Pantry" || updated["id"] != id {
		t.Fatalf("rename: %d %+v", status, updated)
	}
	status, product := fixture.call("PATCH", "/products/"+fixture.product+"/metadata", map[string]any{"category_id": id}, "")
	if status != 200 || product["category_id"] != id || product["unit"] != "unit" {
		t.Fatalf("map category: %d %+v", status, product)
	}
	status, products := fixture.call("GET", "/products", nil, "")
	if status != 200 || products["items"].([]any)[0].(map[string]any)["category_id"] != id {
		t.Fatalf("product catalog mapping: %d %+v", status, products)
	}
	status, list := fixture.call("GET", "/product-categories?limit=1&offset=0", nil, "")
	if status != 200 || len(list["items"].([]any)) != 1 || list["items"].([]any)[0].(map[string]any)["name"] != "Pantry" {
		t.Fatalf("category list: %d %+v", status, list)
	}
	status, empty := fixture.call("GET", "/product-categories?limit=1&offset=1", nil, "")
	if status != 200 || len(empty["items"].([]any)) != 0 {
		t.Fatalf("category pagination: %d %+v", status, empty)
	}
	status, product = fixture.call("PATCH", "/products/"+fixture.product+"/metadata", map[string]any{"category_id": nil}, "")
	if status != 200 || product["category_id"] != nil || product["unit"] != "unit" {
		t.Fatalf("clear category: %d %+v", status, product)
	}
	var count int
	if err := fixture.pool.QueryRow(context.Background(), "SELECT count(*) FROM audit_events WHERE organization_id=$1 AND action='POST /api/v1/product-categories'", fixture.org).Scan(&count); err != nil || count != 1 {
		t.Fatalf("category audit replay: %d %v", count, err)
	}
	if err := fixture.pool.QueryRow(context.Background(), "SELECT count(*) FROM outbox_events WHERE organization_id=$1 AND event_type='POST /api/v1/product-categories'", fixture.org).Scan(&count); err != nil || count != 1 {
		t.Fatalf("category outbox replay: %d %v", count, err)
	}
}

func TestCatalogMetadataBarcodesAndUnitsArePersistedDescriptiveOnly(t *testing.T) {
	fixture := newCatalogMetadataFixture(t)
	body := map[string]any{"product_id": fixture.product, "barcode": "0012345678905"}
	status, barcode := fixture.call("POST", "/product-barcodes", body, "metadata-barcode-once")
	if status != 200 || barcode["barcode"] != "0012345678905" || barcode["product_id"] != fixture.product {
		t.Fatalf("barcode: %d %+v", status, barcode)
	}
	status, replay := fixture.call("POST", "/product-barcodes", body, "metadata-barcode-once")
	if status != 200 || replay["id"] != barcode["id"] {
		t.Fatalf("barcode replay: %d %+v", status, replay)
	}
	unitBody := map[string]any{"product_id": fixture.product, "name": " carton ", "conversion_milli": int64(12000)}
	status, unit := fixture.call("POST", "/product-units", unitBody, "metadata-unit-once")
	if status != 200 || unit["name"] != "carton" || unit["conversion_milli"] != float64(12000) {
		t.Fatalf("unit: %d %+v", status, unit)
	}
	status, replay = fixture.call("POST", "/product-units", unitBody, "metadata-unit-once")
	if status != 200 || replay["id"] != unit["id"] {
		t.Fatalf("unit replay: %d %+v", status, replay)
	}
	for _, path := range []string{"/product-barcodes", "/product-units"} {
		status, result := fixture.call("GET", path+"?product_id="+fixture.product+"&limit=1", nil, "")
		if status != 200 || len(result["items"].([]any)) != 1 || result["items"].([]any)[0].(map[string]any)["product_id"] != fixture.product {
			t.Fatalf("list %s: %d %+v", path, status, result)
		}
		status, result = fixture.call("GET", path+"?limit=1&offset=1", nil, "")
		if status != 200 || len(result["items"].([]any)) != 0 {
			t.Fatalf("pagination %s: %d %+v", path, status, result)
		}
	}
	var hand, reserved, ledger int64
	var base string
	if err := fixture.pool.QueryRow(context.Background(), `SELECT b.on_hand_milli,b.reserved_milli,p.unit,
 (SELECT count(*) FROM inventory_movements WHERE organization_id=$1 AND product_id=$3)
 FROM inventory_balances b JOIN products p ON p.organization_id=b.organization_id AND p.id=b.product_id
 WHERE b.organization_id=$1 AND b.location_id=$2 AND b.product_id=$3`, fixture.org, fixture.location, fixture.product).Scan(&hand, &reserved, &base, &ledger); err != nil {
		t.Fatal(err)
	}
	if hand != 10000 || reserved != 0 || base != "unit" || ledger != 1 {
		t.Fatalf("metadata changed stock/base unit/ledger: %d %d %s %d", hand, reserved, base, ledger)
	}
}

func TestCatalogMetadataTenantIsolationAndConflicts(t *testing.T) {
	own := newCatalogMetadataFixture(t)
	foreign := newCatalogMetadataFixture(t)
	category := metadataCreate(t, own, "/product-categories", map[string]any{"name": "Shared name"})
	otherCategory := metadataCreate(t, foreign, "/product-categories", map[string]any{"name": "Shared name"})
	for _, fixture := range []operationalFixture{own, foreign} {
		metadataCreate(t, fixture, "/product-barcodes", map[string]any{"product_id": fixture.product, "barcode": "0001"})
		metadataCreate(t, fixture, "/product-units", map[string]any{"product_id": fixture.product, "name": "case", "conversion_milli": 6000})
	}
	for _, test := range []struct {
		method, path string
		body         any
		want         int
	}{
		{"POST", "/product-categories", map[string]any{"name": "Shared name"}, 409},
		{"POST", "/product-barcodes", map[string]any{"product_id": own.product, "barcode": "0001"}, 409},
		{"POST", "/product-units", map[string]any{"product_id": own.product, "name": "case", "conversion_milli": 1000}, 409},
		{"PATCH", "/product-categories/" + otherCategory["id"].(string), map[string]any{"name": "stolen"}, 404},
		{"PATCH", "/products/" + own.product + "/metadata", map[string]any{"category_id": otherCategory["id"]}, 404},
		{"PATCH", "/products/" + foreign.product + "/metadata", map[string]any{"category_id": category["id"]}, 404},
		{"POST", "/product-barcodes", map[string]any{"product_id": foreign.product, "barcode": "foreign-product"}, 404},
		{"POST", "/product-units", map[string]any{"product_id": foreign.product, "name": "foreign", "conversion_milli": 1000}, 404},
	} {
		status, result := own.call(test.method, test.path, test.body, "")
		if status != test.want {
			t.Fatalf("%s %s: want %d got %d %+v", test.method, test.path, test.want, status, result)
		}
	}
	for _, path := range []string{"/product-categories", "/product-barcodes", "/product-units"} {
		status, result := own.call("GET", path, nil, "")
		if status != 200 || len(result["items"].([]any)) != 1 || result["items"].([]any)[0].(map[string]any)["organization_id"] != own.org {
			t.Fatalf("tenant list %s: %d %+v", path, status, result)
		}
	}
	for _, path := range []string{"/product-barcodes", "/product-units"} {
		status, result := own.call("GET", path+"?product_id="+foreign.product, nil, "")
		if status != 404 {
			t.Fatalf("foreign product filter %s: %d %+v", path, status, result)
		}
	}
	second := metadataCreate(t, own, "/products", map[string]any{"sku": "SECOND-METADATA", "name": "Second product"})
	status, result := own.call("POST", "/product-barcodes", map[string]any{"product_id": second["id"], "barcode": "0001"}, "")
	if status != 409 {
		t.Fatalf("tenant barcode uniqueness across products: %d %+v", status, result)
	}
	metadataCreate(t, own, "/product-units", map[string]any{"product_id": second["id"], "name": "case", "conversion_milli": 12000})
}

func TestCatalogMetadataRejectsInvalidInput(t *testing.T) {
	fixture := newCatalogMetadataFixture(t)
	category := metadataCreate(t, fixture, "/product-categories", map[string]any{"name": "Valid"})
	for _, test := range []struct {
		method, path string
		body         any
	}{
		{"POST", "/product-categories", map[string]any{"name": " "}},
		{"POST", "/product-categories", map[string]any{"name": strings.Repeat("x", 121)}},
		{"POST", "/product-categories", map[string]any{"name": "Valid", "organization_id": fixture.org}},
		{"PATCH", "/product-categories/" + category["id"].(string), map[string]any{}},
		{"PATCH", "/product-categories/not-uuid", map[string]any{"name": "Changed"}},
		{"PATCH", "/products/" + fixture.product + "/metadata", map[string]any{}},
		{"PATCH", "/products/" + fixture.product + "/metadata", map[string]any{"category_id": "bad"}},
		{"PATCH", "/products/" + fixture.product + "/metadata", map[string]any{"category_id": nil, "unit": "changed"}},
		{"POST", "/product-barcodes", map[string]any{"product_id": fixture.product, "barcode": ""}},
		{"POST", "/product-barcodes", map[string]any{"product_id": fixture.product, "barcode": 123}},
		{"POST", "/product-barcodes", map[string]any{"product_id": fixture.product, "barcode": "x y"}},
		{"POST", "/product-barcodes", map[string]any{"product_id": fixture.product, "barcode": strings.Repeat("x", 129)}},
		{"POST", "/product-units", map[string]any{"product_id": fixture.product, "name": "", "conversion_milli": 1000}},
		{"POST", "/product-units", map[string]any{"product_id": fixture.product, "name": strings.Repeat("x", 31), "conversion_milli": 1000}},
		{"GET", "/product-units?product_id=invalid", nil},
		{"GET", "/product-barcodes?product_id=invalid", nil},
	} {
		status, result := fixture.call(test.method, test.path, test.body, "")
		if status != 422 {
			t.Fatalf("%s %s %+v: got %d %+v", test.method, test.path, test.body, status, result)
		}
	}
	for _, quantity := range []any{nil, 0, -1, 1.5, "1000", int64(1000000000001)} {
		status, result := fixture.call("POST", "/product-units", map[string]any{"product_id": fixture.product, "name": "invalid", "conversion_milli": quantity}, "")
		if status != 422 {
			t.Fatalf("invalid conversion %v: %d %+v", quantity, status, result)
		}
	}
	for index, quantity := range []int64{1, 1000000000000} {
		metadataCreate(t, fixture, "/product-units", map[string]any{"product_id": fixture.product, "name": fmt.Sprintf("boundary-%d", index), "conversion_milli": quantity})
	}
}

func TestCatalogMetadataRolesDenyWritesAllowReads(t *testing.T) {
	fixture := newCatalogMetadataFixture(t)
	category := metadataCreate(t, fixture, "/product-categories", map[string]any{"name": "Authorized"})
	writes := []struct {
		method, path string
		body         any
	}{
		{"POST", "/product-categories", map[string]any{"name": "Denied"}},
		{"PATCH", "/product-categories/" + category["id"].(string), map[string]any{"name": "Renamed"}},
		{"PATCH", "/products/" + fixture.product + "/metadata", map[string]any{"category_id": category["id"]}},
		{"POST", "/product-barcodes", map[string]any{"product_id": fixture.product, "barcode": "denied"}},
		{"POST", "/product-units", map[string]any{"product_id": fixture.product, "name": "denied", "conversion_milli": 1000}},
	}
	for _, role := range []string{"viewer", "inventory_operator", "branch_manager"} {
		if _, err := fixture.pool.Exec(context.Background(), "UPDATE memberships SET role=$3 WHERE organization_id=$1 AND subject=$2", fixture.org, "inventory-count-test-owner", role); err != nil {
			t.Fatal(err)
		}
		for _, test := range writes {
			status, result := fixture.call(test.method, test.path, test.body, "")
			if status != 403 {
				t.Fatalf("%s write %s: %d %+v", role, test.path, status, result)
			}
		}
		for _, path := range []string{"/product-categories", "/product-barcodes", "/product-units"} {
			status, result := fixture.call("GET", path, nil, "")
			if status != 200 {
				t.Fatalf("%s read %s: %d %+v", role, path, status, result)
			}
		}
	}
	if _, err := fixture.pool.Exec(context.Background(), "UPDATE memberships SET role='purchasing_manager' WHERE organization_id=$1 AND subject=$2", fixture.org, "inventory-count-test-owner"); err != nil {
		t.Fatal(err)
	}
	for _, test := range writes {
		status, result := fixture.call(test.method, test.path, test.body, "")
		if status != 200 {
			t.Fatalf("purchasing manager %s: %d %+v", test.path, status, result)
		}
	}
}

func TestCatalogMetadataSchemaRejectsCrossTenantReferences(t *testing.T) {
	fixture := newCatalogMetadataFixture(t)
	other := newCatalogMetadataFixture(t)
	category := metadataCreate(t, other, "/product-categories", map[string]any{"name": "Foreign category"})
	var count int
	var forced bool
	err := fixture.pool.QueryRow(context.Background(), `SELECT count(*),bool_and(relrowsecurity AND relforcerowsecurity)
 FROM pg_class WHERE oid IN ('product_categories'::regclass,'product_barcodes'::regclass,'product_units'::regclass)`).Scan(&count, &forced)
	if err != nil || count != 3 || !forced {
		t.Fatalf("metadata tenant RLS: tables=%d forced=%v err=%v", count, forced, err)
	}
	for _, test := range []struct {
		query string
		args  []any
	}{
		{"UPDATE products SET category_id=$3 WHERE organization_id=$1 AND id=$2", []any{fixture.org, fixture.product, category["id"]}},
		{"INSERT INTO product_barcodes(organization_id,product_id,barcode) VALUES($1,$2,'cross-tenant')", []any{fixture.org, other.product}},
		{"INSERT INTO product_units(organization_id,product_id,name,conversion_milli) VALUES($1,$2,'cross-tenant',1000)", []any{fixture.org, other.product}},
	} {
		_, err := fixture.pool.Exec(context.Background(), test.query, test.args...)
		failure, ok := err.(*pgconn.PgError)
		if !ok || failure.Code != "23503" {
			t.Fatalf("cross-tenant FK was not enforced: %v", err)
		}
	}
}

func TestCatalogMetadataRLSFailsClosedWithoutTenant(t *testing.T) {
	fixture := newCatalogMetadataFixture(t)
	other := newCatalogMetadataFixture(t)
	for _, own := range []operationalFixture{fixture, other} {
		metadataCreate(t, own, "/product-categories", map[string]any{"name": "Tenant category"})
		metadataCreate(t, own, "/product-barcodes", map[string]any{"product_id": own.product, "barcode": "tenant-barcode"})
		metadataCreate(t, own, "/product-units", map[string]any{"product_id": own.product, "name": "case", "conversion_milli": 1000})
	}
	ctx := context.Background()
	tx, err := fixture.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	role := fmt.Sprintf("stocksense_metadata_rls_%d", time.Now().UnixNano())
	for _, query := range []string{
		"CREATE ROLE " + role + " NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT",
		"GRANT " + role + " TO CURRENT_USER",
		"GRANT SELECT,INSERT,UPDATE ON product_categories,product_barcodes,product_units TO " + role,
		"SET LOCAL ROLE " + role,
	} {
		if _, err = tx.Exec(ctx, query); err != nil {
			t.Fatal(err)
		}
	}
	for _, table := range []string{"product_categories", "product_barcodes", "product_units"} {
		var count int
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM "+table).Scan(&count); err != nil || count != 0 {
			t.Fatalf("unscoped %s exposed rows: %d %v", table, count, err)
		}
	}
	if _, err = tx.Exec(ctx, "SELECT set_config('app.organization_id',$1,true)", fixture.org); err != nil {
		t.Fatal(err)
	}
	for _, table := range []string{"product_categories", "product_barcodes", "product_units"} {
		var count int
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM "+table).Scan(&count); err != nil || count != 1 {
			t.Fatalf("scoped %s rows: %d %v", table, count, err)
		}
		command, err := tx.Exec(ctx, "UPDATE "+table+" SET organization_id=organization_id WHERE organization_id=$1", other.org)
		if err != nil || command.RowsAffected() != 0 {
			t.Fatalf("cross-tenant update %s: rows=%d err=%v", table, command.RowsAffected(), err)
		}
	}
	_, err = tx.Exec(ctx, "INSERT INTO product_categories(organization_id,name) VALUES($1,'Cross tenant write')", other.org)
	failure, ok := err.(*pgconn.PgError)
	if !ok || failure.Code != "42501" {
		t.Fatalf("RLS allowed cross-tenant insertion: %v", err)
	}
}
