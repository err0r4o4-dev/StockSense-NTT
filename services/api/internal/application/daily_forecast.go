package application

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// DailyForecastStats contains counts only; scheduled logs never contain sales,
// provider prompts, credentials or organization identifiers.
type DailyForecastStats struct {
	Organizations int  `json:"organizations"`
	Considered    int  `json:"considered"`
	Eligible      int  `json:"eligible"`
	Refreshed     int  `json:"refreshed"`
	AlreadyDone   int  `json:"already_done"`
	Skipped       int  `json:"skipped"`
	Failed        int  `json:"failed"`
	Preview       bool `json:"preview"`
}

// RefreshDailyForecasts is an internal capability for the IAM-invoked daily
// Lambda, never an unauthenticated HTTP route. It retains FORCE RLS and the
// restricted runtime role; every business read/write has an explicit tenant.
func (api *API) RefreshDailyForecasts(ctx context.Context, now time.Time, preview bool) (DailyForecastStats, error) {
	stats := DailyForecastStats{Preview: preview}
	if api.pool == nil {
		return stats, errors.New("daily forecast database unavailable")
	}
	// Copy the directory before starting tenant transactions so even a pool of
	// one connection remains usable. Organizations are deliberately outside RLS.
	rows, err := api.pool.Query(ctx, "SELECT id::text FROM organizations ORDER BY id")
	if err != nil {
		return stats, errors.New("daily forecast organization lookup failed")
	}
	orgs := []string{}
	for rows.Next() {
		var org string
		if err = rows.Scan(&org); err != nil {
			break
		}
		orgs = append(orgs, org)
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	if err != nil {
		return stats, errors.New("daily forecast organization lookup failed")
	}
	nextExplanation := time.Time{}
	for _, org := range orgs {
		if ctx.Err() != nil {
			return stats, errors.New("daily forecast deadline reached")
		}
		stats.Organizations++
		if err := api.refreshDailyOrganization(ctx, org, now, &stats, &nextExplanation); err != nil {
			return stats, err
		}
	}
	if stats.Failed > 0 {
		return stats, fmt.Errorf("daily forecast failed for %d series; retry required", stats.Failed)
	}
	return stats, nil
}

func (api *API) refreshDailyOrganization(ctx context.Context, org string, now time.Time, stats *DailyForecastStats, nextExplanation *time.Time) error {
	tx, err := api.pool.Begin(ctx)
	if err != nil {
		return errors.New("daily forecast tenant lookup failed")
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "SELECT set_config('app.organization_id',$1,true)", org); err != nil {
		return errors.New("daily forecast tenant scope failed")
	}
	rows, err := tx.Query(ctx, `SELECT DISTINCT s.branch_id::text,s.product_id::text FROM sales_records s
JOIN products p ON p.organization_id=s.organization_id AND p.id=s.product_id AND p.archived_at IS NULL
WHERE s.organization_id=$1 AND s.date<$2::date ORDER BY s.branch_id::text,s.product_id::text`, org, now.UTC().Format("2006-01-02"))
	if err != nil {
		return errors.New("daily forecast series lookup failed")
	}
	pairs := [][2]string{}
	for rows.Next() {
		var pair [2]string
		if err = rows.Scan(&pair[0], &pair[1]); err != nil {
			break
		}
		pairs = append(pairs, pair)
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	if err != nil {
		return errors.New("daily forecast series lookup failed")
	}
	// This read transaction has no business writes and is closed before work.
	if err = tx.Rollback(ctx); err != nil && !errors.Is(err, pgx.ErrTxClosed) {
		return errors.New("daily forecast tenant lookup failed")
	}
	for _, pair := range pairs {
		if ctx.Err() != nil {
			return errors.New("daily forecast deadline reached")
		}
		stats.Considered++
		status, err := api.refreshDailyPair(ctx, org, pair[0], pair[1], now, stats.Preview, nextExplanation)
		if err != nil {
			var failure *fault
			if errors.As(err, &failure) && failure.status == 422 {
				stats.Skipped++
				continue
			}
			stats.Failed++
			continue
		}
		switch status {
		case "eligible":
			stats.Eligible++
		case "refreshed":
			stats.Eligible++
			stats.Refreshed++
		case "already_done":
			stats.AlreadyDone++
		}
	}
	return nil
}

func (api *API) refreshDailyPair(ctx context.Context, org, branch, product string, now time.Time, preview bool, nextExplanation *time.Time) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 100*time.Second)
	defer cancel()
	tx, err := api.pool.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "SELECT set_config('app.organization_id',$1,true)", org); err != nil {
		return "", err
	}
	s := &session{ctx: ctx, tx: tx, org: org, actor: "system:daily-forecast", role: "organization_admin"}
	if !preview {
		// Share the mutation lock with sales imports and inventory operations.
		if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1,0))", org); err != nil {
			return "", err
		}
		var done bool
		if err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM idempotency_records WHERE organization_id=$1 AND key=$2)", org, dailyForecastKey(now, branch, product)).Scan(&done); err != nil {
			return "", err
		}
		if done {
			return "already_done", nil
		}
	}
	value, err := api.createForecast(s, branch, product, now, true, preview)
	if err != nil {
		return "", err
	}
	if preview {
		return "eligible", nil
	}
	// Store bounded model evidence with the forecast. An explanation failure
	// rolls back this series so retries cannot leave an apparently complete day.
	if delay := time.Until(*nextExplanation); delay > 0 {
		timer := time.NewTimer(delay)
		defer timer.Stop()
		select {
		case <-ctx.Done():
			return "", ctx.Err()
		case <-timer.C:
		}
	}
	*nextExplanation = time.Now().Add(6 * time.Second)
	explanation, err := api.explainForecast(s, branch, product)
	if err != nil {
		return "", err
	}
	var forecast struct {
		ID string `json:"id"`
	}
	if err = json.Unmarshal(jsonBytes(value), &forecast); err != nil || !validID(forecast.ID) {
		return "", errors.New("invalid saved daily forecast")
	}
	if _, err = tx.Exec(ctx, "UPDATE forecast_runs SET result=jsonb_set(result,'{daily_explanation}',$3::jsonb) WHERE organization_id=$1 AND id=$2", org, forecast.ID, jsonBytes(explanation)); err != nil {
		return "", err
	}
	// Older staging schemas predate persisted alert tables. Risk queries still
	// calculate from the new forecast; reconcile persisted alerts when present.
	var alertsPresent bool
	if err = tx.QueryRow(ctx, "SELECT to_regclass('public.stock_alerts') IS NOT NULL").Scan(&alertsPresent); err != nil {
		return "", err
	}
	if alertsPresent {
		if err = s.reconcileStockAlerts(); err != nil {
			return "", err
		}
	}
	if _, err = tx.Exec(ctx, "INSERT INTO idempotency_records(organization_id,key,actor,action,request_hash,response) VALUES($1,$2,$3,$4,$5,$6)", org, dailyForecastKey(now, branch, product), s.actor, "daily.forecast", now.UTC().Format("2006-01-02"), jsonBytes(map[string]any{"forecast_id": forecast.ID})); err != nil {
		return "", err
	}
	if _, err = tx.Exec(ctx, "INSERT INTO audit_events(organization_id,actor,action,resource_id) VALUES($1,$2,'daily.forecast',$3)", org, s.actor, forecast.ID); err != nil {
		return "", err
	}
	if _, err = tx.Exec(ctx, "INSERT INTO outbox_events(organization_id,event_type,payload) VALUES($1,'daily.forecast',$2)", org, jsonBytes(map[string]any{"resource_path": "/api/v1/forecasts", "resource_audiences": []string{"all", branch}})); err != nil {
		return "", err
	}
	if err = tx.Commit(ctx); err != nil {
		return "", err
	}
	return "refreshed", nil
}

func dailyForecastKey(now time.Time, branch, product string) string {
	return "daily-forecast:" + now.UTC().Format("2006-01-02") + ":" + branch + ":" + product
}
