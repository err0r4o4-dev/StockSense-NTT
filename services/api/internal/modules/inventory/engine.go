package inventory

import (
	"errors"
	"stocksense/services/api/internal/modules/purchasing"
)

const MaxQuantity int64 = 1_000_000_000_000

func ApplyMovement(onHand, reserved, delta int64) (int64, error) {
	if onHand < 0 || reserved < 0 || reserved > onHand || onHand > MaxQuantity || delta > MaxQuantity || delta < -MaxQuantity {
		return 0, errors.New("invalid quantity")
	}
	next := onHand + delta
	if next < reserved || next > MaxQuantity {
		return 0, errors.New("movement violates available stock")
	}
	return next, nil
}

type Arrival struct {
	Day           int   `json:"day"`
	QuantityMilli int64 `json:"quantity_milli"`
}
type Projection struct {
	DailyMilli       []int64 `json:"daily_milli"`
	FirstStockoutDay int     `json:"first_stockout_day"`
	ShortageMilli    int64   `json:"shortage_milli"`
	EndingMilli      int64   `json:"ending_milli"`
	SafetyStockMilli int64   `json:"safety_stock_milli"`
}

func Project(onHand, reserved int64, demand []int64, arrivals []Arrival, safety int64) Projection {
	result := Projection{DailyMilli: make([]int64, 0, len(demand)), FirstStockoutDay: -1, SafetyStockMilli: safety}
	balance := onHand - reserved
	for day, quantity := range demand {
		for _, arrival := range arrivals {
			if arrival.Day == day {
				balance += arrival.QuantityMilli
			}
		}
		balance -= quantity
		if balance < 0 && result.FirstStockoutDay < 0 {
			result.FirstStockoutDay = day
		}
		if balance < -result.ShortageMilli {
			result.ShortageMilli = -balance
		}
		result.DailyMilli = append(result.DailyMilli, balance)
	}
	result.EndingMilli = balance
	return result
}

type Plan struct {
	Name          string `json:"name"`
	TransferMilli int64  `json:"transfer_milli"`
	PurchaseMilli int64  `json:"purchase_milli"`
	CostMinor     int64  `json:"cost_minor"`
	LeadTimeDays  int    `json:"lead_time_days"`
	Reason        string `json:"reason"`
}

func Recommend(demand, onHand, sourceAvailable, sourceSafety, targetSafety int64, lead int, unitCost, moq, pack int64) []Plan {
	if demand < 0 || demand > MaxQuantity || targetSafety < 0 || targetSafety > MaxQuantity || onHand < 0 || moq <= 0 || moq > MaxQuantity || pack <= 0 || pack > MaxQuantity {
		return []Plan{}
	}
	need := max(int64(0), demand+targetSafety-onHand)
	if need == 0 {
		return []Plan{}
	}
	transfer := min(need, max(int64(0), sourceAvailable-sourceSafety))
	round := func(quantity int64) int64 {
		if quantity <= 0 {
			return 0
		}
		quantity = max(quantity, moq)
		if pack <= 0 {
			return 0
		}
		return ((quantity + pack - 1) / pack) * pack
	}
	purchase := round(need)
	plans := []Plan{}
	if cost, err := purchasing.LineCost(purchase, unitCost, moq, pack); err == nil && cost <= 9_000_000_000_000_000 {
		plans = append(plans, Plan{Name: "supplier_purchase", PurchaseMilli: purchase, CostMinor: cost, LeadTimeDays: lead, Reason: "Supplier-only candidate; availability before arrival must be checked."})
	}
	if transfer > 0 {
		purchase = round(need - transfer)
		if purchase == 0 {
			plans = append(plans, Plan{Name: "transfer", TransferMilli: transfer, Reason: "Use source surplus above safety stock; transport time and cost require validation."})
		} else if cost, err := purchasing.LineCost(purchase, unitCost, moq, pack); err == nil && cost <= 9_000_000_000_000_000 {
			plans = append(plans, Plan{Name: "combined", TransferMilli: transfer, PurchaseMilli: purchase, CostMinor: cost, LeadTimeDays: lead, Reason: "Use surplus above source safety stock, then buy the remainder; transport cost not included."})
		}
	}
	return plans
}
