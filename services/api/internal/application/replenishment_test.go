package application

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func replenishmentTestRouter(api *API) http.Handler {
	router := chi.NewRouter()
	api.replenishmentRoutes(router)
	return router
}

func TestReplenishmentRoutesRequireAuthentication(t *testing.T) {
	handler := replenishmentTestRouter(New(nil, "", "", func(context.Context) string { return "" }))
	for _, operation := range []struct{ method, path string }{
		{"GET", "/replenishments"},
		{"POST", "/replenishments"},
		{"POST", "/replenishments/00000000-0000-0000-0000-000000000001/confirm"},
		{"POST", "/replenishments/00000000-0000-0000-0000-000000000001/cancel"},
	} {
		t.Run(operation.method+operation.path, func(t *testing.T) {
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, httptest.NewRequest(operation.method, "/api/v1"+operation.path, nil))
			if response.Code != http.StatusUnauthorized {
				t.Fatalf("expected authentication rejection, got %d: %s", response.Code, response.Body.String())
			}
		})
	}
}

func newReplenishmentFixture(t *testing.T) operationalFixture {
	t.Helper()
	fixture := newOperationalFixture(t)
	otherRoutes := fixture.call
	handler := replenishmentTestRouter(New(fixture.pool, "", "", func(context.Context) string {
		return "inventory-count-test-owner"
	}))
	fixture.call = func(method, path string, body any, key string) (int, map[string]any) {
		t.Helper()
		if !strings.HasPrefix(path, "/replenishments") {
			return otherRoutes(method, path, body, key)
		}
		if key == "" {
			key = fmt.Sprintf("replenishment-%d", time.Now().UnixNano())
		}
		request := httptest.NewRequest(method, "/api/v1"+path, bytes.NewReader(jsonBytes(body)))
		request.Header.Set("X-Organization-ID", fixture.org)
		request.Header.Set("Idempotency-Key", key)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		var result map[string]any
		if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
			t.Fatalf("%s: %d %s", path, response.Code, response.Body.String())
		}
		return response.Code, result
	}
	return fixture
}

func replenishmentBody(fixture operationalFixture, quantity int64) map[string]any {
	return map[string]any{
		"source_location_id":      fixture.location,
		"destination_location_id": fixture.shelf,
		"items":                   []item{{Product: fixture.product, Quantity: quantity}},
	}
}

func replenishmentBalance(t *testing.T, fixture operationalFixture, location string) (int64, int64) {
	t.Helper()
	var hand, reserved int64
	err := fixture.pool.QueryRow(context.Background(), `SELECT coalesce(sum(on_hand_milli),0),coalesce(sum(reserved_milli),0)
 FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3`, fixture.org, location, fixture.product).Scan(&hand, &reserved)
	if err != nil {
		t.Fatal(err)
	}
	return hand, reserved
}

func requireReplenishmentItems(t *testing.T, task map[string]any, product string, quantity int64) {
	t.Helper()
	lines, ok := task["items"].([]any)
	if !ok || len(lines) != 1 {
		t.Fatalf("task must contain its persisted items: %+v", task)
	}
	line := lines[0].(map[string]any)
	if line["product_id"] != product || line["quantity_milli"] != float64(quantity) {
		t.Fatalf("unexpected replenishment item: %+v", line)
	}
}

