package application

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"testing"
	"time"
)

func fixtureCallAs(t *testing.T, fixture operationalFixture, actor, path string, body any) (int, map[string]any) {
	t.Helper()
	handler := New(fixture.pool, "", "", func(context.Context) string { return actor }).Handler()
	request := httptest.NewRequest("POST", "/api/v1"+path, bytes.NewReader(jsonBytes(body)))
	request.Header.Set("X-Organization-ID", fixture.org)
	request.Header.Set("Idempotency-Key", fmt.Sprintf("approval-fixture-%d", time.Now().UnixNano()))
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	var result map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	return response.Code, result
}

func TestMultistepApprovalsExpireAndRevalidateApproverMembership(t *testing.T) {
	fixture := newOperationalFixture(t)
	create := func(path string, body any) map[string]any {
		status, result := fixture.call("POST", path, body, "")
		if status >= 300 {
			t.Fatal(path, status, result)
		}
		return result
	}
	supplier := create("/suppliers", map[string]any{"name": "Approved supplier", "lead_time_days": 1})["id"].(string)
	create("/supplier-products", map[string]any{"supplier_id": supplier, "product_id": fixture.product, "unit_cost_minor": 100, "moq_milli": 1000, "pack_milli": 1000})
	create("/approval-policies", map[string]any{"name": "Two authorities", "min_amount_minor": 0, "expires_after_hours": 2, "steps": []any{map[string]any{"approver_role": "purchasing_manager", "allow_self_approval": false}, map[string]any{"approver_role": "organization_admin", "allow_self_approval": false}}})
	manager, administrator := "approval-manager-"+fixture.org, "approval-admin-"+fixture.org
	create("/memberships", map[string]any{"subject": manager, "role": "purchasing_manager", "branch_ids": []string{fixture.branch}})
	create("/memberships", map[string]any{"subject": administrator, "role": "organization_admin", "branch_ids": []string{fixture.branch}})
	order := create("/purchase-orders", map[string]any{"supplier_id": supplier, "location_id": fixture.location, "expected_date": time.Now().UTC().AddDate(0, 0, 3).Format("2006-01-02"), "items": []item{{Product: fixture.product, Quantity: 2000}}})["id"].(string)
	create("/purchase-orders/"+order+"/submit", map[string]any{})
	status, result := fixtureCallAs(t, fixture, manager, "/purchase-orders/"+order+"/approve", map[string]any{"version": 1, "step_index": 0})
	if status != 200 || result["status"] != "pending_approval" {
		t.Fatalf("first step incorrectly finished workflow: %d %+v", status, result)
	}
	status, result = fixtureCallAs(t, fixture, manager, "/purchase-orders/"+order+"/approve", map[string]any{"version": 1, "step_index": 1})
	if status != 403 {
		t.Fatalf("wrong second approver accepted %d %+v", status, result)
	}
	status, result = fixture.call("POST", "/purchase-orders/"+order+"/release", map[string]any{}, "")
	if status != 409 {
		t.Fatal("unfinished approvals released", status, result)
	}
	status, result = fixtureCallAs(t, fixture, administrator, "/purchase-orders/"+order+"/approve", map[string]any{"version": 1, "step_index": 1})
	if status != 200 || result["status"] != "approved" {
		t.Fatal(status, result)
	}
	_, err := fixture.pool.Exec(context.Background(), "UPDATE purchase_orders SET approval_expires_at=now()-interval '1 second' WHERE organization_id=$1 AND id=$2", fixture.org, order)
	if err != nil {
		t.Fatal(err)
	}
	status, result = fixture.call("POST", "/purchase-orders/"+order+"/release", map[string]any{}, "")
	if status != 409 {
		t.Fatal("expired approvals released", status, result)
	}
	_, err = fixture.pool.Exec(context.Background(), "UPDATE purchase_orders SET approval_expires_at=now()+interval '1 hour' WHERE organization_id=$1 AND id=$2", fixture.org, order)
	if err != nil {
		t.Fatal(err)
	}
	create("/memberships", map[string]any{"subject": manager, "role": "viewer", "branch_ids": []string{fixture.branch}})
	status, result = fixture.call("POST", "/purchase-orders/"+order+"/release", map[string]any{}, "")
	if status != 409 {
		t.Fatal("revoked approver authority released", status, result)
	}
	create("/memberships", map[string]any{"subject": manager, "role": "purchasing_manager", "branch_ids": []string{fixture.branch}})
	result = create("/purchase-orders/"+order+"/release", map[string]any{})
	if result["status"] != "released" {
		t.Fatal(result)
	}
}

