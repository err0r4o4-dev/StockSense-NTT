package application

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestPostgresOperationalWorkflow(t *testing.T) {
	url := os.Getenv("STOCKSENSE_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("STOCKSENSE_TEST_DATABASE_URL required for real PostgreSQL integration")
	}
	pool, err := pgxpool.New(context.Background(), url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	api := New(pool, "", "", func(context.Context) string { return "integration-owner" })
	handler := api.Handler()
	organization := ""
	request := func(method, path, body, key string) (int, map[string]any) {
		req := httptest.NewRequest(method, "/api/v1"+path, bytes.NewBufferString(body))
		req.Header.Set("X-Organization-ID", organization)
		req.Header.Set("Idempotency-Key", key)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, req)
		var value map[string]any
		if err := json.Unmarshal(response.Body.Bytes(), &value); err != nil {
			t.Fatalf("invalid JSON %s", response.Body.String())
		}
		return response.Code, value
	}
	create := func(path, body string) string {
		status, result := request("POST", path, body, fmt.Sprintf("test-%d", time.Now().UnixNano()))
		if status >= 300 {
			t.Fatalf("%s => %d %+v", path, status, result)
		}
		return result["id"].(string)
	}
	organization = create("/organizations", `{"name":"Integration store","currency":"THB"}`)
	branch := create("/branches", `{"name":"Branch","code":"B01"}`)
	location := create("/locations", fmt.Sprintf(`{"name":"Backroom","kind":"backroom","branch_id":%q}`, branch))
	destination := create("/locations", fmt.Sprintf(`{"name":"Shelf","kind":"shelf","branch_id":%q}`, branch))
	product := create("/products", `{"name":"Rice","sku":"RICE","unit":"bag","safety_stock_milli":1000}`)
	supplier := create("/suppliers", `{"name":"Supplier","lead_time_days":2}`)
	status, _ := request("POST", "/supplier-products", fmt.Sprintf(`{"supplier_id":%q,"product_id":%q,"unit_cost_minor":125,"moq_milli":1000,"pack_milli":1000}`, supplier, product), "mapping-0001")
	if status >= 300 {
		t.Fatal(status)
	}
	adjustment := fmt.Sprintf(`{"location_id":%q,"product_id":%q,"quantity_milli":5000,"reason":"Opening stock"}`, location, product)
	status, _ = request("POST", "/inventory/adjustments", adjustment, "opening-0001")
	if status >= 300 {
		t.Fatal(status)
	}
	status, _ = request("POST", "/inventory/adjustments", adjustment, "opening-0001")
	if status >= 300 {
		t.Fatal("idempotent replay", status)
	}
	status, _ = request("POST", "/inventory/adjustments", fmt.Sprintf(`{"location_id":%q,"product_id":%q,"quantity_milli":1000,"reason":"Changed"}`, location, product), "opening-0001")
	if status != 409 {
		t.Fatal("same key different body must conflict", status)
	}
	create("/approval-policies", `{"name":"Owner test policy","min_amount_minor":0,"approver_role":"organization_admin","allow_self_approval":true}`)
	transfer := create("/transfers", fmt.Sprintf(`{"source_location_id":%q,"destination_location_id":%q,"items":[{"product_id":%q,"quantity_milli":3000}]}`, location, destination, product))
	status, approval := request("POST", "/transfers/"+transfer+"/approve", `{"version":1,"step_index":0}`, "transfer-approve")
	if status != 200 {
		t.Fatal(status, approval)
	}
	status, _ = request("POST", "/inventory/adjustments", fmt.Sprintf(`{"location_id":%q,"product_id":%q,"quantity_milli":-3000,"reason":"Must preserve reserved"}`, location, product), "reserved-0001")
	if status != 409 {
		t.Fatal("reservation overspend", status)
	}
	for _, action := range []string{"dispatch", "receive"} {
		body := "{}"
		if action == "receive" {
			body = fmt.Sprintf(`{"items":[{"product_id":%q,"quantity_milli":3000}]}`, product)
		}
		status, _ = request("POST", "/transfers/"+transfer+"/"+action, body, "transfer-"+action)
		if status >= 300 {
			t.Fatal(action, status)
		}
	}
	order := create("/purchase-orders", fmt.Sprintf(`{"supplier_id":%q,"location_id":%q,"expected_date":"2026-11-01","items":[{"product_id":%q,"quantity_milli":4000}]}`, supplier, location, product))
	status, _ = request("POST", "/purchase-orders/"+order+"/release", "{}", "bypass-0001")
	if status != 409 {
		t.Fatal("approval bypass", status)
	}
	for _, action := range []struct {
		name string
		body string
	}{{"submit", "{}"}, {"approve", `{"version":1,"step_index":0}`}, {"release", "{}"}} {
		status, result := request("POST", "/purchase-orders/"+order+"/"+action.name, action.body, "purchase-"+action.name)
		if status >= 300 {
			t.Fatalf("%s %d %+v", action.name, status, result)
		}
	}
	receipt := fmt.Sprintf(`{"items":[{"product_id":%q,"quantity_milli":2000}]}`, product)
	status, _ = request("POST", "/purchase-orders/"+order+"/receive", receipt, "receipt-0001")
	if status >= 300 {
		t.Fatal(status)
	}
	status, _ = request("POST", "/purchase-orders/"+order+"/receive", receipt, "receipt-0001")
	if status >= 300 {
		t.Fatal(status)
	}
	status, _ = request("POST", "/purchase-orders/"+order+"/receive", fmt.Sprintf(`{"items":[{"product_id":%q,"quantity_milli":3000}]}`, product), "overreceipt-0001")
	if status != 409 {
		t.Fatal("over receiving", status)
	}
	var hand, reserved int64
	err = pool.QueryRow(context.Background(), "SELECT on_hand_milli,reserved_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", organization, location, product).Scan(&hand, &reserved)
	if err != nil || hand != 4000 || reserved != 0 {
		t.Fatalf("balance %d reserved %d %v", hand, reserved, err)
	}
	var ledger int64
	_ = pool.QueryRow(context.Background(), "SELECT sum(quantity_milli) FROM inventory_movements WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", organization, location, product).Scan(&ledger)
	if ledger != hand {
		t.Fatalf("ledger mismatch %d != %d", ledger, hand)
	}
	status, _ = request("POST", "/forecasts", fmt.Sprintf(`{"branch_id":%q,"product_id":%q}`, branch, product), "forecast-0001")
	if status != 422 {
		t.Fatal("cold start must be explicit", status)
	}
	organization = create("/organizations", `{"name":"Other tenant","currency":"THB"}`)
	status, _ = request("POST", "/inventory/adjustments", adjustment, "foreign-0001")
	if status < 400 {
		t.Fatal("cross tenant mutation accepted")
	}
}