func TestReplenishmentReservesConfirmsAndReplaysAtomically(t *testing.T) {
	fixture := newReplenishmentFixture(t)
	body := replenishmentBody(fixture, 4000)
	status, task := fixture.call("POST", "/replenishments", body, "create-replenishment-once")
	if status != 200 || task["status"] != "reserved" {
		t.Fatalf("create: %d %+v", status, task)
	}
	id := task["id"].(string)
	requireReplenishmentItems(t, task, fixture.product, 4000)
	status, replay := fixture.call("POST", "/replenishments", body, "create-replenishment-once")
	if status != 200 || replay["id"] != id {
		t.Fatalf("create replay: %d %+v", status, replay)
	}
	if hand, reserved := replenishmentBalance(t, fixture, fixture.location); hand != 10000 || reserved != 4000 {
		t.Fatalf("creation changed stock or reserved twice: %d/%d", hand, reserved)
	}
	if hand, _ := replenishmentBalance(t, fixture, fixture.shelf); hand != 0 {
		t.Fatalf("unconfirmed replenishment became shelf stock: %d", hand)
	}
	status, listing := fixture.call("GET", "/replenishments", nil, "")
	if status != 200 || len(listing["items"].([]any)) != 1 {
		t.Fatalf("listing: %d %+v", status, listing)
	}
	requireReplenishmentItems(t, listing["items"].([]any)[0].(map[string]any), fixture.product, 4000)
	for attempt := 0; attempt < 2; attempt++ {
		status, task = fixture.call("POST", "/replenishments/"+id+"/confirm", map[string]any{}, "confirm-replenishment-once")
		if status != 200 || task["status"] != "confirmed" {
			t.Fatalf("confirm/replay: %d %+v", status, task)
		}
		requireReplenishmentItems(t, task, fixture.product, 4000)
	}
	if hand, reserved := replenishmentBalance(t, fixture, fixture.location); hand != 6000 || reserved != 0 {
		t.Fatalf("wrong source balance: %d/%d", hand, reserved)
	}
	if hand, reserved := replenishmentBalance(t, fixture, fixture.shelf); hand != 4000 || reserved != 0 {
		t.Fatalf("wrong shelf balance: %d/%d", hand, reserved)
	}
	var count int
	var net, sourceDelta, shelfDelta int64
	err := fixture.pool.QueryRow(context.Background(), `SELECT count(*),coalesce(sum(quantity_milli),0),
 coalesce(sum(quantity_milli) FILTER(WHERE location_id=$3),0),coalesce(sum(quantity_milli) FILTER(WHERE location_id=$4),0)
 FROM inventory_movements WHERE organization_id=$1 AND reference_id=$2`, fixture.org, id, fixture.location, fixture.shelf).Scan(&count, &net, &sourceDelta, &shelfDelta)
	if err != nil || count != 2 || net != 0 || sourceDelta != -4000 || shelfDelta != 4000 {
		t.Fatalf("ledger mismatch: count=%d net=%d source=%d shelf=%d err=%v", count, net, sourceDelta, shelfDelta, err)
	}
	for _, action := range []string{"confirm", "cancel"} {
		status, result := fixture.call("POST", "/replenishments/"+id+"/"+action, map[string]any{}, "")
		if status != 409 {
			t.Fatalf("terminal task accepted %s: %d %+v", action, status, result)
		}
	}
}

func TestReplenishmentCancelReleasesReservationWithoutLedger(t *testing.T) {
	fixture := newReplenishmentFixture(t)
	status, task := fixture.call("POST", "/replenishments", replenishmentBody(fixture, 6000), "")
	if status != 200 {
		t.Fatal(status, task)
	}
	id := task["id"].(string)
	status, result := fixture.call("POST", "/replenishments", replenishmentBody(fixture, 5000), "")
	if status != 409 {
		t.Fatalf("overspending reservation accepted: %d %+v", status, result)
	}
	for attempt := 0; attempt < 2; attempt++ {
		status, task = fixture.call("POST", "/replenishments/"+id+"/cancel", map[string]any{}, "cancel-replenishment-once")
		if status != 200 || task["status"] != "cancelled" {
			t.Fatalf("cancel/replay: %d %+v", status, task)
		}
		requireReplenishmentItems(t, task, fixture.product, 6000)
	}
	if hand, reserved := replenishmentBalance(t, fixture, fixture.location); hand != 10000 || reserved != 0 {
		t.Fatalf("cancel changed stock or retained reservation: %d/%d", hand, reserved)
	}
	var count int
	if err := fixture.pool.QueryRow(context.Background(), "SELECT count(*) FROM inventory_movements WHERE organization_id=$1 AND reference_id=$2", fixture.org, id).Scan(&count); err != nil || count != 0 {
		t.Fatalf("cancel created stock movements: count=%d err=%v", count, err)
	}
	for _, action := range []string{"confirm", "cancel"} {
		status, result = fixture.call("POST", "/replenishments/"+id+"/"+action, map[string]any{}, "")
		if status != 409 {
			t.Fatalf("cancelled task accepted %s: %d %+v", action, status, result)
		}
	}
	status, result = fixture.call("POST", "/replenishments", replenishmentBody(fixture, 10000), "")
	if status != 200 {
		t.Fatalf("released stock unavailable: %d %+v", status, result)
	}
}

