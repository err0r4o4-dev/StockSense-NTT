package application

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func setupReceiptTest(t *testing.T) (*pgxpool.Pool, *API, func(string, string, string, string, *string) (int, map[string]any), func(string, string, *string) string) {
	url := os.Getenv("STOCKSENSE_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("STOCKSENSE_TEST_DATABASE_URL required for real PostgreSQL integration")
	}
	pool, err := pgxpool.New(context.Background(), url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	_, err = pool.Exec(context.Background(), "INSERT INTO users(subject) VALUES('receipt-tester') ON CONFLICT DO NOTHING")
	if err != nil {
		t.Fatal(err)
	}

	api := New(pool, "", "", func(context.Context) string { return "receipt-tester" })
	handler := api.Handler()

	request := func(method, path, body, key string, org *string) (int, map[string]any) {
		req := httptest.NewRequest(method, "/api/v1"+path, bytes.NewBufferString(body))
		if org != nil && *org != "" {
			req.Header.Set("X-Organization-ID", *org)
		}
		if key != "" {
			req.Header.Set("Idempotency-Key", key)
		}
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, req)
		var value map[string]any
		_ = json.Unmarshal(response.Body.Bytes(), &value)
		return response.Code, value
	}

	create := func(path, body string, org *string) string {
		status, result := request("POST", path, body, fmt.Sprintf("test-%d", time.Now().UnixNano()), org)
		if status >= 300 {
			t.Fatalf("%s => %d %+v", path, status, result)
		}
		return result["id"].(string)
	}

	return pool, api, request, create
}

func TestDamagedPurchaseReceiptOnlyAcceptedIncreasesStock(t *testing.T) {
	pool, _, request, create := setupReceiptTest(t)

	organization := create("/organizations", `{"name":"Damaged Goods Org","currency":"USD"}`, nil)
	branch := create("/branches", `{"name":"Main Branch","code":"MB01"}`, &organization)
	location := create("/locations", fmt.Sprintf(`{"name":"Main Warehouse","kind":"warehouse","branch_id":%q}`, branch), &organization)
	product := create("/products", `{"name":"Glass Jar","sku":"JAR-01","unit":"jar","safety_stock_milli":1000}`, &organization)
	supplier := create("/suppliers", `{"name":"Jar Supplier","lead_time_days":3}`, &organization)
	_ = create("/approval-policies", `{"name":"Auto Admin","min_amount_minor":0,"approver_role":"organization_admin","allow_self_approval":true}`, &organization)

	status, res := request("POST", "/supplier-products", fmt.Sprintf(`{"supplier_id":%q,"product_id":%q,"unit_cost_minor":250,"moq_milli":1000,"pack_milli":1000}`, supplier, product), "mapping-key-0001", &organization)
	if status >= 300 {
		t.Fatalf("supplier-products => %d %+v", status, res)
	}

	order := create("/purchase-orders", fmt.Sprintf(`{"supplier_id":%q,"location_id":%q,"expected_date":"2026-11-15","items":[{"product_id":%q,"quantity_milli":5000}]}`, supplier, location, product), &organization)
	status, res = request("POST", "/purchase-orders/"+order+"/submit", "{}", "submit-key-0001", &organization)
	if status >= 300 {
		t.Fatalf("submit => %d %+v", status, res)
	}
	status, res = request("POST", "/purchase-orders/"+order+"/approve", `{"version":1,"step_index":0}`, "approve-key-0001", &organization)
	if status >= 300 {
		t.Fatalf("approve => %d %+v", status, res)
	}
	status, res = request("POST", "/purchase-orders/"+order+"/release", "{}", "release-key-0001", &organization)
	if status >= 300 {
		t.Fatalf("release => %d %+v", status, res)
	}

	// 1. Partial receipt: 3000 accepted, 1000 rejected due to damage
	receiptPayload := fmt.Sprintf(`{"items":[{"product_id":%q,"quantity_milli":3000,"rejected_milli":1000,"rejection_reason":"Damaged packaging / shattered jars"}]}`, product)
	status, res = request("POST", "/purchase-orders/"+order+"/receive", receiptPayload, "receive-key-0001", &organization)
	if status != 200 {
		t.Fatalf("receive returned %d: %+v", status, res)
	}
	if res["status"] != "partially_received" {
		t.Fatalf("expected partially_received, got %v", res["status"])
	}

	// Verify inventory balance: MUST BE 3000 (rejected stock never enters sellable inventory)
	var onHand, reserved int64
	err := pool.QueryRow(context.Background(), "SELECT on_hand_milli,reserved_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", organization, location, product).Scan(&onHand, &reserved)
	if err != nil || onHand != 3000 || reserved != 0 {
		t.Fatalf("expected on_hand 3000 reserved 0, got hand=%d res=%d err=%v", onHand, reserved, err)
	}

	// Verify ledger movement: exactly one movement of +3000
	var ledgerSum int64
	err = pool.QueryRow(context.Background(), "SELECT coalesce(sum(quantity_milli),0) FROM inventory_movements WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", organization, location, product).Scan(&ledgerSum)
	if err != nil || ledgerSum != 3000 {
		t.Fatalf("expected ledger sum 3000, got %d err=%v", ledgerSum, err)
	}

	// Verify goods_receipt_items record
	var accepted, rejected int64
	var reason string
	err = pool.QueryRow(context.Background(), "SELECT accepted_milli,rejected_milli,rejection_reason FROM goods_receipt_items WHERE organization_id=$1 AND product_id=$2", organization, product).Scan(&accepted, &rejected, &reason)
	if err != nil || accepted != 3000 || rejected != 1000 || reason != "Damaged packaging / shattered jars" {
		t.Fatalf("goods_receipt_items expected 3000, 1000, 'Damaged...', got %d, %d, %q, %v", accepted, rejected, reason, err)
	}

	// 2. Final receipt of remaining 2000 units (all accepted)
	status, res = request("POST", "/purchase-orders/"+order+"/receive", fmt.Sprintf(`{"items":[{"product_id":%q,"quantity_milli":2000}]}`, product), "receive-key-0002", &organization)
	if status != 200 {
		t.Fatalf("second receive returned %d: %+v", status, res)
	}
	if res["status"] != "completed" {
		t.Fatalf("expected completed, got %v", res["status"])
	}

	// Final on-hand stock must be exactly 5000
	_ = pool.QueryRow(context.Background(), "SELECT on_hand_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", organization, location, product).Scan(&onHand)
	if onHand != 5000 {
		t.Fatalf("expected final on_hand 5000, got %d", onHand)
	}
}

