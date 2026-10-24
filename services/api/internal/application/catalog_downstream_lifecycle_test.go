package application

import (
	"context"
	"reflect"
	"sync"
	"testing"
	"time"
)

type downstreamEffectCounts struct {
	receipts, receiptItems, movements, audits, outbox, idempotency int64
}

func downstreamEffects(t *testing.T, fixture operationalFixture) downstreamEffectCounts {
	t.Helper()
	var counts downstreamEffectCounts
	err := fixture.pool.QueryRow(context.Background(), `SELECT
 (SELECT count(*) FROM goods_receipts WHERE organization_id=$1),
 (SELECT count(*) FROM goods_receipt_items WHERE organization_id=$1),
 (SELECT count(*) FROM inventory_movements WHERE organization_id=$1),
 (SELECT count(*) FROM audit_events WHERE organization_id=$1),
 (SELECT count(*) FROM outbox_events WHERE organization_id=$1),
 (SELECT count(*) FROM idempotency_records WHERE organization_id=$1)`, fixture.org).Scan(
		&counts.receipts, &counts.receiptItems, &counts.movements, &counts.audits, &counts.outbox, &counts.idempotency)
	if err != nil {
		t.Fatal(err)
	}
	return counts
}

func TestExistingPurchaseTransitionsPreserveArchivedCatalogSnapshots(t *testing.T) {
	fixture := newOperationalFixture(t)
	create := func(path string, body any) map[string]any {
		t.Helper()
		status, result := fixture.call("POST", path, body, "")
		if status != 200 {
			t.Fatalf("%s: %d %+v", path, status, result)
		}
		return result
	}

	supplier := create("/suppliers", map[string]any{"name": "Archived purchase supplier", "lead_time_days": 3})["id"].(string)
	create("/supplier-products", map[string]any{"supplier_id": supplier, "product_id": fixture.product, "unit_cost_minor": 100, "moq_milli": 1000, "pack_milli": 1000})
	create("/approval-policies", map[string]any{"name": "Archived purchase approval", "min_amount_minor": 0, "approver_role": "organization_admin", "allow_self_approval": true})
	order := create("/purchase-orders", map[string]any{
		"supplier_id":   supplier,
		"location_id":   fixture.location,
		"expected_date": time.Now().UTC().AddDate(0, 0, 3).Format("2006-01-02"),
		"items":         []item{{Product: fixture.product, Quantity: 1000}},
	})["id"].(string)

	create("/products/"+fixture.product+"/archive", map[string]any{"expected_version": 1})
	create("/suppliers/"+supplier+"/archive", map[string]any{"expected_version": 1})

	submit := create("/purchase-orders/"+order+"/submit", map[string]any{})
	if submit["status"] != "pending_approval" {
		t.Fatalf("archived purchase draft did not submit: %+v", submit)
	}
	var supplierName string
	var leadTime int
	var total int64
	if err := fixture.pool.QueryRow(context.Background(), "SELECT supplier_name,lead_time_days,total_minor FROM purchase_orders WHERE organization_id=$1 AND id=$2", fixture.org, order).Scan(&supplierName, &leadTime, &total); err != nil {
		t.Fatal(err)
	}
	if supplierName != "Archived purchase supplier" || leadTime != 3 || total != 100 {
		t.Fatalf("archived purchase snapshot changed: %q/%d/%d", supplierName, leadTime, total)
	}

	approved := create("/purchase-orders/"+order+"/approve", map[string]any{"version": 1, "step_index": 0})
	if approved["status"] != "approved" {
		t.Fatalf("archived purchase draft did not approve: %+v", approved)
	}
	released := create("/purchase-orders/"+order+"/release", map[string]any{})
	if released["status"] != "released" {
		t.Fatalf("archived purchase did not release: %+v", released)
	}
	receipt := map[string]any{"items": []any{map[string]any{"product_id": fixture.product, "accepted_milli": 1000}}}
	receivedStatus, received := fixture.call("POST", "/purchase-orders/"+order+"/receive", receipt, "receive-archived-purchase")
	if receivedStatus != 200 || received["status"] != "completed" {
		t.Fatalf("archived purchase did not receive: %d %+v", receivedStatus, received)
	}
	replayStatus, replay := fixture.call("POST", "/purchase-orders/"+order+"/receive", receipt, "receive-archived-purchase")
	if replayStatus != 200 || !reflect.DeepEqual(received, replay) {
		t.Fatalf("archived purchase receipt replay changed response: %d %+v", replayStatus, replay)
	}
	var onHand int64
	if err := fixture.pool.QueryRow(context.Background(), "SELECT on_hand_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", fixture.org, fixture.location, fixture.product).Scan(&onHand); err != nil {
		t.Fatal(err)
	}
	if onHand != 11000 {
		t.Fatalf("archived purchase receipt changed stock unexpectedly: %d", onHand)
	}
}