func TestReplenishmentValidatesLocationsAndItems(t *testing.T) {
	fixture := newReplenishmentFixture(t)
	for _, test := range []struct {
		name   string
		change func(map[string]any)
	}{
		{"same location", func(body map[string]any) { body["destination_location_id"] = fixture.location }},
		{"shelf source", func(body map[string]any) {
			body["source_location_id"], body["destination_location_id"] = fixture.shelf, fixture.location
		}},
		{"non shelf destination", func(body map[string]any) {
			status, location := fixture.call("POST", "/locations", map[string]any{"branch_id": fixture.branch, "kind": "warehouse", "name": "Other warehouse"}, "")
			if status != 200 {
				t.Fatal(status, location)
			}
			body["destination_location_id"] = location["id"]
		}},
		{"missing items", func(body map[string]any) { delete(body, "items") }},
		{"zero quantity", func(body map[string]any) { body["items"] = []item{{Product: fixture.product}} }},
		{"negative quantity", func(body map[string]any) { body["items"] = []item{{Product: fixture.product, Quantity: -1}} }},
		{"excessive quantity", func(body map[string]any) { body["items"] = []item{{Product: fixture.product, Quantity: 1000000000001}} }},
		{"duplicate product", func(body map[string]any) {
			body["items"] = []item{{Product: fixture.product, Quantity: 1}, {Product: fixture.product, Quantity: 1}}
		}},
	} {
		t.Run(test.name, func(t *testing.T) {
			body := replenishmentBody(fixture, 1000)
			test.change(body)
			status, result := fixture.call("POST", "/replenishments", body, "")
			if status != 422 {
				t.Fatalf("invalid task accepted: %d %+v", status, result)
			}
		})
	}
	if hand, reserved := replenishmentBalance(t, fixture, fixture.location); hand != 10000 || reserved != 0 {
		t.Fatalf("invalid input changed balances: %d/%d", hand, reserved)
	}
}

func TestReplenishmentRejectsCrossBranchAndCrossTenantLocations(t *testing.T) {
	fixture := newReplenishmentFixture(t)
	status, branch := fixture.call("POST", "/branches", map[string]any{"code": "OTHER", "name": "Other branch"}, "")
	if status != 200 {
		t.Fatal(status, branch)
	}
	status, shelf := fixture.call("POST", "/locations", map[string]any{"branch_id": branch["id"], "kind": "shelf", "name": "Other shelf"}, "")
	if status != 200 {
		t.Fatal(status, shelf)
	}
	body := replenishmentBody(fixture, 1000)
	body["destination_location_id"] = shelf["id"]
	status, result := fixture.call("POST", "/replenishments", body, "")
	if status != 422 {
		t.Fatalf("cross branch accepted: %d %+v", status, result)
	}
	other := newReplenishmentFixture(t)
	body["destination_location_id"] = other.shelf
	status, result = fixture.call("POST", "/replenishments", body, "")
	if status != 404 {
		t.Fatalf("cross tenant accepted: %d %+v", status, result)
	}
}

