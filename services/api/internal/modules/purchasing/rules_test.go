package purchasing

import "testing"

func TestLineValidatesMOQPackAndExactCost(t *testing.T) {
	amount, err := LineCost(3000, 125, 2000, 1000)
	if err != nil || amount != 375 {
		t.Fatalf("%d %v", amount, err)
	}
	for _, quantity := range []int64{0, 1000, 2500} {
		if _, err := LineCost(quantity, 125, 2000, 1000); err == nil {
			t.Fatalf("accepted %d", quantity)
		}
	}
	if _, err := LineCost(1500, 1, 1000, 500); err == nil {
		t.Fatal("must reject fractional minor currency cost")
	}
	if _, err := LineCost(1_000_000_000_000, 1_000_000_000, 1000, 1000); err == nil {
		t.Fatal("must reject overflowing line cost")
	}
}

func TestPurchaseTransitionsKeepApprovalSeparate(t *testing.T) {
	if !CanTransition("draft", "submit") || !CanTransition("pending_approval", "approve") || !CanTransition("approved", "release") {
		t.Fatal("valid transition rejected")
	}
	if CanTransition("draft", "release") || CanTransition("released", "approve") || CanTransition("rejected", "receive") {
		t.Fatal("approval bypass")
	}
}