func TestExistingTransferTransitionsPreserveArchivedProductCommitment(t *testing.T) {
	fixture := newOperationalFixture(t)
	configureTransferApproval(t, fixture)
	transfer := createSecurityTransfer(t, fixture, true)

	status, result := fixture.call("POST", "/products/"+fixture.product+"/archive", map[string]any{"expected_version": 1}, "archive-transfer-product")
	if status != 200 {
		t.Fatalf("archive transfer product: %d %+v", status, result)
	}

	submittedStatus, submitted := fixture.call("POST", "/transfers/"+transfer+"/submit", map[string]any{}, "submit-archived-transfer")
	if submittedStatus != 200 || submitted["status"] != "pending_approval" {
		t.Fatalf("archived transfer draft did not submit: %d %+v", submittedStatus, submitted)
	}
	approveSecurityTransfer(t, fixture, transfer)
	dispatchedStatus, dispatched := fixture.call("POST", "/transfers/"+transfer+"/dispatch", map[string]any{}, "dispatch-archived-transfer")
	if dispatchedStatus != 200 || dispatched["status"] != "in_transit" {
		t.Fatalf("archived transfer did not dispatch: %d %+v", dispatchedStatus, dispatched)
	}
	receipt := map[string]any{"items": []any{map[string]any{"product_id": fixture.product, "accepted_milli": 2500}}}
	receivedStatus, received := fixture.call("POST", "/transfers/"+transfer+"/receive", receipt, "receive-archived-transfer")
	if receivedStatus != 200 || received["status"] != "completed" {
		t.Fatalf("archived transfer did not receive: %d %+v", receivedStatus, received)
	}
	replayStatus, replay := fixture.call("POST", "/transfers/"+transfer+"/receive", receipt, "receive-archived-transfer")
	if replayStatus != 200 || !reflect.DeepEqual(received, replay) {
		t.Fatalf("archived transfer receipt replay changed response: %d %+v", replayStatus, replay)
	}
	var sourceOnHand, sourceReserved, destinationOnHand int64
	if err := fixture.pool.QueryRow(context.Background(), "SELECT on_hand_milli,reserved_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", fixture.org, fixture.location, fixture.product).Scan(&sourceOnHand, &sourceReserved); err != nil {
		t.Fatal(err)
	}
	if err := fixture.pool.QueryRow(context.Background(), "SELECT on_hand_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", fixture.org, fixture.shelf, fixture.product).Scan(&destinationOnHand); err != nil {
		t.Fatal(err)
	}
	if sourceOnHand != 7500 || sourceReserved != 0 || destinationOnHand != 2500 {
		t.Fatalf("archived transfer receipt changed stock/reservation unexpectedly: source=%d reserved=%d destination=%d", sourceOnHand, sourceReserved, destinationOnHand)
	}
}