func TestPostgresConcurrentStockMutation(t *testing.T) {
	url := os.Getenv("STOCKSENSE_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("PostgreSQL integration requires STOCKSENSE_TEST_DATABASE_URL")
	}
	pool, err := pgxpool.New(context.Background(), url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	ctx := context.Background()
	var organization, branch, location, product string
	err = pool.QueryRow(ctx, "INSERT INTO organizations(name) VALUES('Concurrent test') RETURNING id").Scan(&organization)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = pool.Exec(ctx, "INSERT INTO users(subject) VALUES('concurrency-owner') ON CONFLICT DO NOTHING")
	_, _ = pool.Exec(ctx, "INSERT INTO memberships(organization_id,subject,role) VALUES($1,'concurrency-owner','organization_admin')", organization)
	_ = pool.QueryRow(ctx, "INSERT INTO branches(organization_id,name,code) VALUES($1,'B','B') RETURNING id", organization).Scan(&branch)
	_ = pool.QueryRow(ctx, "INSERT INTO locations(organization_id,branch_id,name,kind) VALUES($1,$2,'L','shelf') RETURNING id", organization, branch).Scan(&location)
	_ = pool.QueryRow(ctx, "INSERT INTO products(organization_id,name,sku) VALUES($1,'P','P') RETURNING id", organization).Scan(&product)
	handler := New(pool, "", "", func(context.Context) string { return "concurrency-owner" }).Handler()
	run := func(delta int64, key string) int {
		req := httptest.NewRequest("POST", "/api/v1/inventory/adjustments", bytes.NewBufferString(fmt.Sprintf(`{"location_id":%q,"product_id":%q,"quantity_milli":%d,"reason":"test"}`, location, product, delta)))
		req.Header.Set("X-Organization-ID", organization)
		req.Header.Set("Idempotency-Key", key)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, req)
		return response.Code
	}
	if status := run(1000, "concurrent-opening"); status >= 300 {
		t.Fatal(status)
	}
	results := make(chan int, 2)
	var group sync.WaitGroup
	for index := 0; index < 2; index++ {
		group.Add(1)
		go func(index int) { defer group.Done(); results <- run(-1000, fmt.Sprintf("concurrent-%d", index)) }(index)
	}
	group.Wait()
	close(results)
	successes := 0
	for status := range results {
		if status < 300 {
			successes++
		} else if status != http.StatusConflict {
			t.Fatal(status)
		}
	}
	if successes != 1 {
		t.Fatalf("expected one winner, got %d", successes)
	}
}

func TestOrganizationCreationIsIdempotent(t *testing.T) {
	url := os.Getenv("STOCKSENSE_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("PostgreSQL integration required")
	}
	pool, err := pgxpool.New(context.Background(), url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	handler := New(pool, "", "", func(context.Context) string { return "bootstrap-idempotency-owner" }).Handler()
	key := fmt.Sprintf("bootstrap-%d", time.Now().UnixNano())
	run := func(body string) (int, string) {
		req := httptest.NewRequest("POST", "/api/v1/organizations", bytes.NewBufferString(body))
		req.Header.Set("Idempotency-Key", key)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, req)
		var object map[string]any
		_ = json.Unmarshal(response.Body.Bytes(), &object)
		id, _ := object["id"].(string)
		return response.Code, id
	}
	status, first := run(`{"name":"Retry-safe organization","currency":"THB"}`)
	if status >= 300 {
		t.Fatal(status)
	}
	status, second := run(`{"name":"Retry-safe organization","currency":"THB"}`)
	if status >= 300 || first != second {
		t.Fatalf("duplicate created %s != %s", first, second)
	}
	status, _ = run(`{"name":"Different request","currency":"THB"}`)
	if status != 409 {
		t.Fatalf("expected idempotency conflict, got %d", status)
	}
}