func TestReplenishmentAuthorizationRecheckedForActionsAndLists(t *testing.T) {
	fixture := newReplenishmentFixture(t)
	status, task := fixture.call("POST", "/replenishments", replenishmentBody(fixture, 2000), "")
	if status != 200 {
		t.Fatal(status, task)
	}
	id := task["id"].(string)
	status, branch := fixture.call("POST", "/branches", map[string]any{"code": "RESTRICT", "name": "Other branch"}, "")
	if status != 200 {
		t.Fatal(status, branch)
	}
	_, err := fixture.pool.Exec(context.Background(), "UPDATE memberships SET role='inventory_operator',branch_ids=ARRAY[$2::uuid] WHERE organization_id=$1 AND subject='inventory-count-test-owner'", fixture.org, branch["id"])
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/replenishments", "/replenishments/" + id + "/confirm", "/replenishments/" + id + "/cancel"} {
		status, result := fixture.call("POST", path, replenishmentBody(fixture, 1000), "")
		if status != 403 {
			t.Fatalf("branch authorization bypass: %s %d %+v", path, status, result)
		}
	}
	status, listing := fixture.call("GET", "/replenishments", nil, "")
	if status != 200 || len(listing["items"].([]any)) != 0 {
		t.Fatalf("list leaked branch: %d %+v", status, listing)
	}
	_, err = fixture.pool.Exec(context.Background(), "UPDATE memberships SET role='viewer',branch_ids='{}' WHERE organization_id=$1 AND subject='inventory-count-test-owner'", fixture.org)
	if err != nil {
		t.Fatal(err)
	}
	status, result := fixture.call("POST", "/replenishments/"+id+"/cancel", map[string]any{}, "")
	if status != 403 {
		t.Fatalf("viewer mutated stock: %d %+v", status, result)
	}
	if hand, reserved := replenishmentBalance(t, fixture, fixture.location); hand != 10000 || reserved != 2000 {
		t.Fatalf("denied operation changed stock: %d/%d", hand, reserved)
	}
}

func TestReplenishmentMultiItemFailureRollsBackAllReservations(t *testing.T) {
	fixture := newReplenishmentFixture(t)
	status, product := fixture.call("POST", "/products", map[string]any{"sku": "EMPTY", "name": "No stock"}, "")
	if status != 200 {
		t.Fatal(status, product)
	}
	status, opening := fixture.call("POST", "/inventory/adjustments", map[string]any{"location_id": fixture.location, "product_id": product["id"], "quantity_milli": 10000, "reason": "Opening second product"}, "")
	if status != 200 {
		t.Fatal(status, opening)
	}
	products := []string{fixture.product, product["id"].(string)}
	sort.Strings(products)
	body := replenishmentBody(fixture, 3000)
	body["items"] = []item{{Product: products[0], Quantity: 3000}, {Product: products[1], Quantity: 10001}}
	status, result := fixture.call("POST", "/replenishments", body, "")
	if status != 409 {
		t.Fatalf("unavailable multi-item reservation accepted: %d %+v", status, result)
	}
	if hand, reserved := replenishmentBalance(t, fixture, fixture.location); hand != 10000 || reserved != 0 {
		t.Fatalf("partial reservation persisted: %d/%d", hand, reserved)
	}
	status, listing := fixture.call("GET", "/replenishments", nil, "")
	if status != 200 || len(listing["items"].([]any)) != 0 {
		t.Fatalf("failed task persisted: %d %+v", status, listing)
	}
}

