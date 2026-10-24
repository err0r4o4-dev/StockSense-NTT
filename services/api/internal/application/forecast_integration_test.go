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

func TestLiveWorkerForecastRiskAndSimulation(t *testing.T) {
	databaseURL, workerURL, workerToken := os.Getenv("STOCKSENSE_TEST_DATABASE_URL"), os.Getenv("STOCKSENSE_TEST_WORKER_URL"), os.Getenv("AI_WORKER_TOKEN")
	if databaseURL == "" || workerURL == "" || workerToken == "" {
		t.Skip("real PostgreSQL and Python worker integration require explicit test configuration")
	}
	pool, err := pgxpool.New(context.Background(), databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	handler := New(pool, workerURL, workerToken, func(context.Context) string { return "forecast-integration-owner" }).Handler()
	organization := ""
	request := func(method, path string, body any) map[string]any {
		t.Helper()
		req := httptest.NewRequest(method, "/api/v1"+path, bytes.NewReader(jsonBytes(body)))
		req.Header.Set("X-Organization-ID", organization)
		req.Header.Set("Idempotency-Key", fmt.Sprintf("forecast-test-%d", time.Now().UnixNano()))
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, req)
		var result map[string]any
		if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		if response.Code >= 300 {
			t.Fatalf("%s status %d: %+v", path, response.Code, result)
		}
		return result
	}
	organization = request("POST", "/organizations", map[string]any{"name": "Forecast integration", "currency": "THB"})["id"].(string)
	branch := request("POST", "/branches", map[string]any{"name": "Forecast branch", "code": "FB"})["id"].(string)
	location := request("POST", "/locations", map[string]any{"branch_id": branch, "name": "Shelf", "kind": "shelf"})["id"].(string)
	product := request("POST", "/products", map[string]any{"sku": "DEMAND", "name": "Demand", "unit": "unit", "safety_stock_milli": 1000})["id"].(string)
	request("POST", "/inventory/adjustments", map[string]any{"location_id": location, "product_id": product, "quantity_milli": 2000, "reason": "Opening"})
	rows := []any{}
	for index := 0; index < 42; index++ {
		rows = append(rows, map[string]any{"source_id": fmt.Sprintf("forecast-row-%d", index), "branch_id": branch, "product_id": product, "date": time.Now().UTC().AddDate(0, 0, index-42).Format("2006-01-02"), "quantity_milli": 1000 + (index%7)*100})
	}
	request("POST", "/sales/import", map[string]any{"source": "explicit integration fixture", "rows": rows})
	forecast := request("POST", "/forecasts", map[string]any{"branch_id": branch, "product_id": product})
	result := forecast["result"].(map[string]any)
	if len(result["points"].([]any)) != 7 || result["model"] == nil {
		t.Fatal("forecast provenance/horizon missing")
	}
	risks := request("GET", "/risks?branch_id="+branch+"&product_id="+product, nil)["items"].([]any)
	if len(risks) != 1 || risks[0].(map[string]any)["severity"] != "critical" {
		t.Fatalf("risk not detected %+v", risks)
	}
	var beforeHand, beforeLedger int64
	_ = pool.QueryRow(context.Background(), "SELECT on_hand_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", organization, location, product).Scan(&beforeHand)
	_ = pool.QueryRow(context.Background(), "SELECT count(*) FROM inventory_movements WHERE organization_id=$1", organization).Scan(&beforeLedger)
	simulation := request("POST", "/simulations", map[string]any{"branch_id": branch, "product_id": product, "transfer_milli": 0, "purchase_milli": 10000, "arrival_day": 0})
	if simulation["result"].(map[string]any)["hypothetical"] != true {
		t.Fatal("simulation not labeled")
	}
	var afterHand, afterLedger int64
	_ = pool.QueryRow(context.Background(), "SELECT on_hand_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", organization, location, product).Scan(&afterHand)
	_ = pool.QueryRow(context.Background(), "SELECT count(*) FROM inventory_movements WHERE organization_id=$1", organization).Scan(&afterLedger)
	if beforeHand != afterHand || beforeLedger != afterLedger {
		t.Fatal("simulation mutated stock")
	}
}
