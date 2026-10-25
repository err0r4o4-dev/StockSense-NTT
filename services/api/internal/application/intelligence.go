package application

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"stocksense/services/api/internal/modules/inventory"
)

type forecastPoint struct {
	Date     string `json:"date"`
	Quantity int64  `json:"quantity_milli"`
}
type forecastResult struct {
	Model        string              `json:"model"`
	Version      string              `json:"model_version"`
	Metrics      map[string]*float64 `json:"metrics"`
	Points       []forecastPoint     `json:"points"`
	TrainingRows int                 `json:"training_rows"`
	GeneratedAt  string              `json:"generated_at"`
	Limitations  []string            `json:"limitations"`
}
type explanationResult struct {
	FactIDs          []string `json:"fact_ids"`
	CaveatCodes      []string `json:"caveat_codes"`
	Provider         string   `json:"provider"`
	ModelID          string   `json:"model_id"`
	PromptVersion    string   `json:"prompt_version"`
	InputSHA256      string   `json:"input_sha256"`
	LatencyMS        int      `json:"latency_ms"`
	InputTokens      int      `json:"input_tokens"`
	OutputTokens     int      `json:"output_tokens"`
	EstimatedCostUSD string   `json:"estimated_cost_usd"`
	GeneratedAt      string   `json:"generated_at"`
}
type risk struct {
	Branch      string               `json:"branch_id"`
	Product     string               `json:"product_id"`
	Forecast    string               `json:"forecast_id"`
	Name        string               `json:"product_name"`
	OnHand      int64                `json:"on_hand_milli"`
	Reserved    int64                `json:"reserved_milli"`
	Safety      int64                `json:"safety_stock_milli"`
	Demand      []int64              `json:"demand_milli"`
	Arrivals    []inventory.Arrival  `json:"arrivals"`
	Projection  inventory.Projection `json:"projection"`
	Severity    string               `json:"severity"`
	Reason      string               `json:"reason"`
	EvaluatedAt string               `json:"evaluated_at"`
}

func (api *API) intelligenceRoutes(router chi.Router) {
	api.route(router, "GET", "/forecasts", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		product, err := metadataProductFilter(session, request)
		if err != nil {
			return nil, err
		}
		limit, offset := bounds(request)
		return session.paginatedList("SELECT f.*,p.name AS product_name,b.name AS branch_name FROM forecast_runs f JOIN products p ON p.organization_id=f.organization_id AND p.id=f.product_id JOIN branches b ON b.organization_id=f.organization_id AND b.id=f.branch_id WHERE f.organization_id=$1 AND (cardinality($2::uuid[])=0 OR f.branch_id=ANY($2::uuid[])) AND ($5::uuid IS NULL OR f.product_id=$5) ORDER BY f.created_at DESC,f.id DESC LIMIT $3 OFFSET $4", limit, offset, session.org, session.branches, limit+1, offset, product)
	})
	api.route(router, "POST", "/forecasts", "plan", func(session *session, request *http.Request, data []byte) (any, error) {
		var input struct {
			Branch  string `json:"branch_id"`
			Product string `json:"product_id"`
		}
		if err := decode(data, &input); err != nil {
			return nil, err
		}
		return api.createForecast(session, input.Branch, input.Product, time.Now().UTC(), false, false)
	})
	api.route(router, "POST", "/forecast-explanations", "plan", func(session *session, request *http.Request, data []byte) (any, error) {
		var input struct {
			Branch  string `json:"branch_id"`
			Product string `json:"product_id"`
		}
		if err := decode(data, &input); err != nil {
			return nil, err
		}
		return api.explainForecast(session, input.Branch, input.Product)
	})
	api.route(router, "GET", "/risks", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		items, err := session.risks(request.URL.Query().Get("branch_id"), request.URL.Query().Get("product_id"))
		return map[string]any{"items": items}, err
	})
	api.route(router, "GET", "/recommendations", "read", func(session *session, request *http.Request, _ []byte) (any, error) {
		return session.recommendations(request.URL.Query().Get("branch_id"), request.URL.Query().Get("product_id"))
	})
}