func TestDamagedPurchaseReceiptValidation(t *testing.T) {
	_, _, request, create := setupReceiptTest(t)

	organization := create("/organizations", `{"name":"Validation Receipt Org","currency":"USD"}`, nil)
	branch := create("/branches", `{"name":"Branch","code":"B02"}`, &organization)
	location := create("/locations", fmt.Sprintf(`{"name":"Warehouse","kind":"warehouse","branch_id":%q}`, branch), &organization)
	product := create("/products", `{"name":"Bottles","sku":"BOT-01","unit":"bottle","safety_stock_milli":1000}`, &organization)
	supplier := create("/suppliers", `{"name":"Bottle Supplier","lead_time_days":1}`, &organization)
	_ = create("/approval-policies", `{"name":"Admin Policy","min_amount_minor":0,"approver_role":"organization_admin","allow_self_approval":true}`, &organization)

	_, _ = request("POST", "/supplier-products", fmt.Sprintf(`{"supplier_id":%q,"product_id":%q,"unit_cost_minor":100,"moq_milli":1000,"pack_milli":1000}`, supplier, product), "mapping-key-0002", &organization)
	order := create("/purchase-orders", fmt.Sprintf(`{"supplier_id":%q,"location_id":%q,"expected_date":"2026-11-20","items":[{"product_id":%q,"quantity_milli":2000}]}`, supplier, location, product), &organization)
	_, _ = request("POST", "/purchase-orders/"+order+"/submit", "{}", "submit-key-0002", &organization)
	_, _ = request("POST", "/purchase-orders/"+order+"/approve", `{"version":1,"step_index":0}`, "approve-key-0002", &organization)
	_, _ = request("POST", "/purchase-orders/"+order+"/release", "{}", "release-key-0002", &organization)

	// 1. Rejected quantity > 0 but missing/empty reason -> 422
	status, res := request("POST", "/purchase-orders/"+order+"/receive", fmt.Sprintf(`{"items":[{"product_id":%q,"quantity_milli":1000,"rejected_milli":500}]}`, product), "failure-key-0001", &organization)
	if status != 422 {
		t.Fatalf("expected 422 for missing rejection reason, got %d: %+v", status, res)
	}

	// 2. Both accepted and rejected are zero -> 422
	status, res = request("POST", "/purchase-orders/"+order+"/receive", fmt.Sprintf(`{"items":[{"product_id":%q,"quantity_milli":0,"rejected_milli":0}]}`, product), "failure-key-0002", &organization)
	if status != 422 {
		t.Fatalf("expected 422 for zero total quantity, got %d: %+v", status, res)
	}

	// 3. Exceeds outstanding quantity (2000 ordered, attempting 1500 accepted + 1000 rejected = 2500) -> 409
	status, res = request("POST", "/purchase-orders/"+order+"/receive", fmt.Sprintf(`{"items":[{"product_id":%q,"quantity_milli":1500,"rejected_milli":1000,"rejection_reason":"Defects"}]}`, product), "failure-key-0003", &organization)
	if status != 409 {
		t.Fatalf("expected 409 when receipt exceeds outstanding quantity, got %d: %+v", status, res)
	}
}

