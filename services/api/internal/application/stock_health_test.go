package application

import (
	"testing"
	"time"
)

func TestStockHealthThresholdsAndMissingForecast(t *testing.T) {
	today := time.Date(2026, 10, 25, 0, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		name                   string
		hand, reserved, safety int64
		want                   string
	}{
		{"empty", 0, 0, 1000, "critical"}, {"all reserved", 5000, 5000, 1000, "critical"},
		{"below threshold", 1999, 1000, 1000, "warning"}, {"at threshold without forecast", 2000, 1000, 1000, "unknown"},
		{"no forecast or threshold", 5000, 0, 0, "unknown"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			value := stockHealth{OnHand: tc.hand, Reserved: tc.reserved, Safety: tc.safety}
			evaluateStockHealth(&value, forecastResult{}, nil, today)
			if value.Severity != tc.want || value.Available != tc.hand-tc.reserved {
				t.Fatalf("unexpected health: %+v", value)
			}
		})
	}
}

func TestStockHealthForecastArrivalAndStaleEvidence(t *testing.T) {
	today := time.Date(2026, 10, 25, 0, 0, 0, 0, time.UTC)
	forecast := forecastResult{}
	for day := 0; day < 7; day++ {
		forecast.Points = append(forecast.Points, forecastPoint{Date: today.AddDate(0, 0, day).Format("2006-01-02"), Quantity: 1000})
	}
	value := stockHealth{OnHand: 2000, Safety: 1000}
	evaluateStockHealth(&value, forecast, nil, today)
	if value.Severity != "critical" || value.StockoutDate != "2026-10-27" {
		t.Fatalf("stockout: %+v", value)
	}
	value = stockHealth{OnHand: 2000, Safety: 1000}
	evaluateStockHealth(&value, forecast, []healthArrival{{Date: "2026-10-26", Quantity: 7000}}, today)
	if value.Severity != "healthy" || value.Available != 2000 {
		t.Fatalf("incoming must only affect projection: %+v", value)
	}
	value = stockHealth{OnHand: 2000, Safety: 1000}
	evaluateStockHealth(&value, forecast, nil, today.AddDate(0, 0, 8))
	if value.Severity != "unknown" {
		t.Fatalf("stale forecast treated as healthy: %+v", value)
	}
}

func TestStockHealthDetectsSafetyDipBeforeLaterRecovery(t *testing.T) {
	today := time.Date(2026, 10, 25, 0, 0, 0, 0, time.UTC)
	forecast := forecastResult{}
	for day := 0; day < 7; day++ {
		forecast.Points = append(forecast.Points, forecastPoint{Date: today.AddDate(0, 0, day).Format("2006-01-02"), Quantity: 1000})
	}
	value := stockHealth{OnHand: 2500, Safety: 2000}
	evaluateStockHealth(&value, forecast, []healthArrival{{Date: "2026-10-26", Quantity: 10000}}, today)
	if value.Severity != "warning" || value.Projection.EndingMilli < value.Safety {
		t.Fatalf("early safety dip lost: %+v", value)
	}
	value = stockHealth{OnHand: 0, Safety: 0}
	evaluateStockHealth(&value, forecast, []healthArrival{{Date: "2026-10-25", Quantity: 10000}}, today)
	if value.Severity != "critical" || value.Available != 0 {
		t.Fatalf("inbound made empty stock sellable: %+v", value)
	}
	forecast.Points[2].Quantity = -1
	value = stockHealth{OnHand: 10000}
	evaluateStockHealth(&value, forecast, nil, today)
	if value.Severity != "unknown" || value.Projection != nil {
		t.Fatalf("invalid evidence accepted: %+v", value)
	}
}