func (session *session) risks(branch, product string) ([]risk, error) {
	if branch != "" {
		if err := session.branch(branch); err != nil {
			return nil, err
		}
	}
	if product != "" && !validID(product) {
		return nil, invalid("Invalid product.")
	}
	rows, err := session.tx.Query(session.ctx, `SELECT DISTINCT ON(f.branch_id,f.product_id) f.id,f.branch_id,f.product_id,p.name,p.safety_stock_milli,f.result
 FROM forecast_runs f JOIN products p ON p.organization_id=f.organization_id AND p.id=f.product_id
 WHERE f.organization_id=$1 AND ($2='' OR f.branch_id::text=$2) AND ($3='' OR f.product_id::text=$3)
 AND (cardinality($4::uuid[])=0 OR f.branch_id=ANY($4::uuid[])) ORDER BY f.branch_id,f.product_id,f.created_at DESC LIMIT 500`, session.org, branch, product, session.branches)
	if err != nil {
		return nil, err
	}
	type entry struct {
		risk   risk
		result forecastResult
	}
	entries := []entry{}
	for rows.Next() {
		var entry entry
		var raw []byte
		if err = rows.Scan(&entry.risk.Forecast, &entry.risk.Branch, &entry.risk.Product, &entry.risk.Name, &entry.risk.Safety, &raw); err != nil {
			rows.Close()
			return nil, err
		}
		if err = json.Unmarshal(raw, &entry.result); err != nil {
			rows.Close()
			return nil, err
		}
		entries = append(entries, entry)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	result := []risk{}
	today := time.Now().UTC().Truncate(24 * time.Hour)
	for _, entry := range entries {
		value := entry.risk
		if len(entry.result.Points) == 0 {
			continue
		}
		first, err := time.Parse("2006-01-02", entry.result.Points[0].Date)
		if err != nil {
			return nil, err
		}
		if first.Before(today) {
			continue
		}
		err = session.tx.QueryRow(session.ctx, "SELECT coalesce(sum(b.on_hand_milli),0)::bigint,coalesce(sum(b.reserved_milli),0)::bigint FROM inventory_balances b JOIN locations l ON l.organization_id=b.organization_id AND l.id=b.location_id WHERE b.organization_id=$1 AND l.branch_id=$2 AND b.product_id=$3", session.org, value.Branch, value.Product).Scan(&value.OnHand, &value.Reserved)
		if err != nil {
			return nil, err
		}
		value.Demand = []int64{}
		value.Arrivals = []inventory.Arrival{}
		for _, point := range entry.result.Points {
			value.Demand = append(value.Demand, point.Quantity)
		}
		incoming, err := session.tx.Query(session.ctx, `SELECT p.expected_date,(i.quantity_milli-i.received_milli) FROM purchase_orders p JOIN purchase_order_items i ON i.organization_id=p.organization_id AND i.purchase_order_id=p.id JOIN locations l ON l.organization_id=p.organization_id AND l.id=p.location_id WHERE p.organization_id=$1 AND l.branch_id=$2 AND i.product_id=$3 AND p.status IN ('released','partially_received')
 UNION ALL
 SELECT t.expected_date,(i.quantity_milli-i.received_milli) FROM transfer_orders t JOIN transfer_order_items i ON i.organization_id=t.organization_id AND i.transfer_order_id=t.id JOIN locations l ON l.organization_id=t.organization_id AND l.id=t.destination_location_id WHERE t.organization_id=$1 AND l.branch_id=$2 AND i.product_id=$3 AND t.status IN ('in_transit','partially_received') AND t.expected_date IS NOT NULL`, session.org, value.Branch, value.Product)
		if err != nil {
			return nil, err
		}
		for incoming.Next() {
			var date time.Time
			var quantity int64
			if err = incoming.Scan(&date, &quantity); err != nil {
				incoming.Close()
				return nil, err
			}
			day := int(date.Sub(first).Hours() / 24)
			if day >= 0 {
				value.Arrivals = append(value.Arrivals, inventory.Arrival{Day: day, QuantityMilli: quantity})
			}
		}
		err = incoming.Err()
		incoming.Close()
		if err != nil {
			return nil, err
		}
		value.Projection = inventory.Project(value.OnHand, value.Reserved, value.Demand, value.Arrivals, value.Safety)
		value.Severity = "healthy"
		value.Reason = "Projected stock remains above safety stock."
		if value.Projection.FirstStockoutDay >= 0 {
			value.Severity = "critical"
			value.Reason = "Time-indexed demand exceeds available stock before confirmed incoming purchase quantities."
		} else if value.Projection.EndingMilli < value.Safety {
			value.Severity = "warning"
			value.Reason = "Projected stock is below configured safety stock."
		}
		value.EvaluatedAt = time.Now().UTC().Format(time.RFC3339)
		result = append(result, value)
	}
	return result, nil
}

func (api *API) createForecast(session *session, branch, product string, now time.Time, completeDaysOnly, preview bool) (any, error) {
	if err := session.branch(branch); err != nil {
		return nil, err
	}
	if err := ids(product); err != nil {
		return nil, err
	}
	if err := metadataActiveProduct(session, product); err != nil {
		return nil, err
	}
	cutoff := ""
	if completeDaysOnly {
		cutoff = now.UTC().Format("2006-01-02")
	}
	rows, err := session.tx.Query(session.ctx, `SELECT day,quantity FROM (
SELECT to_char(date,'YYYY-MM-DD') AS day,sum(quantity_milli)::bigint AS quantity FROM sales_records
WHERE organization_id=$1 AND branch_id=$2 AND product_id=$3 AND ($4='' OR date<NULLIF($4,'')::date)
GROUP BY date ORDER BY date DESC LIMIT 3660) recent ORDER BY day`, session.org, branch, product, cutoff)
	if err != nil {
		return nil, err
	}
	series := []forecastPoint{}
	for rows.Next() {
		var point forecastPoint
		if err = rows.Scan(&point.Date, &point.Quantity); err != nil {
			rows.Close()
			return nil, err
		}
		series = append(series, point)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	if len(series) == 0 {
		return nil, invalid("Insufficient sales data. Import daily sales history first.")
	}
	last, _ := time.Parse("2006-01-02", series[len(series)-1].Date)
	if last.Before(now.UTC().Truncate(24*time.Hour).AddDate(0, 0, -1)) {
		return nil, invalid("Sales history is stale. Import through yesterday before operational forecasting.")
	}
	for index := 1; index < len(series); index++ {
		previous, _ := time.Parse("2006-01-02", series[index-1].Date)
		current, _ := time.Parse("2006-01-02", series[index].Date)
		if current.Sub(previous) != 24*time.Hour {
			return nil, invalid("Daily sales must be contiguous. Explicitly import zero-demand dates after checking data completeness.")
		}
	}
	if preview {
		return map[string]any{"eligible": true}, nil
	}
	if api.workerURL == "" || api.workerToken == "" {
		return nil, &fault{503, "worker_unavailable", "Configure the forecasting worker and its shared credential."}
	}
	body := jsonBytes(map[string]any{"series": series, "horizon_days": 7})
	call, err := http.NewRequestWithContext(session.ctx, "POST", api.workerURL+"/forecast", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	call.Header.Set("Content-Type", "application/json")
	call.Header.Set("Authorization", "Bearer "+api.workerToken)
	response, err := api.client.Do(call)
	if err != nil {
		return nil, &fault{503, "worker_unavailable", "Forecast worker could not be reached."}
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		return nil, &fault{502, "forecast_failed", "Forecast worker rejected the series or failed."}
	}
	result := forecastResult{}
	if err = json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&result); err != nil {
		return nil, &fault{502, "invalid_forecast", "Worker returned an invalid result."}
	}
	if len(result.Points) != 7 || result.Model == "" || result.Version == "" {
		return nil, &fault{502, "invalid_forecast", "Worker returned incomplete forecast provenance."}
	}
	for index, point := range result.Points {
		expected := last.AddDate(0, 0, index+1).Format("2006-01-02")
		if point.Date != expected || point.Quantity < 0 || point.Quantity > inventory.MaxQuantity {
			return nil, &fault{502, "invalid_forecast", "Forecast horizon or quantity is invalid."}
		}
	}
	return session.object("INSERT INTO forecast_runs(organization_id,branch_id,product_id,result) VALUES($1,$2,$3,$4) RETURNING *", session.org, branch, product, jsonBytes(result))
}

func (api *API) explainForecast(session *session, branch, product string) (any, error) {
	if err := session.branch(branch); err != nil {
		return nil, err
	}
	if err := ids(product); err != nil {
		return nil, err
	}
	var forecastID string
	var result forecastResult
	var raw []byte
	err := session.tx.QueryRow(session.ctx, `SELECT id,result FROM forecast_runs WHERE organization_id=$1 AND branch_id=$2 AND product_id=$3 ORDER BY created_at DESC LIMIT 1`, session.org, branch, product).Scan(&forecastID, &raw)
	if err != nil {
		return nil, invalid("A current forecast is required before requesting an explanation.")
	}
	if err := json.Unmarshal(raw, &result); err != nil || len(result.Points) != 7 {
		return nil, &fault{502, "invalid_forecast", "Stored forecast provenance is invalid."}
	}
	var onHand, reserved, safety int64
	err = session.tx.QueryRow(session.ctx, `SELECT COALESCE(sum(on_hand_milli),0),COALESCE(sum(reserved_milli),0),p.safety_stock_milli FROM inventory_balances i JOIN products p ON p.organization_id=i.organization_id AND p.id=i.product_id JOIN locations l ON l.organization_id=i.organization_id AND l.id=i.location_id WHERE i.organization_id=$1 AND l.branch_id=$2 AND i.product_id=$3 GROUP BY p.safety_stock_milli`, session.org, branch, product).Scan(&onHand, &reserved, &safety)
	if err != nil {
		return nil, invalid("Current inventory is required before requesting an explanation.")
	}
	forecastTotal := int64(0)
	for _, point := range result.Points {
		forecastTotal += point.Quantity
	}
	facts := map[string]int64{"forecast_total_milli": forecastTotal, "on_hand_milli": onHand, "reserved_milli": reserved, "safety_stock_milli": safety}
	if risks, riskErr := session.risks(branch, product); riskErr == nil && len(risks) == 1 {
		facts["shortage_milli"] = max(0, risks[0].Projection.ShortageMilli)
	}
	body := jsonBytes(map[string]any{"facts": facts})
	call, err := http.NewRequestWithContext(session.ctx, "POST", api.workerURL+"/explain", bytes.NewReader(body))
	if err != nil || api.workerURL == "" || api.workerToken == "" {
		return nil, &fault{503, "worker_unavailable", "Explanation provider is not configured."}
	}
	call.Header.Set("Content-Type", "application/json")
	call.Header.Set("Authorization", "Bearer "+api.workerToken)
	response, err := api.client.Do(call)
	if err != nil {
		return nil, &fault{503, "worker_unavailable", "Explanation provider could not be reached."}
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, &fault{502, "explanation_failed", "Live explanation provider rejected the request or is disabled."}
	}
	var explanation explanationResult
	if err := json.NewDecoder(io.LimitReader(response.Body, 64<<10)).Decode(&explanation); err != nil || explanation.Provider != "bedrock" || len(explanation.FactIDs) == 0 || explanation.PromptVersion == "" || explanation.InputSHA256 == "" {
		return nil, &fault{502, "invalid_explanation", "Explanation provider returned invalid provenance."}
	}
	for _, fact := range explanation.FactIDs {
		if _, ok := facts[fact]; !ok {
			return nil, &fault{502, "invalid_explanation", "Explanation provider returned ungrounded evidence."}
		}
	}
	return map[string]any{"forecast_id": forecastID, "explanation": explanation, "facts": facts}, nil
}