func TestReplenishmentDestinationOverflowRollsBackConfirmation(t *testing.T) {
	fixture := newReplenishmentFixture(t)
	status, result := fixture.call("POST", "/inventory/adjustments", map[string]any{"location_id": fixture.shelf, "product_id": fixture.product, "quantity_milli": int64(1000000000000), "reason": "Full shelf"}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	status, task := fixture.call("POST", "/replenishments", replenishmentBody(fixture, 1000), "")
	if status != 200 {
		t.Fatal(status, task)
	}
	id := task["id"].(string)
	status, result = fixture.call("POST", "/replenishments/"+id+"/confirm", map[string]any{}, "")
	if status != 409 {
		t.Fatalf("shelf overflow accepted: %d %+v", status, result)
	}
	if hand, reserved := replenishmentBalance(t, fixture, fixture.location); hand != 10000 || reserved != 1000 {
		t.Fatalf("failed confirm consumed source: %d/%d", hand, reserved)
	}
	var movements int
	if err := fixture.pool.QueryRow(context.Background(), "SELECT count(*) FROM inventory_movements WHERE organization_id=$1 AND reference_id=$2", fixture.org, id).Scan(&movements); err != nil || movements != 0 {
		t.Fatalf("partial ledger: %d %v", movements, err)
	}
}

func TestConcurrentReplenishmentsCannotOverspend(t *testing.T) {
	fixture := newReplenishmentFixture(t)
	start := make(chan struct{})
	statuses := make(chan int, 2)
	var workers sync.WaitGroup
	for index := 0; index < 2; index++ {
		workers.Add(1)
		go func(index int) {
			defer workers.Done()
			<-start
			status, _ := fixture.call("POST", "/replenishments", replenishmentBody(fixture, 7000), fmt.Sprintf("concurrent-replenishment-%d", index))
			statuses <- status
		}(index)
	}
	close(start)
	workers.Wait()
	close(statuses)
	results := map[int]int{}
	for status := range statuses {
		results[status]++
	}
	if results[200] != 1 || results[409] != 1 {
		t.Fatalf("concurrent reservation results: %+v", results)
	}
	if hand, reserved := replenishmentBalance(t, fixture, fixture.location); hand != 10000 || reserved != 7000 {
		t.Fatalf("overspent stock: %d/%d", hand, reserved)
	}
}

func TestReplenishmentWarehouseSourceWithScopedStockRole(t *testing.T) {
	fixture := newReplenishmentFixture(t)
	status, warehouse := fixture.call("POST", "/locations", map[string]any{"branch_id": fixture.branch, "kind": "warehouse", "name": "Warehouse"}, "")
	if status != 200 {
		t.Fatal(status, warehouse)
	}
	warehouseID := warehouse["id"].(string)
	status, result := fixture.call("POST", "/inventory/adjustments", map[string]any{"location_id": warehouseID, "product_id": fixture.product, "quantity_milli": 2000, "reason": "Warehouse opening"}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	_, err := fixture.pool.Exec(context.Background(), "UPDATE memberships SET role='inventory_operator',branch_ids=ARRAY[$2::uuid] WHERE organization_id=$1 AND subject='inventory-count-test-owner'", fixture.org, fixture.branch)
	if err != nil {
		t.Fatal(err)
	}
	body := replenishmentBody(fixture, 1500)
	body["source_location_id"] = warehouseID
	status, task := fixture.call("POST", "/replenishments", body, "")
	if status != 200 {
		t.Fatalf("scoped warehouse create: %d %+v", status, task)
	}
	status, result = fixture.call("POST", "/replenishments/"+task["id"].(string)+"/confirm", map[string]any{}, "")
	if status != 200 {
		t.Fatalf("scoped warehouse confirm: %d %+v", status, result)
	}
	if hand, reserved := replenishmentBalance(t, fixture, warehouseID); hand != 500 || reserved != 0 {
		t.Fatalf("warehouse balance: %d/%d", hand, reserved)
	}
	if hand, reserved := replenishmentBalance(t, fixture, fixture.shelf); hand != 1500 || reserved != 0 {
		t.Fatalf("shelf balance: %d/%d", hand, reserved)
	}
}

func TestConcurrentReplenishmentConfirmCancelHasOneTerminalEffect(t *testing.T) {
	fixture := newReplenishmentFixture(t)
	status, task := fixture.call("POST", "/replenishments", replenishmentBody(fixture, 4000), "")
	if status != 200 {
		t.Fatal(status, task)
	}
	id := task["id"].(string)
	type outcome struct {
		action string
		status int
	}
	start := make(chan struct{})
	results := make(chan outcome, 2)
	var workers sync.WaitGroup
	for _, action := range []string{"confirm", "cancel"} {
		workers.Add(1)
		go func(action string) {
			defer workers.Done()
			<-start
			status, _ := fixture.call("POST", "/replenishments/"+id+"/"+action, map[string]any{}, "competing-"+action)
			results <- outcome{action, status}
		}(action)
	}
	close(start)
	workers.Wait()
	close(results)
	winner := ""
	conflicts := 0
	for result := range results {
		if result.status == 200 && winner == "" {
			winner = result.action
		} else if result.status == 409 {
			conflicts++
		} else {
			t.Fatalf("unexpected terminal outcome: %+v", result)
		}
	}
	if winner == "" || conflicts != 1 {
		t.Fatalf("missing single winner: %s conflicts=%d", winner, conflicts)
	}
	wantSource, wantShelf := int64(10000), int64(0)
	if winner == "confirm" {
		wantSource, wantShelf = 6000, 4000
	}
	if hand, reserved := replenishmentBalance(t, fixture, fixture.location); hand != wantSource || reserved != 0 {
		t.Fatalf("raced source stock: %d/%d winner=%s", hand, reserved, winner)
	}
	if hand, reserved := replenishmentBalance(t, fixture, fixture.shelf); hand != wantShelf || reserved != 0 {
		t.Fatalf("raced shelf stock: %d/%d winner=%s", hand, reserved, winner)
	}
}

func TestReplenishmentSchemaForcesTenantIsolation(t *testing.T) {
	fixture := newReplenishmentFixture(t)
	other := newReplenishmentFixture(t)
	var tables int
	var forced bool
	err := fixture.pool.QueryRow(context.Background(), `SELECT count(*),bool_and(relrowsecurity AND relforcerowsecurity)
 FROM pg_class WHERE oid IN ('replenishment_tasks'::regclass,'replenishment_items'::regclass)`).Scan(&tables, &forced)
	if err != nil || tables != 2 || !forced {
		t.Fatalf("tenant RLS not forced: tables=%d forced=%v err=%v", tables, forced, err)
	}
	_, err = fixture.pool.Exec(context.Background(), `INSERT INTO replenishment_tasks
 (organization_id,source_location_id,destination_location_id,actor) VALUES($1,$2,$3,'inventory-count-test-owner')`, fixture.org, other.location, fixture.shelf)
	if failure, ok := err.(*pgconn.PgError); !ok || failure.Code != "23503" {
		t.Fatalf("cross-tenant location escaped composite FK: %v", err)
	}
	status, task := fixture.call("POST", "/replenishments", replenishmentBody(fixture, 1000), "")
	if status != 200 {
		t.Fatal(status, task)
	}
	_, err = fixture.pool.Exec(context.Background(), `INSERT INTO replenishment_items
 (organization_id,replenishment_id,product_id,quantity_milli) VALUES($1,$2,$3,1)`, fixture.org, task["id"], other.product)
	if failure, ok := err.(*pgconn.PgError); !ok || failure.Code != "23503" {
		t.Fatalf("cross-tenant product escaped composite FK: %v", err)
	}
	_, err = fixture.pool.Exec(context.Background(), `INSERT INTO replenishment_items
 (organization_id,replenishment_id,product_id,quantity_milli) VALUES($1,$2,$3,1)`, other.org, task["id"], other.product)
	if failure, ok := err.(*pgconn.PgError); !ok || failure.Code != "23503" {
		t.Fatalf("cross-tenant task escaped composite FK: %v", err)
	}
	for _, action := range []string{"confirm", "cancel"} {
		status, result := other.call("POST", "/replenishments/"+task["id"].(string)+"/"+action, map[string]any{}, "")
		if status != 404 {
			t.Fatalf("cross-tenant task action accepted: %d %+v", status, result)
		}
	}
}