func TestApprovalChangesRetainReasonsAndRepriceVersionedDraft(t *testing.T) {
	fixture := newOperationalFixture(t)
	create := func(path string, body any) map[string]any {
		status, result := fixture.call("POST", path, body, "")
		if status != 200 {
			t.Fatal(path, status, result)
		}
		return result
	}
	supplier := create("/suppliers", map[string]any{"name": "Revision supplier", "lead_time_days": 1})["id"].(string)
	terms := map[string]any{"supplier_id": supplier, "product_id": fixture.product, "unit_cost_minor": 100, "moq_milli": 1000, "pack_milli": 1000}
	create("/supplier-products", terms)
	create("/approval-policies", map[string]any{"name": "Revision approval", "approver_role": "organization_admin", "allow_self_approval": false})
	approver := "revision-approver-" + fixture.org
	create("/memberships", map[string]any{"subject": approver, "role": "organization_admin", "branch_ids": []string{fixture.branch}})
	body := map[string]any{"supplier_id": supplier, "location_id": fixture.location, "expected_date": time.Now().UTC().AddDate(0, 0, 3).Format("2006-01-02"), "items": []item{{Product: fixture.product, Quantity: 2000}}}
	order := create("/purchase-orders", body)["id"].(string)
	path := "/purchase-orders/" + order
	create(path+"/submit", map[string]any{})
	reason := "Reduce quantity after reviewing demand."
	status, result := fixtureCallAs(t, fixture, approver, path+"/request-changes", map[string]any{"reason": reason, "version": 1, "step_index": 0})
	if status != 200 || result["status"] != "draft" || result["version"] != float64(2) {
		t.Fatal(status, result)
	}
	status, result = fixture.call("GET", "/approvals", nil, "")
	if status != 200 || result["items"].([]any)[0].(map[string]any)["reason"] != reason {
		t.Fatalf("change reason not retained: %d %+v", status, result)
	}
	terms["unit_cost_minor"] = 150
	create("/supplier-products", terms)
	body["version"] = 2
	body["items"] = []item{{Product: fixture.product, Quantity: 1000}}
	status, result = fixture.call("PATCH", path, body, "")
	if status != 200 || result["version"] != float64(3) || result["total_minor"] != float64(150) {
		t.Fatalf("draft not repriced/versioned: %d %+v", status, result)
	}
	status, result = fixture.call("PATCH", path, body, "")
	if status != 409 {
		t.Fatalf("stale draft overwrite accepted: %d %+v", status, result)
	}
	create(path+"/submit", map[string]any{})
	body["version"] = 3
	status, result = fixture.call("PATCH", path, body, "")
	if status != 409 {
		t.Fatalf("pending document edited: %d %+v", status, result)
	}
	status, result = fixtureCallAs(t, fixture, approver, path+"/approve", map[string]any{"version": 3, "step_index": 0})
	if status != 200 {
		t.Fatal(status, result)
	}
	result = create(path+"/recall", map[string]any{"version": 3, "reason": "Delivery schedule changed."})
	if result["status"] != "draft" || result["approved_version"] != nil || result["version"] != float64(4) {
		t.Fatalf("recall retained approval: %+v", result)
	}
	status, result = fixture.call("POST", path+"/release", map[string]any{}, "")
	if status != 409 {
		t.Fatalf("recalled approval released: %d %+v", status, result)
	}
	create(path+"/submit", map[string]any{})
	status, result = fixtureCallAs(t, fixture, approver, path+"/approve", map[string]any{"version": 4, "step_index": 0})
	if status != 200 {
		t.Fatal(status, result)
	}
	create(path+"/release", map[string]any{})
	status, result = fixture.call("POST", path+"/recall", map[string]any{"version": 4, "reason": "Too late."}, "")
	if status != 409 {
		t.Fatalf("released order recalled: %d %+v", status, result)
	}
}
