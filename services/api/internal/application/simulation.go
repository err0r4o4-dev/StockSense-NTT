package application

import (
	"stocksense/services/api/internal/modules/inventory"
	"stocksense/services/api/internal/modules/purchasing"
)

func (session *session) simulate(data []byte) (any, error) {
	var input struct {
		Branch          string `json:"branch_id"`
		Product         string `json:"product_id"`
		Transfer        int64  `json:"transfer_milli"`
		Purchase        int64  `json:"purchase_milli"`
		Arrival         int    `json:"arrival_day"`
		TransferArrival *int   `json:"transfer_arrival_day"`
		PurchaseArrival *int   `json:"purchase_arrival_day"`
		Safety          *int64 `json:"safety_stock_milli"`
		Supplier        string `json:"supplier_id"`
		Source          string `json:"source_location_id"`
	}
	if err := decode(data, &input); err != nil {
		return nil, err
	}
	if err := metadataActiveProduct(session, input.Product); err != nil {
		return nil, err
	}
	transferArrival, purchaseArrival := input.Arrival, input.Arrival
	if input.TransferArrival != nil {
		transferArrival = *input.TransferArrival
	}
	if input.PurchaseArrival != nil {
		purchaseArrival = *input.PurchaseArrival
	}
	if input.Transfer < 0 || input.Purchase < 0 || input.Transfer > inventory.MaxQuantity || input.Purchase > inventory.MaxQuantity || transferArrival < 0 || transferArrival > 89 || purchaseArrival < 0 || purchaseArrival > 89 || (input.Safety != nil && (*input.Safety < 0 || *input.Safety > inventory.MaxQuantity)) {
		return nil, invalid("Invalid hypothetical policy, arrival or quantity.")
	}
	risks, err := session.risks(input.Branch, input.Product)
	if err != nil {
		return nil, err
	}
	if len(risks) != 1 {
		return nil, invalid("A current forecast for this branch and product is required.")
	}
	target := risks[0]
	safety := target.Safety
	if input.Safety != nil {
		safety = *input.Safety
	}
	constrained := input.Supplier != "" || input.Source != ""
	timingValidated := constrained && (input.Purchase > 0 || input.Transfer > 0)
	timingFeasible := true
	var cost int64
	var sourceProjection *inventory.Projection
	assumptions := []string{"Scenarios do not create inventory, reservations, orders or transfers.", "Scenario arrival dates are assumptions, not supplier or carrier guarantees.", "Real documents require current authorization, stock, policy and approval revalidation."}
	if constrained {
		if input.Purchase > 0 {
			if !validID(input.Supplier) {
				return nil, invalid("Select a valid supplier for a constrained purchasing scenario.")
			}
			quotes, err := session.planningQuotes(input.Product)
			if err != nil {
				return nil, err
			}
			matched := false
			for _, quote := range quotes {
				if quote.id == input.Supplier {
					matched = true
					cost, err = purchasing.LineCost(input.Purchase, quote.cost, quote.moq, quote.pack)
					if err != nil {
						return nil, invalid(err.Error())
					}
					if purchaseArrival < quote.lead {
						timingFeasible = false
						assumptions = append(assumptions, "Requested purchase arrival is earlier than the configured supplier lead time.")
					}
				}
			}
			if !matched {
				return nil, invalid("Supplier has no catalog terms for this product.")
			}
		}
		if input.Transfer > 0 {
			if err := session.location(input.Source); err != nil {
				return nil, err
			}
			sources, err := session.planningSources(target)
			if err != nil {
				return nil, err
			}
			matched := false
			for _, source := range sources {
				if source.location == input.Source {
					matched = true
					if input.Transfer > source.surplus {
						return nil, conflict("Scenario transfer exceeds verified source surplus after demand and safety stock.")
					}
					if cost > 9_000_000_000_000_000-source.cost {
						return nil, invalid("Scenario cost exceeds supported exact money limits.")
					}
					cost += source.cost
					projection := inventory.Project(source.risk.OnHand-input.Transfer, source.risk.Reserved, source.risk.Demand, source.risk.Arrivals, source.risk.Safety)
					sourceProjection = &projection
					if transferArrival < source.lead {
						timingFeasible = false
						assumptions = append(assumptions, "Requested transfer arrival is earlier than the configured transport lead time.")
					}
				}
			}
			if !matched {
				return nil, conflict("A configured route and current safe source forecast are required for this transfer.")
			}
		}
	} else {
		assumptions = append(assumptions, "Exploratory quantities: supplier terms, source safety, transport cost and capacity are not validated. Select supplier/source context for constrained comparison.")
	}
	if cost > 9_000_000_000_000_000 {
		return nil, invalid("Scenario cost exceeds supported exact money limits.")
	}
	arrivals := append([]inventory.Arrival(nil), target.Arrivals...)
	arrivals = append(arrivals, inventory.Arrival{Day: transferArrival, QuantityMilli: input.Transfer}, inventory.Arrival{Day: purchaseArrival, QuantityMilli: input.Purchase})
	projection := inventory.Project(target.OnHand, target.Reserved, target.Demand, arrivals, safety)
	result := map[string]any{"projection": projection, "baseline_projection": target.Projection, "hypothetical": true, "constraints_validated": constrained && timingFeasible, "timing_policy_validated": timingValidated, "timing_feasible": nil, "source_projection": sourceProjection, "cost_minor": nil, "limitations": assumptions}
	if timingValidated {
		result["timing_feasible"] = timingFeasible
	}
	if constrained {
		result["cost_minor"] = cost
	}
	return session.object("INSERT INTO simulations(organization_id,branch_id,product_id,input,result) VALUES($1,$2,$3,$4,$5) RETURNING *", session.org, input.Branch, input.Product, data, jsonBytes(result))
}
