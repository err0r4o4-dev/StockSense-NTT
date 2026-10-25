package application

import (
	"encoding/json"
	"net/http"
	"sort"
	"time"

	"github.com/go-chi/chi/v5"
	"stocksense/services/api/internal/modules/inventory"
)

// Stock health is evaluated per product/branch, across all its locations.
// Missing forecasting evidence never implies healthy stock.
type stockHealth struct {
	Branch       string                `json:"branch_id"`
	BranchName   string                `json:"branch_name"`
	Product      string                `json:"product_id"`
	SKU          string                `json:"sku"`
	Name         string                `json:"product_name"`
	Forecast     string                `json:"forecast_id,omitempty"`
	OnHand       int64                 `json:"on_hand_milli"`
	Reserved     int64                 `json:"reserved_milli"`
	Available    int64                 `json:"available_milli"`
	Safety       int64                 `json:"safety_stock_milli"`
	Severity     string                `json:"severity"`
	Reason       string                `json:"reason"`
	Basis        string                `json:"assessment_basis"`
	StockoutDate string                `json:"stockout_date,omitempty"`
	Projection   *inventory.Projection `json:"projection,omitempty"`
	EvaluatedAt  string                `json:"evaluated_at"`
}

type healthArrival struct {
	Date     string `json:"date"`
	Quantity int64  `json:"quantity_milli"`
}

func evaluateStockHealth(value *stockHealth, forecast forecastResult, incoming []healthArrival, today time.Time) {
	value.Available = value.OnHand - value.Reserved
	value.Severity = "unknown"
	value.Basis = "current_stock"
	value.Reason = "A current daily forecast is required to assess future stock risk."
	if value.Available == 0 {
		value.Severity = "critical"
		value.Reason = "No stock is available after reservations."
	} else if value.Available < value.Safety {
		value.Severity = "warning"
		value.Reason = "Available stock is below configured safety stock."
	}
	if len(forecast.Points) != 7 {
		return
	}
	demand := make([]int64, 7)
	for day, point := range forecast.Points {
		if point.Date != today.AddDate(0, 0, day).Format("2006-01-02") || point.Quantity < 0 || point.Quantity > inventory.MaxQuantity {
			return
		}
		demand[day] = point.Quantity
	}
	arrivals := []inventory.Arrival{}
	for _, arrival := range incoming {
		date, err := time.Parse("2006-01-02", arrival.Date)
		if err == nil && !date.Before(today) && arrival.Quantity > 0 {
			arrivals = append(arrivals, inventory.Arrival{Day: int(date.Sub(today) / (24 * time.Hour)), QuantityMilli: arrival.Quantity})
		}
	}
	projection := inventory.Project(value.OnHand, value.Reserved, demand, arrivals, value.Safety)
	value.Projection = &projection
	value.Basis = "forecast"
	if projection.FirstStockoutDay >= 0 {
		value.Severity = "critical"
		value.StockoutDate = today.AddDate(0, 0, projection.FirstStockoutDay).Format("2006-01-02")
		value.Reason = "Forecast demand exceeds available stock before confirmed incoming quantities."
	} else if value.Severity != "critical" {
		// Any dip below safety stock matters, even if a later delivery restores it.
		below := value.Available < value.Safety
		for _, balance := range projection.DailyMilli {
			below = below || balance < value.Safety
		}
		if below {
			value.Severity = "warning"
			value.Reason = "Available or projected stock is below configured safety stock."
		} else {
			value.Severity = "healthy"
			value.Reason = "Projected stock remains at or above safety stock."
		}
	}
}

