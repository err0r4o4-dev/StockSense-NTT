package application

import (
	"context"
	"testing"
	"time"
)

func configureTransferApproval(t *testing.T, fixture operationalFixture) {
	t.Helper()
	status, result := fixture.call("POST", "/approval-policies", map[string]any{"name": "Transfer authorization", "min_amount_minor": 0, "approver_role": "organization_admin", "allow_self_approval": true}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	priceTransferProduct(t, fixture, fixture.product, 100)
}

func TestTransferAuthorityAndExpiryRemainValidThroughStockLocks(t *testing.T) {
	for _, scenario := range []string{"revocation", "expiry"} {
		t.Run(scenario, func(t *testing.T) {
			fixture := newOperationalFixture(t)
			configureTransferApproval(t, fixture)
			id := createSecurityTransfer(t, fixture, false)
			approveSecurityTransfer(t, fixture, id)
			ctx := context.Background()
			expiryDeadline := time.Now().Add(time.Second)
			if scenario == "expiry" {
				if _, err := fixture.pool.Exec(ctx, "UPDATE transfer_orders SET approval_expires_at=$3 WHERE organization_id=$1 AND id=$2", fixture.org, id, expiryDeadline); err != nil {
					t.Fatal(err)
				}
			}
			stockLock, err := fixture.pool.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer stockLock.Rollback(ctx)
			var blocker int
			if err := stockLock.QueryRow(ctx, "SELECT pg_backend_pid() FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3 FOR UPDATE", fixture.org, fixture.location, fixture.product).Scan(&blocker); err != nil {
				t.Fatal(err)
			}
			finished := make(chan int, 1)
			go func() {
				status, _ := fixture.call("POST", "/transfers/"+id+"/dispatch", map[string]any{}, "")
				finished <- status
			}()
			deadline := time.Now().Add(5 * time.Second)
			for {
				var waiting bool
				err := fixture.pool.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid)))", blocker).Scan(&waiting)
				if err != nil {
					t.Fatal(err)
				}
				if waiting {
					break
				}
				if time.Now().After(deadline) {
					t.Fatal("dispatch did not reach stock lock")
				}
				time.Sleep(10 * time.Millisecond)
			}
			if scenario == "revocation" {
				revokeContext, cancel := context.WithTimeout(ctx, 200*time.Millisecond)
				_, err := fixture.pool.Exec(revokeContext, "UPDATE memberships SET role='inventory_operator' WHERE organization_id=$1 AND subject='inventory-count-test-owner'", fixture.org)
				cancel()
				if err == nil {
					t.Error("approver authority changed while dispatch held stock transaction open")
				}
			} else {
				time.Sleep(time.Until(expiryDeadline) + 20*time.Millisecond)
			}
			if err := stockLock.Rollback(ctx); err != nil {
				t.Fatal(err)
			}
			select {
			case status := <-finished:
				if scenario == "revocation" && status != 200 {
					t.Fatalf("authorized serialized dispatch failed: %d", status)
				}
				if scenario == "expiry" && status != 409 {
					t.Fatalf("expired while blocked approval allowed dispatch: %d", status)
				}
			case <-time.After(5 * time.Second):
				t.Fatal("dispatch did not finish after releasing stock lock")
			}
		})
	}
}

func priceTransferProduct(t *testing.T, fixture operationalFixture, product string, cost int64) {
	t.Helper()
	var supplier string
	err := fixture.pool.QueryRow(context.Background(), "INSERT INTO suppliers(organization_id,name,lead_time_days) VALUES($1,'Transfer valuation',1) RETURNING id", fixture.org).Scan(&supplier)
	if err != nil {
		t.Fatal(err)
	}
	_, err = fixture.pool.Exec(context.Background(), "INSERT INTO supplier_products(organization_id,supplier_id,product_id,unit_cost_minor,moq_milli,pack_milli) VALUES($1,$2,$3,$4,1,1)", fixture.org, supplier, product, cost)
	if err != nil {
		t.Fatal(err)
	}
}

