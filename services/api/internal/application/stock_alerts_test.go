package application

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

func TestStockAlertsLifecycleAndAcknowledgment(t *testing.T) {
	f := newOperationalFixture(t)
	ctx := context.Background()
	if _, err := f.pool.Exec(ctx, "UPDATE products SET safety_stock_milli=12000 WHERE organization_id=$1 AND id=$2", f.org, f.product); err != nil {
		t.Fatal(err)
	}
	refresh := func() map[string]any {
		t.Helper()
		status, result := f.call("POST", "/stock-alerts/evaluate", map[string]any{}, "")
		if status != 200 {
			t.Fatalf("evaluate: %d %+v", status, result)
		}
		return result
	}
	first := refresh()["items"].([]any)
	if len(first) != 1 || first[0].(map[string]any)["severity"] != "warning" {
		t.Fatalf("warning missing: %+v", first)
	}
	id := first[0].(map[string]any)["id"].(string)
	if next := refresh()["items"].([]any); next[0].(map[string]any)["id"] != id {
		t.Fatal("refresh duplicated alert")
	}
	status, result := f.call("POST", "/stock-alerts/"+id+"/acknowledge", map[string]any{}, "acknowledge-stock-alert")
	if status != 200 {
		t.Fatalf("ack: %d %+v", status, result)
	}
	if count := refresh()["unread_count"]; count != float64(0) {
		t.Fatalf("ack not persisted: %v", count)
	}
	status, result = f.call("POST", "/inventory/adjustments", map[string]any{"location_id": f.location, "product_id": f.product, "quantity_milli": -10000, "reason": "Empty stock"}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	status, result = f.call("GET", "/stock-alerts", nil, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	next := result["items"].([]any)
	if len(next) != 1 || next[0].(map[string]any)["severity"] != "critical" || next[0].(map[string]any)["id"] == id {
		t.Fatalf("escalation missing: %+v", next)
	}
	if count := refresh()["unread_count"]; count != float64(1) {
		t.Fatalf("escalation should be unread: %v", count)
	}
	status, result = f.call("POST", "/inventory/adjustments", map[string]any{"location_id": f.location, "product_id": f.product, "quantity_milli": 20000, "reason": "Stock restored"}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	if items := refresh()["items"].([]any); len(items) != 0 {
		t.Fatalf("threshold recovery did not close alert: %+v", items)
	}
	var history int
	if err := f.pool.QueryRow(ctx, "SELECT count(*) FROM stock_alerts WHERE organization_id=$1 AND resolved_at IS NOT NULL", f.org).Scan(&history); err != nil || history != 2 {
		t.Fatalf("history %d %v", history, err)
	}
}

func TestStockHealthBranchScopeAndMissingEvidence(t *testing.T) {
	f := newOperationalFixture(t)
	status, result := f.call("GET", "/stock-health", nil, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	items := result["items"].([]any)
	if len(items) != 1 || items[0].(map[string]any)["severity"] != "unknown" {
		t.Fatalf("unassessed stock: %+v", result)
	}
	summary := result["summary"].(map[string]any)
	if summary["unknown_stock_count"] != float64(1) {
		t.Fatalf("unknown count: %+v", summary)
	}
	foreign := newOperationalFixture(t)
	status, _ = f.call("GET", "/stock-health?branch_id="+foreign.branch, nil, "")
	if status < 400 {
		t.Fatal("foreign branch accepted")
	}
	if _, err := f.pool.Exec(context.Background(), "UPDATE memberships SET branch_ids=ARRAY[$2::uuid] WHERE organization_id=$1 AND subject='inventory-count-test-owner'", f.org, f.branch); err != nil {
		t.Fatal(err)
	}
	status, result = f.call("GET", "/stock-health", nil, "")
	if status != 200 || len(result["items"].([]any)) != 1 {
		t.Fatal(status, result)
	}
}

func TestInventoryIncludesBranchStockHealth(t *testing.T) {
	f := newOperationalFixture(t)
	if _, err := f.pool.Exec(context.Background(), "UPDATE products SET safety_stock_milli=12000 WHERE organization_id=$1 AND id=$2", f.org, f.product); err != nil {
		t.Fatal(err)
	}
	status, result := f.call("GET", "/inventory", nil, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	item := result["items"].([]any)[0].(map[string]any)
	if item["branch_stock_severity"] != "warning" {
		t.Fatalf("missing authoritative branch stock risk: %+v", item)
	}
}

func TestStockAlertsTenantBranchAndPersonalAcknowledgment(t *testing.T) {
	f := newOperationalFixture(t)
	ctx := context.Background()
	status, result := f.call("POST", "/inventory/adjustments", map[string]any{"location_id": f.location, "product_id": f.product, "quantity_milli": -10000, "reason": "Empty"}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	status, result = f.call("GET", "/stock-alerts", nil, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	id := result["items"].([]any)[0].(map[string]any)["id"].(string)
	if _, err := f.pool.Exec(ctx, "INSERT INTO users(subject) VALUES('stock-alert-second-viewer') ON CONFLICT DO NOTHING"); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, "INSERT INTO memberships(organization_id,subject,role) VALUES($1,'stock-alert-second-viewer','viewer')", f.org); err != nil {
		t.Fatal(err)
	}
	call := func(org, method, path string) (int, map[string]any) {
		t.Helper()
		handler := New(f.pool, "", "", func(context.Context) string { return "stock-alert-second-viewer" }).Handler()
		req := httptest.NewRequest(method, "/api/v1"+path, bytes.NewBufferString("{}"))
		req.Header.Set("X-Organization-ID", org)
		req.Header.Set("Idempotency-Key", fmt.Sprintf("personal-alert-%d", time.Now().UnixNano()))
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, req)
		var payload map[string]any
		if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
			t.Fatal(err)
		}
		return response.Code, payload
	}
	status, result = call(f.org, "POST", "/stock-alerts/"+id+"/acknowledge")
	if status != 200 {
		t.Fatal(status, result)
	}
	status, result = f.call("GET", "/stock-alerts", nil, "")
	if status != 200 || result["unread_count"] != float64(1) {
		t.Fatalf("another actor's ack hid this alert: %d %+v", status, result)
	}
	var otherBranch string
	if err := f.pool.QueryRow(ctx, "INSERT INTO branches(organization_id,code,name) VALUES($1,'OTHER','Forbidden branch') RETURNING id", f.org).Scan(&otherBranch); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, "UPDATE memberships SET branch_ids=ARRAY[$2::uuid] WHERE organization_id=$1 AND subject='stock-alert-second-viewer'", f.org, otherBranch); err != nil {
		t.Fatal(err)
	}
	status, result = call(f.org, "GET", "/stock-alerts")
	if status != 200 || len(result["items"].([]any)) != 0 || result["unread_count"] != float64(0) {
		t.Fatal(status, result)
	}
	status, _ = call(f.org, "POST", "/stock-alerts/"+id+"/acknowledge")
	if status != 403 {
		t.Fatalf("forbidden branch ack: %d", status)
	}
	foreign := newOperationalFixture(t)
	status, _ = foreign.call("POST", "/stock-alerts/"+id+"/acknowledge", map[string]any{}, "")
	if status != 404 {
		t.Fatalf("foreign alert acknowledgment: %d", status)
	}
}

func TestStockHealthSummaryDoesNotTruncateAt500(t *testing.T) {
	f := newOperationalFixture(t)
	ctx := context.Background()
	_, err := f.pool.Exec(ctx, `WITH p AS (INSERT INTO products(organization_id,sku,name,safety_stock_milli)
 SELECT $1,'BULK-'||n,'Bulk stock',1000 FROM generate_series(1,505) n RETURNING id,organization_id)
 INSERT INTO inventory_balances(organization_id,location_id,product_id,on_hand_milli)
 SELECT organization_id,$2,id,500 FROM p`, f.org, f.location)
	if err != nil {
		t.Fatal(err)
	}
	status, result := f.call("GET", "/stock-health?limit=20", nil, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	if len(result["items"].([]any)) != 20 || result["summary"].(map[string]any)["warning_stock_count"] != float64(505) || result["summary"].(map[string]any)["stock_pair_count"] != float64(506) {
		t.Fatalf("truncated summary: %+v", result["summary"])
	}
	status, result = f.call("GET", "/dashboard", nil, "")
	if status != 200 || result["low_stock_count"] != float64(505) {
		t.Fatal(status, result)
	}
}

func TestStockAlertsForcedRLSAndRollbackEvidence(t *testing.T) {
	f := newOperationalFixture(t)
	ctx := context.Background()
	status, result := f.call("POST", "/inventory/adjustments", map[string]any{"location_id": f.location, "product_id": f.product, "quantity_milli": -10000, "reason": "Empty"}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	runtimeURL := os.Getenv("STOCKSENSE_TEST_RUNTIME_DATABASE_URL")
	if runtimeURL == "" {
		t.Skip("explicit restricted runtime login required")
	}
	pool, err := pgxpool.New(ctx, runtimeURL)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	var count int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM stock_alerts").Scan(&count); err != nil || count != 0 {
		t.Fatalf("RLS without tenant: %d %v", count, err)
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, "SELECT set_config('app.organization_id',$1,true)", f.org); err != nil {
		t.Fatal(err)
	}
	if err := tx.QueryRow(ctx, "SELECT count(*) FROM stock_alerts").Scan(&count); err != nil || count != 1 {
		t.Fatalf("RLS with tenant: %d %v", count, err)
	}
	tx.Rollback(ctx)
	if _, err := pool.Exec(ctx, "DELETE FROM stock_alerts"); err == nil || !strings.Contains(err.Error(), "permission denied") {
		t.Fatalf("runtime can delete alert history: %v", err)
	}
	down, err := os.ReadFile("../../migrations/000019_stock_alerts.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	txOwner, err := f.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer txOwner.Rollback(ctx)
	if _, err := txOwner.Exec(ctx, string(down)); err == nil || !strings.Contains(err.Error(), "55000") {
		t.Fatalf("rollback deleted history: %v", err)
	}
}

func TestStockHealthForecastTransitionsPersistWithoutStockChanges(t *testing.T) {
	f := newOperationalFixture(t)
	ctx := context.Background()
	if _, err := f.pool.Exec(ctx, "UPDATE products SET safety_stock_milli=4000 WHERE organization_id=$1 AND id=$2", f.org, f.product); err != nil {
		t.Fatal(err)
	}
	today := time.Now().UTC().Truncate(24 * time.Hour)
	forecast := forecastResult{}
	for day := 0; day < 7; day++ {
		forecast.Points = append(forecast.Points, forecastPoint{Date: today.AddDate(0, 0, day).Format("2006-01-02"), Quantity: 1000})
	}
	if _, err := f.pool.Exec(ctx, "INSERT INTO forecast_runs(organization_id,branch_id,product_id,result) VALUES($1,$2,$3,$4)", f.org, f.branch, f.product, jsonBytes(forecast)); err != nil {
		t.Fatal(err)
	}
	status, result := f.call("POST", "/stock-alerts/evaluate", map[string]any{}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	items := result["items"].([]any)
	if len(items) != 1 || items[0].(map[string]any)["severity"] != "warning" {
		t.Fatal(result)
	}
	snapshot := items[0].(map[string]any)["snapshot"].(map[string]any)
	if snapshot["assessment_basis"] != "forecast" || snapshot["projection"].(map[string]any)["ending_milli"] != float64(3000) {
		t.Fatal(snapshot)
	}
	// A newer forecast clears risk without changing the saved physical balance.
	for day := range forecast.Points {
		forecast.Points[day].Quantity = 0
	}
	if _, err := f.pool.Exec(ctx, "INSERT INTO forecast_runs(organization_id,branch_id,product_id,result,created_at) VALUES($1,$2,$3,$4,clock_timestamp()+interval '1 second')", f.org, f.branch, f.product, jsonBytes(forecast)); err != nil {
		t.Fatal(err)
	}
	status, result = f.call("POST", "/stock-alerts/evaluate", map[string]any{}, "")
	if status != 200 || len(result["items"].([]any)) != 0 {
		t.Fatal(status, result)
	}
	var resolution string
	if err := f.pool.QueryRow(ctx, "SELECT resolution FROM stock_alerts WHERE organization_id=$1", f.org).Scan(&resolution); err != nil || resolution != "risk_cleared" {
		t.Fatalf("forecast recovery: %s %v", resolution, err)
	}
	status, result = f.call("GET", "/stock-health", nil, "")
	if status != 200 || result["summary"].(map[string]any)["healthy_stock_count"] != float64(1) {
		t.Fatal(status, result)
	}
}

func TestStockAlertsRollbackGuardSeesHistoryAsNonSuperuserOwner(t *testing.T) {
	f := newOperationalFixture(t)
	ctx := context.Background()
	tx, err := f.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	role := pgx.Identifier{fmt.Sprintf("stock_alert_migration_owner_%d", time.Now().UnixNano())}.Sanitize()
	schema := pgx.Identifier{fmt.Sprintf("stock_alert_rollback_%d", time.Now().UnixNano())}.Sanitize()
	_, err = tx.Exec(ctx, "CREATE ROLE "+role+" NOLOGIN NOSUPERUSER NOBYPASSRLS; CREATE SCHEMA "+schema+" AUTHORIZATION "+role+"; SET LOCAL search_path TO "+schema+`; CREATE TABLE stock_alerts(id integer); INSERT INTO stock_alerts VALUES(1); CREATE TABLE stock_alert_acknowledgments(id integer);
 ALTER TABLE stock_alerts ENABLE ROW LEVEL SECURITY; ALTER TABLE stock_alerts FORCE ROW LEVEL SECURITY; CREATE POLICY invisible_history ON stock_alerts USING(false); ALTER TABLE stock_alerts OWNER TO `+role+`; ALTER TABLE stock_alert_acknowledgments OWNER TO `+role+`; SET LOCAL ROLE `+role)
	if err != nil {
		t.Fatal(err)
	}
	down, err := os.ReadFile("../../migrations/000019_stock_alerts.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, string(down)); err == nil || !strings.Contains(err.Error(), "55000") {
		t.Fatalf("non-superuser owner lost RLS-hidden history on downgrade: %v", err)
	}
}