func TestArchivedPurchaseOverReceiptRollsBackEveryTransactionalEffect(t *testing.T) {
	fixture := newOperationalFixture(t)
	create := func(path string, body any) map[string]any {
		t.Helper()
		status, result := fixture.call("POST", path, body, "")
		if status != 200 {
			t.Fatalf("%s: %d %+v", path, status, result)
		}
		return result
	}
	supplier := create("/suppliers", map[string]any{"name": "Archived over-receipt supplier", "lead_time_days": 2})["id"].(string)
	create("/supplier-products", map[string]any{"supplier_id": supplier, "product_id": fixture.product, "unit_cost_minor": 100, "moq_milli": 1000, "pack_milli": 1000})
	create("/approval-policies", map[string]any{"name": "Archived over-receipt approval", "min_amount_minor": 0, "approver_role": "organization_admin", "allow_self_approval": true})
	order := create("/purchase-orders", map[string]any{
		"supplier_id":   supplier,
		"location_id":   fixture.location,
		"expected_date": time.Now().UTC().AddDate(0, 0, 2).Format("2006-01-02"),
		"items":         []item{{Product: fixture.product, Quantity: 1000}},
	})["id"].(string)
	create("/products/"+fixture.product+"/archive", map[string]any{"expected_version": 1})
	create("/suppliers/"+supplier+"/archive", map[string]any{"expected_version": 1})
	create("/purchase-orders/"+order+"/submit", map[string]any{})
	create("/purchase-orders/"+order+"/approve", map[string]any{"version": 1, "step_index": 0})
	create("/purchase-orders/"+order+"/release", map[string]any{})

	before := downstreamEffects(t, fixture)
	status, result := fixture.call("POST", "/purchase-orders/"+order+"/receive", map[string]any{
		"items": []any{map[string]any{"product_id": fixture.product, "accepted_milli": 1500}},
	}, "receive-archived-over-receipt")
	if status != 409 {
		t.Fatalf("archived purchase over-receipt accepted: %d %+v", status, result)
	}
	if after := downstreamEffects(t, fixture); after != before {
		t.Fatalf("over-receipt left transactional effects: before=%+v after=%+v", before, after)
	}
	var onHand int64
	if err := fixture.pool.QueryRow(context.Background(), "SELECT on_hand_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", fixture.org, fixture.location, fixture.product).Scan(&onHand); err != nil {
		t.Fatal(err)
	}
	if onHand != 10000 {
		t.Fatalf("over-receipt changed stock: %d", onHand)
	}
}

func TestArchivedTransferCancellationReleasesReservation(t *testing.T) {
	fixture := newOperationalFixture(t)
	configureTransferApproval(t, fixture)
	transfer := createSecurityTransfer(t, fixture, true)
	if status, result := fixture.call("POST", "/products/"+fixture.product+"/archive", map[string]any{"expected_version": 1}, "archive-transfer-cancel-product"); status != 200 {
		t.Fatalf("archive transfer product: %d %+v", status, result)
	}
	if status, result := fixture.call("POST", "/transfers/"+transfer+"/submit", map[string]any{}, "submit-transfer-cancel"); status != 200 || result["status"] != "pending_approval" {
		t.Fatalf("archived transfer submit: %d %+v", status, result)
	}
	approveSecurityTransfer(t, fixture, transfer)
	assertTransferState(t, fixture, transfer, "approved", 2500)
	status, result := fixture.call("POST", "/transfers/"+transfer+"/cancel", map[string]any{}, "cancel-archived-transfer")
	if status != 200 || result["status"] != "cancelled" {
		t.Fatalf("archived transfer cancellation: %d %+v", status, result)
	}
	assertTransferState(t, fixture, transfer, "cancelled", 0)
	var movements int64
	if err := fixture.pool.QueryRow(context.Background(), "SELECT count(*) FROM inventory_movements WHERE organization_id=$1 AND reference_id=$2", fixture.org, transfer).Scan(&movements); err != nil {
		t.Fatal(err)
	}
	if movements != 0 {
		t.Fatalf("cancellation created inventory movements: %d", movements)
	}
}

