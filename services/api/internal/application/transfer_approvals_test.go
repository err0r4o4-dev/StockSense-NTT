package application

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http/httptest"
	"testing"
	"time"
)

func transferCallAs(t *testing.T, fixture operationalFixture, actor, method, path string, body any) (int, map[string]any) {
	t.Helper()
	handler := New(fixture.pool, "", "", func(context.Context) string { return actor }).Handler()
	var reader io.Reader
	if body != nil {
		data, _ := json.Marshal(body)
		reader = bytes.NewReader(data)
	}
	request := httptest.NewRequest(method, "/api/v1"+path, reader)
	request.Header.Set("X-Organization-ID", fixture.org)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Idempotency-Key", fmt.Sprintf("transfer-key-%d", time.Now().UnixNano()))
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	var result map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
		return response.Code, map[string]any{"raw": response.Body.String()}
	}
	return response.Code, result
}

func TestTransferApprovalPolicyEvaluationAndPendingApproval(t *testing.T) {
	fixture := newOperationalFixture(t)
	priceTransferProduct(t, fixture, fixture.product, 100)
	create := func(path string, body any) string {
		status, result := fixture.call("POST", path, body, "")
		if status >= 300 {
			t.Fatalf("POST %s failed with %d: %+v", path, status, result)
		}
		return result["id"].(string)
	}

	sourceBranch := create("/branches", map[string]any{"code": "SRC", "name": "Source Branch"})
	destBranch := create("/branches", map[string]any{"code": "DST", "name": "Destination Branch"})
	sourceLoc := create("/locations", map[string]any{"branch_id": sourceBranch, "name": "Source Warehouse", "kind": "warehouse"})
	destLoc := create("/locations", map[string]any{"branch_id": destBranch, "name": "Dest Warehouse", "kind": "warehouse"})

	// Stock the source location
	status, result := fixture.call("POST", "/inventory/adjustments", map[string]any{
		"location_id":    sourceLoc,
		"product_id":     fixture.product,
		"quantity_milli": 10000,
		"reason":         "Initial stock",
	}, "")
	if status != 200 {
		t.Fatalf("stock adjustment failed: %d, %+v", status, result)
	}

	// Create an approval policy requiring branch manager approval
	policyStatus, policyRes := fixture.call("POST", "/approval-policies", map[string]any{
		"name":             "Transfer Branch Policy",
		"min_amount_minor": 0,
		"branch_id":        destBranch,
		"steps": []map[string]any{
			{"approver_role": "branch_manager", "allow_self_approval": false},
		},
		"expires_after_hours":        24,
		"require_distinct_approvers": true,
	}, "")
	if policyStatus != 200 {
		t.Fatalf("create approval policy failed: %d, %+v", policyStatus, policyRes)
	}
	policyId := policyRes["id"].(string)

	// Create transfer order
	transferPayload := map[string]any{
		"source_location_id":      sourceLoc,
		"destination_location_id": destLoc,
		"items": []item{
			{Product: fixture.product, Quantity: 4000},
		},
		"expected_date": time.Now().UTC().AddDate(0, 0, 1).Format("2006-01-02"),
	}
	status, result = fixture.call("POST", "/transfers", transferPayload, "")
	if status != 200 {
		t.Fatalf("create transfer failed: %d, %+v", status, result)
	}
	transferId := result["id"].(string)

	// Transfer should be pending approval with matching policy
	if result["status"] != "pending_approval" {
		t.Fatalf("expected status pending_approval, got %v", result["status"])
	}
	if result["approval_policy_id"] != policyId {
		t.Fatalf("expected approval_policy_id %s, got %v", policyId, result["approval_policy_id"])
	}

	// Verify source stock is reserved
	var reserved int64
	err := fixture.pool.QueryRow(context.Background(), "SELECT reserved_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", fixture.org, sourceLoc, fixture.product).Scan(&reserved)
	if err != nil || reserved != 0 {
		t.Fatalf("pending approval must not reserve stock, got %d (err: %v)", reserved, err)
	}

	// Dispatch attempt should fail because transfer is pending approval
	status, result = fixture.call("POST", "/transfers/"+transferId+"/dispatch", map[string]any{}, "")
	if status != 409 {
		t.Fatalf("expected 409 when dispatching unapproved transfer, got %d: %+v", status, result)
	}

	// Approver checks:
	// 1. Self-approval blocked (fixture actor is creator and allow_self_approval is false)
	status, result = fixture.call("POST", "/transfers/"+transferId+"/approve", map[string]any{
		"version":    1,
		"step_index": 0,
		"reason":     "Self approving",
	}, "")
	if status != 403 {
		t.Fatalf("expected 403 for self-approval, got %d: %+v", status, result)
	}

	// 2. Unrelated branch manager cannot approve
	otherBranch := create("/branches", map[string]any{"code": "OTH", "name": "Other Branch"})
	unrelatedActor := "unrelated-manager-sub"
	_, _ = fixture.pool.Exec(context.Background(), "INSERT INTO users(subject) VALUES($1) ON CONFLICT DO NOTHING", unrelatedActor)
	_, _ = fixture.pool.Exec(context.Background(), "INSERT INTO memberships(organization_id,subject,role,branch_ids) VALUES($1,$2,'branch_manager',ARRAY[$3::uuid])", fixture.org, unrelatedActor, otherBranch)

	status, result = transferCallAs(t, fixture, unrelatedActor, "POST", "/transfers/"+transferId+"/approve", map[string]any{
		"version":    1,
		"step_index": 0,
		"reason":     "Unrelated branch manager approving",
	})
	if status != 403 {
		t.Fatalf("expected 403 for unrelated branch manager, got %d: %+v", status, result)
	}

	// 3. Authorized destination branch manager approves
	destActor := "dest-manager-sub"
	_, _ = fixture.pool.Exec(context.Background(), "INSERT INTO users(subject) VALUES($1) ON CONFLICT DO NOTHING", destActor)
	_, _ = fixture.pool.Exec(context.Background(), "INSERT INTO memberships(organization_id,subject,role,branch_ids) VALUES($1,$2,'branch_manager',ARRAY[$3::uuid])", fixture.org, destActor, destBranch)

	status, result = transferCallAs(t, fixture, destActor, "POST", "/transfers/"+transferId+"/approve", map[string]any{
		"version":    1,
		"step_index": 0,
		"reason":     "Destination manager approved",
	})
	if status != 200 {
		t.Fatalf("expected 200 for destination branch manager approval, got %d: %+v", status, result)
	}
	if result["status"] != "approved" {
		t.Fatalf("expected status approved, got %v", result["status"])
	}

	// Now dispatch succeeds
	status, result = fixture.call("POST", "/transfers/"+transferId+"/dispatch", map[string]any{}, "")
	if status != 200 {
		t.Fatalf("expected 200 on dispatch after approval, got %d: %+v", status, result)
	}
	if result["status"] != "in_transit" {
		t.Fatalf("expected status in_transit, got %v", result["status"])
	}

	// Verify source reservation was consumed
	err = fixture.pool.QueryRow(context.Background(), "SELECT reserved_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", fixture.org, sourceLoc, fixture.product).Scan(&reserved)
	if err != nil || reserved != 0 {
		t.Fatalf("expected reserved_milli 0 after dispatch, got %d (err: %v)", reserved, err)
	}

	// Verify approval decision was recorded
	status, result = fixture.call("GET", "/approvals?transfer_order_id="+transferId, nil, "")
	if status != 200 {
		t.Fatalf("GET /approvals failed: %d, %+v", status, result)
	}
	items := result["items"].([]any)
	if len(items) != 1 {
		t.Fatalf("expected 1 approval decision, got %d", len(items))
	}
	decision := items[0].(map[string]any)
	if decision["decision"] != "approve" || decision["document_type"] != "transfer" {
		t.Fatalf("unexpected decision record: %+v", decision)
	}
}