func TestAllRejectedPurchaseReceiptDoesNotChangeStock(t *testing.T) {
	pool, _, request, create := setupReceiptTest(t)

	organization := create("/organizations", `{"name":"All Rejected Org","currency":"USD"}`, nil)
	branch := create("/branches", `{"name":"Branch","code":"B03"}`, &organization)
	location := create("/locations", fmt.Sprintf(`{"name":"Warehouse","kind":"warehouse","branch_id":%q}`, branch), &organization)
	product := create("/products", `{"name":"Carton","sku":"CRT-01","unit":"box","safety_stock_milli":1000}`, &organization)
	supplier := create("/suppliers", `{"name":"Carton Supplier","lead_time_days":1}`, &organization)
	_ = create("/approval-policies", `{"name":"Admin Policy","min_amount_minor":0,"approver_role":"organization_admin","allow_self_approval":true}`, &organization)

	_, _ = request("POST", "/supplier-products", fmt.Sprintf(`{"supplier_id":%q,"product_id":%q,"unit_cost_minor":100,"moq_milli":1000,"pack_milli":1000}`, supplier, product), "mapping-key-0003", &organization)
	order := create("/purchase-orders", fmt.Sprintf(`{"supplier_id":%q,"location_id":%q,"expected_date":"2026-11-20","items":[{"product_id":%q,"quantity_milli":2000}]}`, supplier, location, product), &organization)
	_, _ = request("POST", "/purchase-orders/"+order+"/submit", "{}", "submit-key-0003", &organization)
	_, _ = request("POST", "/purchase-orders/"+order+"/approve", `{"version":1,"step_index":0}`, "approve-key-0003", &organization)
	_, _ = request("POST", "/purchase-orders/"+order+"/release", "{}", "release-key-0003", &organization)

	// 100% of delivery is rejected
	receiptPayload := fmt.Sprintf(`{"items":[{"product_id":%q,"quantity_milli":0,"rejected_milli":2000,"rejection_reason":"Contaminated batch"}]}`, product)
	status, res := request("POST", "/purchase-orders/"+order+"/receive", receiptPayload, "all-reject-key-01", &organization)
	if status != 200 {
		t.Fatalf("receive returned %d: %+v", status, res)
	}

	// Verify no inventory balance was created or modified
	var count int
	_ = pool.QueryRow(context.Background(), "SELECT count(*) FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", organization, location, product).Scan(&count)
	if count != 0 {
		t.Fatalf("expected 0 inventory balances, got %d", count)
	}

	// Verify no inventory movements were recorded
	_ = pool.QueryRow(context.Background(), "SELECT count(*) FROM inventory_movements WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", organization, location, product).Scan(&count)
	if count != 0 {
		t.Fatalf("expected 0 inventory movements, got %d", count)
	}

	// Verify goods_receipt_items has accepted=0, rejected=2000
	var accepted, rejected int64
	var reason string
	err := pool.QueryRow(context.Background(), "SELECT accepted_milli,rejected_milli,rejection_reason FROM goods_receipt_items WHERE organization_id=$1 AND product_id=$2", organization, product).Scan(&accepted, &rejected, &reason)
	if err != nil || accepted != 0 || rejected != 2000 || reason != "Contaminated batch" {
		t.Fatalf("goods_receipt_items mismatch: accepted=%d rejected=%d reason=%q err=%v", accepted, rejected, reason, err)
	}
}

