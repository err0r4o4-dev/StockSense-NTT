package application

import (
	"net/http"
	"sort"

	"github.com/go-chi/chi/v5"
	"stocksense/services/api/internal/modules/inventory"
)

type planningQuote struct {
	id, name        string
	lead            int
	cost, moq, pack int64
}
type planningSource struct {
	branch, location, name string
	lead                   int
	surplus, cost          int64
	risk                   risk
}
type candidatePlan struct {
	inventory.Plan
	SupplierID           string                `json:"supplier_id,omitempty"`
	SupplierName         string                `json:"supplier_name,omitempty"`
	SourceLocationID     string                `json:"source_location_id,omitempty"`
	SourceBranchID       string                `json:"source_branch_id,omitempty"`
	SourceName           string                `json:"source_name,omitempty"`
	TransferLeadTimeDays int                   `json:"transfer_lead_time_days"`
	Projection           inventory.Projection  `json:"projection"`
	SourceProjection     *inventory.Projection `json:"source_projection,omitempty"`
	TimingFeasible       bool                  `json:"timing_feasible"`
	Rank                 int                   `json:"rank"`
}

func (api *API) planningRoutes(router chi.Router) {
	api.route(router, "GET", "/transfer-policies", "read", func(session *session, _ *http.Request, _ []byte) (any, error) {
		return session.list(`SELECT t.*,s.name AS source_name,d.name AS destination_name FROM transfer_policies t JOIN branches s ON s.organization_id=t.organization_id AND s.id=t.source_branch_id JOIN branches d ON d.organization_id=t.organization_id AND d.id=t.destination_branch_id WHERE t.organization_id=$1 AND (cardinality($2::uuid[])=0 OR (t.source_branch_id=ANY($2::uuid[]) AND t.destination_branch_id=ANY($2::uuid[]))) ORDER BY s.name,d.name LIMIT 500`, session.org, session.branches)
	})
	api.route(router, "POST", "/transfer-policies", "admin", func(session *session, _ *http.Request, data []byte) (any, error) {
		var input struct {
			Source      string `json:"source_branch_id"`
			Destination string `json:"destination_branch_id"`
			Lead        *int   `json:"lead_time_days"`
			Cost        *int64 `json:"cost_minor"`
		}
		if err := decode(data, &input); err != nil {
			return nil, err
		}
		if err := session.branch(input.Source); err != nil {
			return nil, err
		}
		if err := session.branch(input.Destination); err != nil {
			return nil, err
		}
		if input.Source == input.Destination || input.Lead == nil || *input.Lead < 0 || *input.Lead > 89 || input.Cost == nil || *input.Cost < 0 || *input.Cost > 9_000_000_000_000_000 {
			return nil, invalid("Specify distinct branches, transport lead_time_days (0–89) and exact cost_minor.")
		}
		return session.object(`INSERT INTO transfer_policies(organization_id,source_branch_id,destination_branch_id,lead_time_days,cost_minor) VALUES($1,$2,$3,$4,$5) ON CONFLICT(organization_id,source_branch_id,destination_branch_id) DO UPDATE SET lead_time_days=EXCLUDED.lead_time_days,cost_minor=EXCLUDED.cost_minor,updated_at=now() RETURNING *`, session.org, input.Source, input.Destination, input.Lead, input.Cost)
	})
}