func TestTransferApprovalRejectionDoesNotReserveStock(t *testing.T) {
	fixture := newOperationalFixture(t)
	priceTransferProduct(t, fixture, fixture.product, 100)
	create := func(path string, body any) string {
		status, result := fixture.call("POST", path, body, "")
		if status >= 300 {
			t.Fatalf("POST %s failed with %d: %+v", path, status, result)
		}
		return result["id"].(string)
	}

	sourceBranch := create("/branches", map[string]any{"code": "SREJ", "name": "Source Rej Branch"})
	destBranch := create("/branches", map[string]any{"code": "DREJ", "name": "Dest Rej Branch"})
	sourceLoc := create("/locations", map[string]any{"branch_id": sourceBranch, "name": "Source Rej Wh", "kind": "warehouse"})
	destLoc := create("/locations", map[string]any{"branch_id": destBranch, "name": "Dest Rej Wh", "kind": "warehouse"})

	// Stock source
	fixture.call("POST", "/inventory/adjustments", map[string]any{
		"location_id":    sourceLoc,
		"product_id":     fixture.product,
		"quantity_milli": 10000,
		"reason":         "Initial stock",
	}, "")

	// Create policy
	fixture.call("POST", "/approval-policies", map[string]any{
		"name":             "Rejection Policy",
		"min_amount_minor": 0,
		"branch_id":        sourceBranch,
		"steps": []map[string]any{
			{"approver_role": "branch_manager", "allow_self_approval": true},
		},
		"expires_after_hours": 24,
	}, "")

	// Create transfer
	status, result := fixture.call("POST", "/transfers", map[string]any{
		"source_location_id":      sourceLoc,
		"destination_location_id": destLoc,
		"items": []item{
			{Product: fixture.product, Quantity: 3000},
		},
	}, "")
	if status != 200 {
		t.Fatalf("create transfer failed: %d, %+v", status, result)
	}
	transferId := result["id"].(string)

	var reserved int64
	fixture.pool.QueryRow(context.Background(), "SELECT reserved_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", fixture.org, sourceLoc, fixture.product).Scan(&reserved)
	if reserved != 0 {
		t.Fatalf("pending approval reserved stock: %d", reserved)
	}

	// Reject transfer
	status, result = fixture.call("POST", "/transfers/"+transferId+"/reject", map[string]any{
		"version":    1,
		"step_index": 0,
		"reason":     "Capacity full at destination",
	}, "")
	if status != 200 {
		t.Fatalf("expected 200 on reject, got %d: %+v", status, result)
	}
	if result["status"] != "rejected" {
		t.Fatalf("expected status rejected, got %v", result["status"])
	}

	// Verify reservation released!
	fixture.pool.QueryRow(context.Background(), "SELECT reserved_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", fixture.org, sourceLoc, fixture.product).Scan(&reserved)
	if reserved != 0 {
		t.Fatalf("expected reserved_milli 0 after rejection, got %d", reserved)
	}

	// Dispatch should fail on rejected transfer
	status, result = fixture.call("POST", "/transfers/"+transferId+"/dispatch", map[string]any{}, "")
	if status != 409 {
		t.Fatalf("expected 409 on dispatching rejected transfer, got %d", status)
	}
}