func TestReceiptsListEndpoint(t *testing.T) {
	pool, _, request, create := setupReceiptTest(t)

	organization := create("/organizations", `{"name":"List Receipts Org","currency":"USD"}`, nil)
	branch := create("/branches", `{"name":"Branch","code":"B04"}`, &organization)
	location := create("/locations", fmt.Sprintf(`{"name":"Warehouse","kind":"warehouse","branch_id":%q}`, branch), &organization)
	product := create("/products", `{"name":"Item","sku":"ITM-01","unit":"pc","safety_stock_milli":1000}`, &organization)
	supplier := create("/suppliers", `{"name":"Item Supplier","lead_time_days":1}`, &organization)
	_ = create("/approval-policies", `{"name":"Admin Policy","min_amount_minor":0,"approver_role":"organization_admin","allow_self_approval":true}`, &organization)

	_, _ = request("POST", "/supplier-products", fmt.Sprintf(`{"supplier_id":%q,"product_id":%q,"unit_cost_minor":100,"moq_milli":1000,"pack_milli":1000}`, supplier, product), "mapping-key-0004", &organization)
	order := create("/purchase-orders", fmt.Sprintf(`{"supplier_id":%q,"location_id":%q,"expected_date":"2026-11-20","items":[{"product_id":%q,"quantity_milli":3000}]}`, supplier, location, product), &organization)
	_, _ = request("POST", "/purchase-orders/"+order+"/submit", "{}", "submit-key-0004", &organization)
	_, _ = request("POST", "/purchase-orders/"+order+"/approve", `{"version":1,"step_index":0}`, "approve-key-0004", &organization)
	_, _ = request("POST", "/purchase-orders/"+order+"/release", "{}", "release-key-0004", &organization)

	receiptPayload := fmt.Sprintf(`{"items":[{"product_id":%q,"quantity_milli":2000,"rejected_milli":500,"rejection_reason":"Minor damage"}]}`, product)
	status, _ := request("POST", "/purchase-orders/"+order+"/receive", receiptPayload, "receive-list-key", &organization)
	if status != 200 {
		t.Fatalf("receive returned %d", status)
	}

	// GET /receipts
	status, listRes := request("GET", "/receipts", "", "", &organization)
	if status != 200 {
		t.Fatalf("GET /receipts returned %d: %+v", status, listRes)
	}
	items, ok := listRes["items"].([]any)
	if !ok || len(items) == 0 {
		t.Fatalf("expected non-empty items list in /receipts, got: %+v", listRes)
	}

	// Filter by document_id
	status, filteredRes := request("GET", "/receipts?document_id="+order, "", "", &organization)
	if status != 200 {
		t.Fatalf("GET /receipts?document_id returned %d", status)
	}
	filteredItems := filteredRes["items"].([]any)
	if len(filteredItems) != 1 {
		t.Fatalf("expected 1 receipt for order, got %d", len(filteredItems))
	}
	listedReceipt := filteredItems[0].(map[string]any)
	if listedReceipt["organization_id"] != organization || listedReceipt["document_id"] != order {
		t.Fatalf("receipt ownership mismatch: %+v", listedReceipt)
	}
	listedLines, ok := listedReceipt["items"].([]any)
	if !ok || len(listedLines) != 1 {
		t.Fatalf("receipt lines missing: %+v", listedReceipt)
	}
	listedLine := listedLines[0].(map[string]any)
	if listedLine["product_id"] != product || listedLine["accepted_milli"] != float64(2000) || listedLine["rejected_milli"] != float64(500) {
		t.Fatalf("receipt lines mismatch: %+v", listedLine)
	}
	for _, role := range []string{"organization_admin", "branch_manager", "viewer"} {
		_, err := pool.Exec(context.Background(), "UPDATE memberships SET role=$2,branch_ids=ARRAY[$3::uuid] WHERE organization_id=$1 AND subject='receipt-tester'", organization, role, branch)
		if err != nil {
			t.Fatal(err)
		}
		for _, path := range []string{"/receipts", "/receipts?limit=1&offset=0", "/receipts?document_id=" + order, "/receipts?document_type=purchase"} {
			status, result := request("GET", path, "", "", &organization)
			if status != 403 || result["items"] != nil {
				t.Fatalf("branch-scoped %s read populated history: %s => %d %+v", role, path, status, result)
			}
		}
	}
}

