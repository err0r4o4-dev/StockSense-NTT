package application

import (
	"context"
	"sync"
	"testing"
)

func TestConcurrentFinalTransferApprovalRecordsOneDecisionAndReservation(t *testing.T) {
	fixture := newOperationalFixture(t)
	configureTransferApproval(t, fixture)
	id := createSecurityTransfer(t, fixture, false)

	results := make(chan int, 2)
	start := make(chan struct{})
	var group sync.WaitGroup
	for _, key := range []string{"concurrent-final-approval-one", "concurrent-final-approval-two"} {
		group.Add(1)
		go func(key string) {
			defer group.Done()
			<-start
			status, _ := fixture.call("POST", "/transfers/"+id+"/approve", map[string]any{"version": 1, "step_index": 0, "reason": "Concurrent final approval"}, key)
			results <- status
		}(key)
	}
	close(start)
	group.Wait()
	close(results)

	approved, stale := 0, 0
	for status := range results {
		if status == 200 {
			approved++
		}
		if status == 409 {
			stale++
		}
	}
	if approved != 1 || stale != 1 {
		t.Fatalf("concurrent approvals returned %d approved and %d stale conflicts", approved, stale)
	}

	var decisions, reserved int64
	var status string
	err := fixture.pool.QueryRow(context.Background(), `SELECT
  (SELECT count(*) FROM approval_decisions WHERE organization_id=$1 AND transfer_order_id=$2 AND decision='approve'),
  (SELECT reserved_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$3 AND product_id=$4),
  (SELECT status FROM transfer_orders WHERE organization_id=$1 AND id=$2)`, fixture.org, id, fixture.location, fixture.product).Scan(&decisions, &reserved, &status)
	if err != nil {
		t.Fatal(err)
	}
	if decisions != 1 || reserved != 2500 || status != "approved" {
		t.Fatalf("unexpected concurrent approval state: decisions=%d reserved=%d status=%s", decisions, reserved, status)
	}
}
