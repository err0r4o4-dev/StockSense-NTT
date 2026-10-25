package application

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Catches a scheduled pass that mixes tenants, includes today's partial sales,
// repeats paid inference on replay, or changes operational stock.
func TestDailyForecastRefreshIsScopedCompleteAndReplaySafe(t *testing.T) {
	a, b := newOperationalFixture(t), newOperationalFixture(t)
	now := time.Now().UTC()
	for _, f := range []operationalFixture{a, b} {
		rows := []any{}
		for day := -28; day <= 0; day++ {
			qty := 1000
			if day == 0 {
				qty = 900000
			}
			rows = append(rows, map[string]any{"source_id": f.org + time.Duration(day).String(), "branch_id": f.branch, "product_id": f.product, "date": now.AddDate(0, 0, day).Format("2006-01-02"), "quantity_milli": qty})
		}
		if status, result := f.call("POST", "/sales/import", map[string]any{"source": "daily-test", "rows": rows}, ""); status != 200 {
			t.Fatal(status, result)
		}
	}
	var forecasts, explanations atomic.Int32
	worker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer daily-test-token" {
			t.Error("worker authentication lost")
		}
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/explain" {
			explanations.Add(1)
			_ = json.NewEncoder(w).Encode(map[string]any{"fact_ids": []string{"forecast_total_milli"}, "caveat_codes": []string{}, "provider": "bedrock", "model_id": "test-model", "prompt_version": "evidence-selection-v1", "input_sha256": "test-digest", "generated_at": now.Format(time.RFC3339)})
			return
		}
		forecasts.Add(1)
		var body struct {
			Series []forecastPoint `json:"series"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		if len(body.Series) != 28 || body.Series[len(body.Series)-1].Date != now.AddDate(0, 0, -1).Format("2006-01-02") {
			t.Errorf("incomplete cutoff: %+v", body.Series)
		}
		points := []forecastPoint{}
		for day := 0; day < 7; day++ {
			points = append(points, forecastPoint{now.AddDate(0, 0, day).Format("2006-01-02"), 1000})
		}
		_ = json.NewEncoder(w).Encode(forecastResult{Model: "daily-test", Version: "1", Points: points, TrainingRows: 28, GeneratedAt: now.Format(time.RFC3339)})
	}))
	defer worker.Close()
	runtimeURL := os.Getenv("STOCKSENSE_TEST_RUNTIME_DATABASE_URL")
	if runtimeURL == "" {
		t.Fatal("restricted runtime URL is required for daily RLS acceptance")
	}
	pool, err := pgxpool.New(context.Background(), runtimeURL)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	api := New(pool, worker.URL, "daily-test-token", func(context.Context) string { return "" })
	preview, err := api.RefreshDailyForecasts(context.Background(), now, true)
	if err != nil || preview.Eligible != 2 || forecasts.Load() != 0 || explanations.Load() != 0 {
		t.Fatalf("preview caused inference or missed eligibility: %+v %v", preview, err)
	}
	for attempt := 0; attempt < 2; attempt++ {
		stats, err := api.RefreshDailyForecasts(context.Background(), now, false)
		if err != nil {
			t.Fatal(err)
		}
		if attempt == 0 && stats.Refreshed != 2 {
			t.Fatalf("new daily forecasts: %+v", stats)
		}
		if attempt == 1 && stats.Refreshed != 0 {
			t.Fatalf("replay repeated forecasts: %+v", stats)
		}
	}
	if forecasts.Load() != 2 || explanations.Load() != 2 {
		t.Fatalf("worker replay: forecasts=%d explanations=%d", forecasts.Load(), explanations.Load())
	}
	for _, f := range []operationalFixture{a, b} {
		var count int
		var hand int64
		var saved []byte
		if err := f.pool.QueryRow(context.Background(), "SELECT count(*) FROM forecast_runs WHERE organization_id=$1", f.org).Scan(&count); err != nil || count != 1 {
			t.Fatalf("tenant forecast count %d: %v", count, err)
		}
		if err := f.pool.QueryRow(context.Background(), "SELECT on_hand_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", f.org, f.location, f.product).Scan(&hand); err != nil || hand != 10000 {
			t.Fatalf("stock changed %d: %v", hand, err)
		}
		if err := f.pool.QueryRow(context.Background(), "SELECT result->'daily_explanation' FROM forecast_runs WHERE organization_id=$1", f.org).Scan(&saved); err != nil || len(saved) == 0 {
			t.Fatalf("daily Bedrock evidence missing: %v", err)
		}
	}
}

func TestDailyForecastFailureRollsBackAndConcurrentReplayCommitsOnce(t *testing.T) {
	f := newOperationalFixture(t)
	now := time.Now().UTC()
	if status, result := f.call("POST", "/sales/import", map[string]any{"source": "retry", "rows": []any{
		map[string]any{"source_id": "yesterday", "branch_id": f.branch, "product_id": f.product, "date": now.AddDate(0, 0, -1).Format("2006-01-02"), "quantity_milli": 1000},
	}}, ""); status != 200 {
		t.Fatal(status, result)
	}
	var fail atomic.Bool
	fail.Store(true)
	worker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/explain" {
			if fail.Load() {
				w.WriteHeader(503)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"fact_ids": []string{"forecast_total_milli"}, "caveat_codes": []string{}, "provider": "bedrock", "model_id": "test", "prompt_version": "evidence-selection-v1", "input_sha256": "test"})
			return
		}
		points := []forecastPoint{}
		for day := 0; day < 7; day++ {
			points = append(points, forecastPoint{now.AddDate(0, 0, day).Format("2006-01-02"), 1000})
		}
		_ = json.NewEncoder(w).Encode(forecastResult{Model: "test", Version: "1", Points: points})
	}))
	defer worker.Close()
	api := New(f.pool, worker.URL, "test", nil)
	next := time.Time{}
	if _, err := api.refreshDailyPair(context.Background(), f.org, f.branch, f.product, now, false, &next); err == nil {
		t.Fatal("provider failure swallowed")
	}
	var count int
	if err := f.pool.QueryRow(context.Background(), "SELECT count(*) FROM forecast_runs WHERE organization_id=$1", f.org).Scan(&count); err != nil || count != 0 {
		t.Fatalf("failed pass left a forecast: %d %v", count, err)
	}
	fail.Store(false)
	results := make(chan string, 2)
	for attempt := 0; attempt < 2; attempt++ {
		go func() {
			next := time.Time{}
			status, err := api.refreshDailyPair(context.Background(), f.org, f.branch, f.product, now, false, &next)
			if err != nil {
				results <- "error"
			} else {
				results <- status
			}
		}()
	}
	statuses := map[string]int{}
	statuses[<-results]++
	statuses[<-results]++
	if statuses["refreshed"] != 1 || statuses["already_done"] != 1 {
		t.Fatalf("concurrent replay duplicated work: %+v", statuses)
	}
	if err := f.pool.QueryRow(context.Background(), "SELECT count(*) FROM audit_events WHERE organization_id=$1 AND action='daily.forecast'", f.org).Scan(&count); err != nil || count != 1 {
		t.Fatalf("daily audit duplicated: %d %v", count, err)
	}
}

// Catches turning stale/gapped history into an operational forecast or invoking
// either paid inference or the numerical worker during a read-only preflight.
func TestDailyForecastSkipsStaleGappedAndPreview(t *testing.T) {
	f := newOperationalFixture(t)
	now := time.Now().UTC()
	rows := []any{}
	for _, day := range []int{-4, -2, -1} {
		rows = append(rows, map[string]any{"source_id": time.Duration(day).String(), "branch_id": f.branch, "product_id": f.product, "date": now.AddDate(0, 0, day).Format("2006-01-02"), "quantity_milli": 1000})
	}
	if status, result := f.call("POST", "/sales/import", map[string]any{"source": "gapped", "rows": rows}, ""); status != 200 {
		t.Fatal(status, result)
	}
	var calls atomic.Int32
	worker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { calls.Add(1); w.WriteHeader(500) }))
	defer worker.Close()
	api := New(f.pool, worker.URL, "test-token", func(context.Context) string { return "" })
	for _, preview := range []bool{true, false} {
		stats, err := api.RefreshDailyForecasts(context.Background(), now, preview)
		if err != nil {
			t.Fatal(err)
		}
		if stats.Refreshed != 0 {
			t.Fatalf("gapped history forecast: %+v", stats)
		}
	}
	if calls.Load() != 0 {
		t.Fatal("gapped history called worker")
	}
}