func TestDamagedTransferReceiptOnlyAcceptedIncreasesDestinationStock(t *testing.T) {
	pool, _, request, create := setupReceiptTest(t)

	organization := create("/organizations", `{"name":"Damaged Transfer Org","currency":"USD"}`, nil)
	branchA := create("/branches", `{"name":"Branch A","code":"BA01"}`, &organization)
	branchB := create("/branches", `{"name":"Branch B","code":"BB01"}`, &organization)
	sourceLoc := create("/locations", fmt.Sprintf(`{"name":"Source Shelf","kind":"shelf","branch_id":%q}`, branchA), &organization)
	destLoc := create("/locations", fmt.Sprintf(`{"name":"Dest Shelf","kind":"shelf","branch_id":%q}`, branchB), &organization)
	product := create("/products", `{"name":"Transfer Item","sku":"TRN-01","unit":"pc","safety_stock_milli":1000}`, &organization)
	configureTransferApproval(t, operationalFixture{pool: pool, org: organization, product: product, call: func(method, path string, body any, key string) (int, map[string]any) {
		return request(method, path, string(jsonBytes(body)), fmt.Sprintf("transfer-receiving-%d", time.Now().UnixNano()), &organization)
	}})

	// Opening stock at source = 5000
	_, _ = request("POST", "/inventory/adjustments", fmt.Sprintf(`{"location_id":%q,"product_id":%q,"quantity_milli":5000,"reason":"Opening stock"}`, sourceLoc, product), "adj-source-01", &organization)

	// Create and dispatch transfer for 5000
	transfer := create("/transfers", fmt.Sprintf(`{"source_location_id":%q,"destination_location_id":%q,"items":[{"product_id":%q,"quantity_milli":5000}]}`, sourceLoc, destLoc, product), &organization)
	approvalStatus, approval := request("POST", "/transfers/"+transfer+"/approve", `{"version":1,"step_index":0}`, "approve-transfer-0001", &organization)
	if approvalStatus != 200 {
		t.Fatal(approvalStatus, approval)
	}
	status, res := request("POST", "/transfers/"+transfer+"/dispatch", "{}", "disp-key-0001", &organization)
	if status != 200 {
		t.Fatalf("dispatch returned %d: %+v", status, res)
	}

	// Destination receives 3500 accepted, 1500 damaged in transit
	receiptPayload := fmt.Sprintf(`{"items":[{"product_id":%q,"quantity_milli":3500,"rejected_milli":1500,"rejection_reason":"Transit damage - broken seal"}]}`, product)
	status, res = request("POST", "/transfers/"+transfer+"/receive", receiptPayload, "recv-trn-0001", &organization)
	if status != 200 {
		t.Fatalf("receive returned %d: %+v", status, res)
	}
	if res["status"] != "completed" {
		t.Fatalf("expected completed status, got %v", res["status"])
	}

	// Destination stock must be exactly 3500
	var destHand int64
	err := pool.QueryRow(context.Background(), "SELECT on_hand_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", organization, destLoc, product).Scan(&destHand)
	if err != nil || destHand != 3500 {
		t.Fatalf("expected dest on_hand 3500, got %d err=%v", destHand, err)
	}

	// Verify goods_receipt_items
	var accepted, rejected int64
	var reason string
	err = pool.QueryRow(context.Background(), "SELECT accepted_milli,rejected_milli,rejection_reason FROM goods_receipt_items WHERE organization_id=$1 AND product_id=$2", organization, product).Scan(&accepted, &rejected, &reason)
	if err != nil || accepted != 3500 || rejected != 1500 || reason != "Transit damage - broken seal" {
		t.Fatalf("goods_receipt_items mismatch: accepted=%d rejected=%d reason=%q err=%v", accepted, rejected, reason, err)
	}
}
