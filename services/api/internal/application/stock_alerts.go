package application

import (
	"encoding/json"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
)

// All mutation routes already hold the organization advisory lock. Alert
// reconciliation shares that transaction with stock, audit and outbox writes.
func (session *session) reconcileStockAlerts() error {
	items, err := session.stockHealth("", "")
	if err != nil {
		return err
	}
	rows, err := session.tx.Query(session.ctx, `SELECT id::text,branch_id::text,product_id::text,severity FROM stock_alerts
 WHERE organization_id=$1 AND resolved_at IS NULL AND (cardinality($2::uuid[])=0 OR branch_id=ANY($2::uuid[]))`, session.org, session.branches)
	if err != nil {
		return err
	}
	type activeAlert struct{ id, severity string }
	active := map[string]activeAlert{}
	for rows.Next() {
		var id, branch, product, severity string
		if err := rows.Scan(&id, &branch, &product, &severity); err != nil {
			rows.Close()
			return err
		}
		active[branch+":"+product] = activeAlert{id, severity}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	resolve := func(id, reason string) error {
		_, err := session.tx.Exec(session.ctx, "UPDATE stock_alerts SET resolved_at=now(),updated_at=now(),resolution=$3 WHERE organization_id=$1 AND id=$2", session.org, id, reason)
		return err
	}
	for _, item := range items {
		key := item.Branch + ":" + item.Product
		old, exists := active[key]
		delete(active, key)
		alerting := item.Severity == "warning" || item.Severity == "critical"
		if exists && (!alerting || old.severity != item.Severity) {
			reason := "risk_cleared"
			if item.Severity == "unknown" {
				reason = "unassessed"
			} else if alerting {
				reason = "severity_changed"
			}
			if err := resolve(old.id, reason); err != nil {
				return err
			}
			exists = false
		}
		if !alerting {
			continue
		}
		snapshot, err := json.Marshal(item)
		if err != nil {
			return err
		}
		if exists {
			_, err = session.tx.Exec(session.ctx, "UPDATE stock_alerts SET snapshot=$3,updated_at=now() WHERE organization_id=$1 AND id=$2", session.org, old.id, snapshot)
		} else {
			_, err = session.tx.Exec(session.ctx, "INSERT INTO stock_alerts(organization_id,branch_id,product_id,severity,snapshot) VALUES($1,$2,$3,$4,$5)", session.org, item.Branch, item.Product, item.Severity, snapshot)
		}
		if err != nil {
			return err
		}
	}
	for _, old := range active {
		if err := resolve(old.id, "no_longer_assessed"); err != nil {
			return err
		}
	}
	return nil
}

func affectsStockHealth(path string) bool {
	for _, prefix := range []string{"/api/v1/inventory/adjustments", "/api/v1/inventory/counts", "/api/v1/inventory/snapshots", "/api/v1/forecasts", "/api/v1/products", "/api/v1/purchase-orders", "/api/v1/transfers", "/api/v1/replenishments"} {
		if path == prefix || strings.HasPrefix(path, prefix+"/") {
			return true
		}
	}
	return false
}

func (session *session) stockAlerts(history bool, limit, offset int) (any, error) {
	// Acknowledgment is per signed-in membership, never a shared browser flag.
	result, err := session.list(`SELECT a.id,a.organization_id,a.branch_id,a.product_id,a.severity,a.snapshot,a.created_at,a.updated_at,a.resolved_at,a.resolution,k.acknowledged_at
 FROM stock_alerts a LEFT JOIN stock_alert_acknowledgments k ON k.organization_id=a.organization_id AND k.alert_id=a.id AND k.subject=$3
 WHERE a.organization_id=$1 AND (cardinality($2::uuid[])=0 OR a.branch_id=ANY($2::uuid[])) AND ($4 OR a.resolved_at IS NULL)
 ORDER BY (a.resolved_at IS NOT NULL),CASE a.severity WHEN 'critical' THEN 0 ELSE 1 END,a.created_at DESC,a.id
 LIMIT $5 OFFSET $6`, session.org, session.branches, session.actor, history, limit+1, offset)
	if err != nil {
		return nil, err
	}
	value := result.(map[string]any)
	items := value["items"].([]json.RawMessage)
	var next any
	if len(items) > limit {
		items = items[:limit]
		next = offset + limit
	}
	value["items"] = items
	value["next_offset"] = next
	var unread int
	if err := session.tx.QueryRow(session.ctx, `SELECT count(*) FROM stock_alerts a WHERE a.organization_id=$1 AND a.resolved_at IS NULL
 AND (cardinality($2::uuid[])=0 OR a.branch_id=ANY($2::uuid[]))
 AND NOT EXISTS(SELECT 1 FROM stock_alert_acknowledgments k WHERE k.organization_id=a.organization_id AND k.alert_id=a.id AND k.subject=$3)`, session.org, session.branches, session.actor).Scan(&unread); err != nil {
		return nil, err
	}
	value["unread_count"] = unread
	return value, nil
}

func (api *API) stockAlertRoutes(router chi.Router) {
	api.route(router, "GET", "/stock-alerts", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		history := request.URL.Query().Get("history")
		if history != "" && history != "true" && history != "false" {
			return nil, invalid("Invalid alert history filter.")
		}
		limit, offset := bounds(request)
		return session.stockAlerts(history == "true", limit, offset)
	})
	api.route(router, "POST", "/stock-alerts/evaluate", "read", func(session *session, _ *http.Request, data []byte) (any, error) {
		if err := decode(data, &struct{}{}); err != nil {
			return nil, err
		}
		if err := session.reconcileStockAlerts(); err != nil {
			return nil, err
		}
		return session.stockAlerts(false, 100, 0)
	})
	api.route(router, "POST", "/stock-alerts/{id}/acknowledge", "read", func(session *session, request *http.Request, data []byte) (any, error) {
		if err := decode(data, &struct{}{}); err != nil {
			return nil, err
		}
		id := chi.URLParam(request, "id")
		if !validID(id) {
			return nil, invalid("Invalid alert identifier.")
		}
		var branch string
		if err := session.tx.QueryRow(session.ctx, "SELECT branch_id::text FROM stock_alerts WHERE organization_id=$1 AND id=$2", session.org, id).Scan(&branch); err != nil {
			return nil, err
		}
		if err := session.branch(branch); err != nil {
			return nil, err
		}
		_, err := session.tx.Exec(session.ctx, "INSERT INTO stock_alert_acknowledgments(organization_id,alert_id,subject) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", session.org, id, session.actor)
		if err != nil {
			return nil, err
		}
		return session.object("SELECT alert_id,acknowledged_at,$4::uuid AS branch_id FROM stock_alert_acknowledgments WHERE organization_id=$1 AND alert_id=$2 AND subject=$3", session.org, id, session.actor, branch)
	})
}