// One database query fetches stock, latest evidence and confirmed arrivals. No
// worker call, per-row SQL query or artificial 500-product summary cap is used.
const stockHealthQuery = `WITH balances AS (
 SELECT i.organization_id,l.branch_id,i.product_id,sum(i.on_hand_milli)::bigint AS hand,sum(i.reserved_milli)::bigint AS reserved
 FROM inventory_balances i JOIN locations l ON l.organization_id=i.organization_id AND l.id=i.location_id
 WHERE i.organization_id=$1 AND (cardinality($2::uuid[])=0 OR l.branch_id=ANY($2::uuid[]))
 GROUP BY i.organization_id,l.branch_id,i.product_id
), latest AS (
 SELECT DISTINCT ON(f.branch_id,f.product_id) f.organization_id,f.branch_id,f.product_id,f.id,f.result
 FROM forecast_runs f WHERE f.organization_id=$1 AND (cardinality($2::uuid[])=0 OR f.branch_id=ANY($2::uuid[]))
 ORDER BY f.branch_id,f.product_id,f.created_at DESC,f.id DESC
), pairs AS (
 SELECT organization_id,branch_id,product_id FROM balances UNION SELECT organization_id,branch_id,product_id FROM latest
), incoming AS (
 SELECT p.organization_id,l.branch_id,i.product_id,p.expected_date AS date,i.quantity_milli-i.received_milli AS quantity_milli
 FROM purchase_orders p JOIN purchase_order_items i ON i.organization_id=p.organization_id AND i.purchase_order_id=p.id
 JOIN locations l ON l.organization_id=p.organization_id AND l.id=p.location_id
 WHERE p.organization_id=$1 AND p.status IN ('released','partially_received') AND (cardinality($2::uuid[])=0 OR l.branch_id=ANY($2::uuid[]))
 UNION ALL
 SELECT t.organization_id,l.branch_id,i.product_id,t.expected_date,i.quantity_milli-i.received_milli
 FROM transfer_orders t JOIN transfer_order_items i ON i.organization_id=t.organization_id AND i.transfer_order_id=t.id
 JOIN locations l ON l.organization_id=t.organization_id AND l.id=t.destination_location_id
 WHERE t.organization_id=$1 AND t.status IN ('in_transit','partially_received') AND t.expected_date IS NOT NULL AND (cardinality($2::uuid[])=0 OR l.branch_id=ANY($2::uuid[]))
), arrivals AS (
 SELECT organization_id,branch_id,product_id,jsonb_agg(jsonb_build_object('date',to_char(date,'YYYY-MM-DD'),'quantity_milli',quantity_milli)) AS items
 FROM incoming GROUP BY organization_id,branch_id,product_id
)
SELECT s.branch_id,b.name,s.product_id,p.sku,p.name,p.safety_stock_milli,COALESCE(i.hand,0),COALESCE(i.reserved,0),COALESCE(f.id::text,''),COALESCE(f.result,'{}'::jsonb),COALESCE(a.items,'[]'::jsonb)
FROM pairs s JOIN products p ON p.organization_id=s.organization_id AND p.id=s.product_id AND p.archived_at IS NULL
JOIN branches b ON b.organization_id=s.organization_id AND b.id=s.branch_id
LEFT JOIN balances i ON i.organization_id=s.organization_id AND i.branch_id=s.branch_id AND i.product_id=s.product_id
LEFT JOIN latest f ON f.organization_id=s.organization_id AND f.branch_id=s.branch_id AND f.product_id=s.product_id
LEFT JOIN arrivals a ON a.organization_id=s.organization_id AND a.branch_id=s.branch_id AND a.product_id=s.product_id
WHERE ($3='' OR s.branch_id::text=$3) AND ($4='' OR s.product_id::text=$4)`

func (session *session) stockHealth(branch, product string) ([]stockHealth, error) {
	if branch != "" {
		if err := session.branch(branch); err != nil {
			return nil, err
		}
	}
	if product != "" && !validID(product) {
		return nil, invalid("Invalid product.")
	}
	rows, err := session.tx.Query(session.ctx, stockHealthQuery, session.org, session.branches, branch, product)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []stockHealth{}
	now := time.Now().UTC()
	today := now.Truncate(24 * time.Hour)
	for rows.Next() {
		var item stockHealth
		var forecastJSON, arrivalJSON []byte
		if err := rows.Scan(&item.Branch, &item.BranchName, &item.Product, &item.SKU, &item.Name, &item.Safety, &item.OnHand, &item.Reserved, &item.Forecast, &forecastJSON, &arrivalJSON); err != nil {
			return nil, err
		}
		var forecast forecastResult
		var arrivals []healthArrival
		if err := json.Unmarshal(arrivalJSON, &arrivals); err != nil {
			return nil, err
		}
		// Invalid stored forecast evidence is unavailable; real stock thresholds still apply.
		if json.Unmarshal(forecastJSON, &forecast) != nil {
			forecast = forecastResult{}
		}
		item.EvaluatedAt = now.Format(time.RFC3339)
		evaluateStockHealth(&item, forecast, arrivals, today)
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rank := map[string]int{"critical": 0, "warning": 1, "unknown": 2, "healthy": 3}
	sort.Slice(items, func(i, j int) bool {
		a, b := items[i], items[j]
		if rank[a.Severity] != rank[b.Severity] {
			return rank[a.Severity] < rank[b.Severity]
		}
		if a.SKU != b.SKU {
			return a.SKU < b.SKU
		}
		if a.Product != b.Product {
			return a.Product < b.Product
		}
		return a.Branch < b.Branch
	})
	return items, nil
}

func summarizeStockHealth(items []stockHealth) map[string]int {
	result := map[string]int{"healthy_stock_count": 0, "warning_stock_count": 0, "critical_stock_count": 0, "unknown_stock_count": 0, "low_stock_count": 0, "stock_pair_count": len(items)}
	for _, item := range items {
		result[item.Severity+"_stock_count"]++
		if item.Severity == "critical" || item.Severity == "warning" {
			result["low_stock_count"]++
		}
	}
	return result
}

func (api *API) stockHealthRoutes(router chi.Router) {
	api.route(router, "GET", "/stock-health", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		items, err := session.stockHealth(request.URL.Query().Get("branch_id"), request.URL.Query().Get("product_id"))
		if err != nil {
			return nil, err
		}
		limit, offset := bounds(request)
		var next any
		end := min(len(items), offset+limit)
		if end < len(items) {
			next = end
		}
		return map[string]any{"items": items[min(offset, len(items)):end], "summary": summarizeStockHealth(items), "next_offset": next}, nil
	})
}