func TestTransferCancellationReleasesReservedStock(t *testing.T) {
	fixture := newOperationalFixture(t)
	configureTransferApproval(t, fixture)
	create := func(path string, body any) string {
		status, result := fixture.call("POST", path, body, "")
		if status >= 300 {
			t.Fatalf("POST %s failed with %d: %+v", path, status, result)
		}
		return result["id"].(string)
	}

	sourceBranch := create("/branches", map[string]any{"code": "SCNC", "name": "Source Cnc Branch"})
	destBranch := create("/branches", map[string]any{"code": "DCNC", "name": "Dest Cnc Branch"})
	sourceLoc := create("/locations", map[string]any{"branch_id": sourceBranch, "name": "Source Cnc Wh", "kind": "warehouse"})
	destLoc := create("/locations", map[string]any{"branch_id": destBranch, "name": "Dest Cnc Wh", "kind": "warehouse"})

	fixture.call("POST", "/inventory/adjustments", map[string]any{
		"location_id":    sourceLoc,
		"product_id":     fixture.product,
		"quantity_milli": 10000,
		"reason":         "Initial stock",
	}, "")

	// Create transfer without policy -> status is reserved
	status, result := fixture.call("POST", "/transfers", map[string]any{
		"source_location_id":      sourceLoc,
		"destination_location_id": destLoc,
		"items": []item{
			{Product: fixture.product, Quantity: 2500},
		},
	}, "")
	if status != 200 {
		t.Fatalf("create transfer failed: %d, %+v", status, result)
	}
	transferId := result["id"].(string)
	approveSecurityTransfer(t, fixture, transferId)

	var reserved int64
	fixture.pool.QueryRow(context.Background(), "SELECT reserved_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", fixture.org, sourceLoc, fixture.product).Scan(&reserved)
	if reserved != 2500 {
		t.Fatalf("expected reserved 2500, got %d", reserved)
	}

	// Cancel transfer
	status, result = fixture.call("POST", "/transfers/"+transferId+"/cancel", map[string]any{}, "")
	if status != 200 {
		t.Fatalf("cancel transfer failed: %d, %+v", status, result)
	}
	if result["status"] != "cancelled" {
		t.Fatalf("expected status cancelled, got %v", result["status"])
	}

	// Verify reservation released
	fixture.pool.QueryRow(context.Background(), "SELECT reserved_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", fixture.org, sourceLoc, fixture.product).Scan(&reserved)
	if reserved != 0 {
		t.Fatalf("expected reserved_milli 0 after cancellation, got %d", reserved)
	}
}