func (session *session) recommendations(branch, product string) (any, error) {
	risks, err := session.risks(branch, product)
	if err != nil {
		return nil, err
	}
	items := []any{}
	for _, target := range risks {
		active, err := session.catalogProductActive(target.Product)
		if err != nil {
			return nil, err
		}
		if !active {
			continue
		}
		need := max(target.Projection.ShortageMilli, target.Safety-target.Projection.EndingMilli)
		if need <= 0 {
			continue
		}
		quotes, err := session.planningQuotes(target.Product)
		if err != nil {
			return nil, err
		}
		sources, err := session.planningSources(target)
		if err != nil {
			return nil, err
		}
		plans := []candidatePlan{}
		add := func(plan inventory.Plan, quote *planningQuote, source *planningSource) {
			candidate := candidatePlan{Plan: plan}
			arrivals := append([]inventory.Arrival(nil), target.Arrivals...)
			if quote != nil {
				candidate.SupplierID = quote.id
				candidate.SupplierName = quote.name
				arrivals = append(arrivals, inventory.Arrival{Day: quote.lead, QuantityMilli: plan.PurchaseMilli})
			}
			if source != nil {
				if plan.CostMinor > 9_000_000_000_000_000-source.cost {
					return
				}
				candidate.CostMinor += source.cost
				candidate.SourceLocationID = source.location
				candidate.SourceBranchID = source.branch
				candidate.SourceName = source.name
				candidate.TransferLeadTimeDays = source.lead
				arrivals = append(arrivals, inventory.Arrival{Day: source.lead, QuantityMilli: plan.TransferMilli})
				projection := inventory.Project(source.risk.OnHand-plan.TransferMilli, source.risk.Reserved, source.risk.Demand, source.risk.Arrivals, source.risk.Safety)
				candidate.SourceProjection = &projection
			}
			candidate.Projection = inventory.Project(target.OnHand, target.Reserved, target.Demand, arrivals, target.Safety)
			candidate.TimingFeasible = candidate.Projection.FirstStockoutDay < 0 && candidate.Projection.EndingMilli >= target.Safety
			plans = append(plans, candidate)
		}
		for _, quote := range quotes {
			for _, plan := range inventory.Recommend(need, 0, 0, 0, 0, quote.lead, quote.cost, quote.moq, quote.pack) {
				add(plan, &quote, nil)
			}
		}
		for _, source := range sources {
			transfer := min(need, source.surplus)
			if transfer <= 0 {
				continue
			}
			add(inventory.Plan{Name: "transfer", TransferMilli: transfer, LeadTimeDays: source.lead, Reason: "Transfer known surplus after protecting the source forecast and safety stock; transport policy supplies timing and shipment cost."}, nil, &source)
			if transfer < need {
				for _, quote := range quotes {
					for _, plan := range inventory.Recommend(need, 0, transfer, 0, 0, quote.lead, quote.cost, quote.moq, quote.pack) {
						if plan.Name == "combined" {
							add(plan, &quote, &source)
						}
					}
				}
			}
		}
		sort.SliceStable(plans, func(left, right int) bool {
			first, second := plans[left], plans[right]
			if first.TimingFeasible != second.TimingFeasible {
				return first.TimingFeasible
			}
			if first.Projection.ShortageMilli != second.Projection.ShortageMilli {
				return first.Projection.ShortageMilli < second.Projection.ShortageMilli
			}
			firstGap, secondGap := max(int64(0), target.Safety-first.Projection.EndingMilli), max(int64(0), target.Safety-second.Projection.EndingMilli)
			if firstGap != secondGap {
				return firstGap < secondGap
			}
			return first.CostMinor < second.CostMinor
		})
		for index := range plans {
			plans[index].Rank = index + 1
		}
		items = append(items, map[string]any{"product_id": target.Product, "branch_id": target.Branch, "forecast_id": target.Forecast, "supplier_name": "Compared replenishment plans", "plans": plans, "limitations": []string{"Ranked feasible heuristic alternatives, not a global optimum.", "Transfer candidates require a current source forecast and configured transport policy.", "Costs exclude taxes and handling unless included in configured supplier or shipment amounts.", "Physical dispatch, supplier confirmation and capacity are not guaranteed. Revalidate operational documents before execution."}})
	}
	return map[string]any{"items": items}, nil
}

func (session *session) catalogProductActive(product string) (bool, error) {
	var active bool
	err := session.tx.QueryRow(session.ctx, "SELECT EXISTS(SELECT 1 FROM products WHERE organization_id=$1 AND id=$2 AND archived_at IS NULL)", session.org, product).Scan(&active)
	return active, err
}

func (session *session) planningQuotes(product string) ([]planningQuote, error) {
	rows, err := session.tx.Query(session.ctx, "SELECT sp.supplier_id,s.name,s.lead_time_days,sp.unit_cost_minor,sp.moq_milli,sp.pack_milli FROM supplier_products sp JOIN suppliers s ON s.organization_id=sp.organization_id AND s.id=sp.supplier_id AND s.archived_at IS NULL JOIN products p ON p.organization_id=sp.organization_id AND p.id=sp.product_id AND p.archived_at IS NULL WHERE sp.organization_id=$1 AND sp.product_id=$2 ORDER BY sp.unit_cost_minor,s.lead_time_days,sp.supplier_id LIMIT 50", session.org, product)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	quotes := []planningQuote{}
	for rows.Next() {
		var quote planningQuote
		if err = rows.Scan(&quote.id, &quote.name, &quote.lead, &quote.cost, &quote.moq, &quote.pack); err != nil {
			return nil, err
		}
		quotes = append(quotes, quote)
	}
	return quotes, rows.Err()
}

func (session *session) planningSources(target risk) ([]planningSource, error) {
	rows, err := session.tx.Query(session.ctx, `SELECT t.source_branch_id,l.id,l.name,t.lead_time_days,t.cost_minor,b.on_hand_milli-b.reserved_milli FROM transfer_policies t JOIN locations l ON l.organization_id=t.organization_id AND l.branch_id=t.source_branch_id JOIN inventory_balances b ON b.organization_id=l.organization_id AND b.location_id=l.id AND b.product_id=$3 WHERE t.organization_id=$1 AND t.destination_branch_id=$2 AND b.on_hand_milli>b.reserved_milli AND (cardinality($4::uuid[])=0 OR t.source_branch_id=ANY($4::uuid[])) ORDER BY t.cost_minor,t.source_branch_id,l.id LIMIT 50`, session.org, target.Branch, target.Product, session.branches)
	if err != nil {
		return nil, err
	}
	sources := []planningSource{}
	for rows.Next() {
		var source planningSource
		if err = rows.Scan(&source.branch, &source.location, &source.name, &source.lead, &source.cost, &source.surplus); err != nil {
			rows.Close()
			return nil, err
		}
		sources = append(sources, source)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	feasible := []planningSource{}
	for _, source := range sources {
		forecasts, err := session.risks(source.branch, target.Product)
		if err != nil {
			return nil, err
		}
		if len(forecasts) != 1 {
			continue
		}
		source.risk = forecasts[0]
		surplus := source.risk.OnHand - source.risk.Reserved - source.risk.Safety
		for _, balance := range source.risk.Projection.DailyMilli {
			surplus = min(surplus, balance-source.risk.Safety)
		}
		source.surplus = min(source.surplus, surplus)
		if source.surplus > 0 {
			feasible = append(feasible, source)
		}
	}
	return feasible, nil
}