func createSecurityTransfer(t *testing.T, fixture operationalFixture, draft bool) string {
	t.Helper()
	status, result := fixture.call("POST", "/transfers", map[string]any{"source_location_id": fixture.location, "destination_location_id": fixture.shelf, "items": []item{{Product: fixture.product, Quantity: 2500}}, "draft": draft}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	return result["id"].(string)
}

func approveSecurityTransfer(t *testing.T, fixture operationalFixture, id string) {
	t.Helper()
	status, result := fixture.call("POST", "/transfers/"+id+"/approve", map[string]any{"version": 1, "step_index": 0, "reason": "Authorized stock transfer"}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
}

func assertTransferState(t *testing.T, fixture operationalFixture, id, expectedStatus string, expectedReserved int64) {
	t.Helper()
	var status string
	var reserved int64
	err := fixture.pool.QueryRow(context.Background(), "SELECT t.status,b.reserved_milli FROM transfer_orders t JOIN inventory_balances b ON b.organization_id=t.organization_id AND b.location_id=t.source_location_id AND b.product_id=$3 WHERE t.organization_id=$1 AND t.id=$2", fixture.org, id, fixture.product).Scan(&status, &reserved)
	if err != nil {
		t.Fatal(err)
	}
	if status != expectedStatus || reserved != expectedReserved {
		t.Fatalf("transfer state %s / %d; want %s / %d", status, reserved, expectedStatus, expectedReserved)
	}
}

func TestTransferRequiresMatchingPolicyAndKnownValuation(t *testing.T) {
	fixture := newOperationalFixture(t)
	priceTransferProduct(t, fixture, fixture.product, 100)
	draft := createSecurityTransfer(t, fixture, true)
	for _, path := range []string{"/transfers", "/transfers/" + draft + "/submit"} {
		body := map[string]any{}
		if path == "/transfers" {
			body = map[string]any{"source_location_id": fixture.location, "destination_location_id": fixture.shelf, "items": []item{{Product: fixture.product, Quantity: 2500}}}
		}
		status, result := fixture.call("POST", path, body, "")
		if status != 409 {
			t.Errorf("missing policy/valuation must fail closed: %s: %d %+v", path, status, result)
		}
	}
	assertTransferState(t, fixture, draft, "draft", 0)
	if _, err := fixture.pool.Exec(context.Background(), "DELETE FROM supplier_products WHERE organization_id=$1", fixture.org); err != nil {
		t.Fatal(err)
	}
	status, result := fixture.call("POST", "/approval-policies", map[string]any{"name": "Unpriced policy", "min_amount_minor": 0, "approver_role": "organization_admin", "allow_self_approval": true}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	status, result = fixture.call("POST", "/transfers/"+draft+"/submit", map[string]any{}, "")
	if status != 409 {
		t.Fatalf("unknown valuation accepted: %d %+v", status, result)
	}
	assertTransferState(t, fixture, draft, "draft", 0)
}

func TestTransferDecisionGuardsAndDispatchRevalidateAuthority(t *testing.T) {
	for _, action := range []string{"approve", "reject"} {
		t.Run(action, func(t *testing.T) {
			fixture := newOperationalFixture(t)
			configureTransferApproval(t, fixture)
			id := createSecurityTransfer(t, fixture, false)
			for _, test := range []struct {
				body   map[string]any
				status int
			}{
				{map[string]any{}, 422},
				{map[string]any{"version": 2, "step_index": 0}, 409},
				{map[string]any{"version": 1, "step_index": 1}, 409},
			} {
				status, result := fixture.call("POST", "/transfers/"+id+"/"+action, test.body, "")
				if status != test.status {
					t.Fatalf("invalid decision accepted: %d %+v", status, result)
				}
			}
			if _, err := fixture.pool.Exec(context.Background(), "UPDATE transfer_orders SET approval_expires_at=now()-interval '1 minute' WHERE organization_id=$1 AND id=$2", fixture.org, id); err != nil {
				t.Fatal(err)
			}
			status, result := fixture.call("POST", "/transfers/"+id+"/"+action, map[string]any{"version": 1, "step_index": 0}, "")
			if status != 409 {
				t.Fatalf("expired decision accepted: %d %+v", status, result)
			}
			assertTransferState(t, fixture, id, "pending_approval", 0)
		})
	}
	fixture := newOperationalFixture(t)
	configureTransferApproval(t, fixture)
	id := createSecurityTransfer(t, fixture, false)
	approveSecurityTransfer(t, fixture, id)
	if _, err := fixture.pool.Exec(context.Background(), "UPDATE memberships SET role='inventory_operator' WHERE organization_id=$1 AND subject='inventory-count-test-owner'", fixture.org); err != nil {
		t.Fatal(err)
	}
	status, result := fixture.call("POST", "/transfers/"+id+"/dispatch", map[string]any{}, "")
	if status != 409 {
		t.Fatalf("demoted approver authorized dispatch: %d %+v", status, result)
	}
	assertTransferState(t, fixture, id, "approved", 2500)
}

func TestTransferApprovalShortageRollsBackDecisionAndReservation(t *testing.T) {
	fixture := newOperationalFixture(t)
	configureTransferApproval(t, fixture)
	id := createSecurityTransfer(t, fixture, false)
	status, result := fixture.call("POST", "/inventory/adjustments", map[string]any{"location_id": fixture.location, "product_id": fixture.product, "quantity_milli": -9000, "reason": "Stock sold before approval"}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	status, result = fixture.call("POST", "/transfers/"+id+"/approve", map[string]any{"version": 1, "step_index": 0}, "")
	if status != 409 {
		t.Fatalf("approval reserved unavailable stock: %d %+v", status, result)
	}
	assertTransferState(t, fixture, id, "pending_approval", 0)
	var decisions int
	if err := fixture.pool.QueryRow(context.Background(), "SELECT count(*) FROM approval_decisions WHERE organization_id=$1 AND transfer_order_id=$2", fixture.org, id).Scan(&decisions); err != nil || decisions != 0 {
		t.Fatalf("failed approval persisted decisions: %d %v", decisions, err)
	}
}

func TestTransferBranchRestrictionsApplyToEveryRoleAndMutation(t *testing.T) {
	for _, role := range []string{"inventory_operator", "organization_admin"} {
		t.Run(role, func(t *testing.T) {
			fixture := newOperationalFixture(t)
			configureTransferApproval(t, fixture)
			draft := createSecurityTransfer(t, fixture, true)
			pending := createSecurityTransfer(t, fixture, false)
			var otherBranch string
			if err := fixture.pool.QueryRow(context.Background(), "INSERT INTO branches(organization_id,name,code) VALUES($1,'Unrelated branch','UNRELATED') RETURNING id", fixture.org).Scan(&otherBranch); err != nil {
				t.Fatal(err)
			}
			actor := "restricted-transfer-" + fixture.org
			if _, err := fixture.pool.Exec(context.Background(), "INSERT INTO users(subject) VALUES($1)", actor); err != nil {
				t.Fatal(err)
			}
			if _, err := fixture.pool.Exec(context.Background(), "INSERT INTO memberships(organization_id,subject,role,branch_ids) VALUES($1,$2,$3,$4::uuid[])", fixture.org, actor, role, []string{otherBranch}); err != nil {
				t.Fatal(err)
			}
			for _, path := range []string{"/transfers/" + draft + "/submit", "/transfers/" + pending + "/cancel", "/transfers/" + pending + "/approve", "/transfers/" + pending + "/reject"} {
				status, result := transferCallAs(t, fixture, actor, "POST", path, map[string]any{"version": 1, "step_index": 0})
				if status != 403 {
					t.Errorf("out-of-scope %s: %d %+v", path, status, result)
				}
			}
			assertTransferState(t, fixture, draft, "draft", 0)
			assertTransferState(t, fixture, pending, "pending_approval", 0)
		})
	}
}

func TestTransferReservesOnlyAfterFinalApprovalAndCancelIsAtomic(t *testing.T) {
	fixture := newOperationalFixture(t)
	configureTransferApproval(t, fixture)
	id := createSecurityTransfer(t, fixture, false)
	assertTransferState(t, fixture, id, "pending_approval", 0)
	approveSecurityTransfer(t, fixture, id)
	assertTransferState(t, fixture, id, "approved", 2500)
	if _, err := fixture.pool.Exec(context.Background(), "UPDATE inventory_balances SET reserved_milli=0 WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", fixture.org, fixture.location, fixture.product); err != nil {
		t.Fatal(err)
	}
	status, result := fixture.call("POST", "/transfers/"+id+"/cancel", map[string]any{}, "")
	if status != 409 {
		t.Fatalf("lost reservation was silently released: %d %+v", status, result)
	}
	assertTransferState(t, fixture, id, "approved", 0)
}

func TestLegacyReservedTransferCannotBypassApproval(t *testing.T) {
	fixture := newOperationalFixture(t)
	id := createSecurityTransfer(t, fixture, true)
	if _, err := fixture.pool.Exec(context.Background(), "UPDATE transfer_orders SET status='reserved' WHERE organization_id=$1 AND id=$2", fixture.org, id); err != nil {
		t.Fatal(err)
	}
	status, result := fixture.call("POST", "/transfers/"+id+"/dispatch", map[string]any{}, "")
	if status != 409 {
		t.Fatalf("legacy transfer bypassed approval: %d %+v", status, result)
	}
}

func TestTransferValuationRoundsAggregateUpAndUsesConservativePrice(t *testing.T) {
	fixture := newOperationalFixture(t)
	configureTransferApproval(t, fixture)
	status, result := fixture.call("POST", "/approval-policies", map[string]any{"name": "Threshold", "min_amount_minor": 1, "approver_role": "branch_manager", "allow_self_approval": false}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	policy := result["id"].(string)
	if _, err := fixture.pool.Exec(context.Background(), "UPDATE supplier_products SET unit_cost_minor=1 WHERE organization_id=$1 AND product_id=$2", fixture.org, fixture.product); err != nil {
		t.Fatal(err)
	}
	status, result = fixture.call("POST", "/transfers", map[string]any{"source_location_id": fixture.location, "destination_location_id": fixture.shelf, "items": []item{{Product: fixture.product, Quantity: 1}}}, "")
	if status != 200 || result["approval_policy_id"] != policy {
		t.Fatalf("fractional minor value selected weaker policy: %d %+v", status, result)
	}
	priceTransferProduct(t, fixture, fixture.product, 2000)
	status, result = fixture.call("POST", "/approval-policies", map[string]any{"name": "High valuation", "min_amount_minor": 2000, "approver_role": "branch_manager", "allow_self_approval": false}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	policy = result["id"].(string)
	status, result = fixture.call("POST", "/transfers", map[string]any{"source_location_id": fixture.location, "destination_location_id": fixture.shelf, "items": []item{{Product: fixture.product, Quantity: 1000}}}, "")
	if status != 200 || result["approval_policy_id"] != policy {
		t.Fatalf("cheapest supplier bypassed higher threshold: %d %+v", status, result)
	}
}