func TestTransferMultiStepApprovalAndDistinctApprovers(t *testing.T) {
	fixture := newOperationalFixture(t)
	priceTransferProduct(t, fixture, fixture.product, 100)
	create := func(path string, body any) string {
		status, result := fixture.call("POST", path, body, "")
		if status >= 300 {
			t.Fatalf("POST %s failed with %d: %+v", path, status, result)
		}
		return result["id"].(string)
	}

	sourceBranch := create("/branches", map[string]any{"code": "MS_S", "name": "MultiStep Source"})
	destBranch := create("/branches", map[string]any{"code": "MS_D", "name": "MultiStep Dest"})
	sourceLoc := create("/locations", map[string]any{"branch_id": sourceBranch, "name": "MS Warehouse S", "kind": "warehouse"})
	destLoc := create("/locations", map[string]any{"branch_id": destBranch, "name": "MS Warehouse D", "kind": "warehouse"})

	fixture.call("POST", "/inventory/adjustments", map[string]any{
		"location_id":    sourceLoc,
		"product_id":     fixture.product,
		"quantity_milli": 15000,
		"reason":         "Initial stock",
	}, "")

	// 2 steps: step 0 = branch_manager, step 1 = organization_admin, require_distinct_approvers = true
	fixture.call("POST", "/approval-policies", map[string]any{
		"name":             "Two Step Policy",
		"min_amount_minor": 0,
		"branch_id":        sourceBranch,
		"steps": []map[string]any{
			{"approver_role": "branch_manager", "allow_self_approval": true},
			{"approver_role": "organization_admin", "allow_self_approval": true},
		},
		"expires_after_hours":        24,
		"require_distinct_approvers": true,
	}, "")

	// Create transfer
	status, result := fixture.call("POST", "/transfers", map[string]any{
		"source_location_id":      sourceLoc,
		"destination_location_id": destLoc,
		"items": []item{
			{Product: fixture.product, Quantity: 5000},
		},
	}, "")
	if status != 200 {
		t.Fatalf("create transfer failed: %d, %+v", status, result)
	}
	transferId := result["id"].(string)

	managerActor := "step0-mgr-sub"
	_, _ = fixture.pool.Exec(context.Background(), "INSERT INTO users(subject) VALUES($1) ON CONFLICT DO NOTHING", managerActor)
	_, _ = fixture.pool.Exec(context.Background(), "INSERT INTO memberships(organization_id,subject,role,branch_ids) VALUES($1,$2,'branch_manager',ARRAY[$3::uuid])", fixture.org, managerActor, sourceBranch)

	// Step 0 approved by branch manager
	status, result = transferCallAs(t, fixture, managerActor, "POST", "/transfers/"+transferId+"/approve", map[string]any{
		"version":    1,
		"step_index": 0,
		"reason":     "Step 0 manager approved",
	})
	if status != 200 {
		t.Fatalf("step 0 approval failed: %d, %+v", status, result)
	}
	if result["status"] != "pending_approval" || result["approval_step_index"] != float64(1) {
		t.Fatalf("expected pending_approval at step 1, got status=%v, step=%v", result["status"], result["approval_step_index"])
	}

	// Dispatch still blocked
	status, result = fixture.call("POST", "/transfers/"+transferId+"/dispatch", map[string]any{}, "")
	if status != 409 {
		t.Fatalf("dispatch should be blocked at step 1, got %d", status)
	}

	// Step 1: manager cannot approve because role is organization_admin
	status, result = transferCallAs(t, fixture, managerActor, "POST", "/transfers/"+transferId+"/approve", map[string]any{
		"version":    1,
		"step_index": 1,
		"reason":     "Manager trying step 1",
	})
	if status != 403 {
		t.Fatalf("manager should not be able to approve step 1, got %d", status)
	}

	// Step 1 approved by organization admin (fixture actor)
	status, result = fixture.call("POST", "/transfers/"+transferId+"/approve", map[string]any{
		"version":    1,
		"step_index": 1,
		"reason":     "Admin approved step 1",
	}, "")
	if status != 200 {
		t.Fatalf("step 1 approval failed: %d, %+v", status, result)
	}
	if result["status"] != "approved" {
		t.Fatalf("expected status approved after both steps, got %v", result["status"])
	}

	// Now dispatch succeeds
	status, result = fixture.call("POST", "/transfers/"+transferId+"/dispatch", map[string]any{}, "")
	if status != 200 {
		t.Fatalf("dispatch failed after full approval: %d, %+v", status, result)
	}
	if result["status"] != "in_transit" {
		t.Fatalf("expected status in_transit, got %v", result["status"])
	}
}