func TestArchivedTransferSubmitStillRechecksBranchAuthorization(t *testing.T) {
	fixture := newOperationalFixture(t)
	configureTransferApproval(t, fixture)
	transfer := createSecurityTransfer(t, fixture, true)
	if status, result := fixture.call("POST", "/products/"+fixture.product+"/archive", map[string]any{"expected_version": 1}, "archive-transfer-branch-product"); status != 200 {
		t.Fatalf("archive transfer product: %d %+v", status, result)
	}
	var otherBranch string
	if err := fixture.pool.QueryRow(context.Background(), "INSERT INTO branches(organization_id,name,code) VALUES($1,'Archived unrelated branch','ARCHIVE-OTHER') RETURNING id", fixture.org).Scan(&otherBranch); err != nil {
		t.Fatal(err)
	}
	actor := "archived-transfer-outside-branch"
	if _, err := fixture.pool.Exec(context.Background(), "INSERT INTO users(subject) VALUES($1)", actor); err != nil {
		t.Fatal(err)
	}
	if _, err := fixture.pool.Exec(context.Background(), "INSERT INTO memberships(organization_id,subject,role,branch_ids) VALUES($1,$2,'inventory_operator',ARRAY[$3::uuid])", fixture.org, actor, otherBranch); err != nil {
		t.Fatal(err)
	}
	status, result := transferCallAs(t, fixture, actor, "POST", "/transfers/"+transfer+"/submit", map[string]any{})
	if status != 403 {
		t.Fatalf("archived transfer outside branch accepted: %d %+v", status, result)
	}
	assertTransferState(t, fixture, transfer, "draft", 0)
}

func TestConcurrentApprovalOfArchivedTransferHasOneDecisionAndReservation(t *testing.T) {
	fixture := newOperationalFixture(t)
	configureTransferApproval(t, fixture)
	transfer := createSecurityTransfer(t, fixture, true)
	if status, result := fixture.call("POST", "/products/"+fixture.product+"/archive", map[string]any{"expected_version": 1}, "archive-transfer-concurrent-product"); status != 200 {
		t.Fatalf("archive transfer product: %d %+v", status, result)
	}
	if status, result := fixture.call("POST", "/transfers/"+transfer+"/submit", map[string]any{}, "submit-transfer-concurrent"); status != 200 || result["status"] != "pending_approval" {
		t.Fatalf("archived transfer submit: %d %+v", status, result)
	}
	results := make(chan int, 2)
	start := make(chan struct{})
	var group sync.WaitGroup
	for _, key := range []string{"archived-concurrent-approval-one", "archived-concurrent-approval-two"} {
		group.Add(1)
		go func(key string) {
			defer group.Done()
			<-start
			status, _ := fixture.call("POST", "/transfers/"+transfer+"/approve", map[string]any{"version": 1, "step_index": 0, "reason": "Archived concurrent approval"}, key)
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
		t.Fatalf("archived concurrent approvals returned %d approved and %d stale conflicts", approved, stale)
	}
	var decisions, reserved int64
	var status string
	err := fixture.pool.QueryRow(context.Background(), `SELECT
 (SELECT count(*) FROM approval_decisions WHERE organization_id=$1 AND transfer_order_id=$2 AND decision='approve'),
 (SELECT reserved_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$3 AND product_id=$4),
 (SELECT status FROM transfer_orders WHERE organization_id=$1 AND id=$2)`, fixture.org, transfer, fixture.location, fixture.product).Scan(&decisions, &reserved, &status)
	if err != nil {
		t.Fatal(err)
	}
	if decisions != 1 || reserved != 2500 || status != "approved" {
		t.Fatalf("unexpected archived concurrent approval state: decisions=%d reserved=%d status=%s", decisions, reserved, status)
	}
}
