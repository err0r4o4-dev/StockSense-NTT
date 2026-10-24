package inventory

import "testing"

func TestApplyMovementPreservesReservations(t *testing.T) {
	for _, test := range []struct {
		name                          string
		onHand, reserved, delta, want int64
		invalid                       bool
	}{
		{"receipt", 1000, 0, 2000, 3000, false}, {"reserved", 3000, 2000, -2000, 0, true},
		{"negative", 0, 0, -1, 0, true}, {"overflow", MaxQuantity, 0, 1, 0, true},
		{"exact", 1001, 1000, -1, 1000, false},
	} {
		t.Run(test.name, func(t *testing.T) {
			got, err := ApplyMovement(test.onHand, test.reserved, test.delta)
			if (err != nil) != test.invalid || (err == nil && got != test.want) {
				t.Fatalf("got %d, %v", got, err)
			}
		})
	}
}

func TestProjectionAccountsForArrivalTiming(t *testing.T) {
	result := Project(2000, 1000, []int64{1000, 1000, 1000}, []Arrival{{Day: 2, QuantityMilli: 4000}}, 1000)
	if result.FirstStockoutDay != 1 || result.ShortageMilli != 1000 || result.EndingMilli != 2000 {
		t.Fatalf("unexpected projection: %+v", result)
	}
}

func TestSimulationDoesNotSpendSourceSafetyStock(t *testing.T) {
	candidates := Recommend(6000, 2000, 3000, 2000, 2000, 2, 100, 1000, 1000)
	if len(candidates) < 2 {
		t.Fatal("must compare purchase and combined plans")
	}
	for _, plan := range candidates {
		if plan.TransferMilli > 1000 || plan.PurchaseMilli%1000 != 0 {
			t.Fatalf("infeasible: %+v", plan)
		}
	}
}

func TestRecommendationRejectsOverflowingOrUnrepresentablePlans(t *testing.T) {
	for _, test := range []struct{ demand, cost, pack int64 }{{MaxQuantity, 1_000_000_000, 1000}, {MaxQuantity * 7, 1_000_000_000, 1000}, {1500, 1, 500}} {
		plans := Recommend(test.demand, 0, 0, 0, 0, 2, test.cost, 1000, test.pack)
		for _, plan := range plans {
			if plan.CostMinor < 0 || plan.CostMinor > 9_000_000_000_000_000 || plan.PurchaseMilli > MaxQuantity {
				t.Fatalf("invalid plan %+v", plan)
			}
		}
		if test.demand > MaxQuantity && len(plans) > 0 {
			t.Fatal("unrepresentable purchase plan was offered")
		}
	}
}
