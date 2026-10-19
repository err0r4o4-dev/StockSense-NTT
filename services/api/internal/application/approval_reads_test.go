package application

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"testing"
	"time"
)

func approvalReadAs(t *testing.T, fixture operationalFixture, actor, organization, path string) (int, map[string]any) {
	t.Helper()
	handler := New(fixture.pool, "", "", func(context.Context) string { return actor }).Handler()
	request := httptest.NewRequest("GET", "/api/v1"+path, nil)
	request.Header.Set("X-Organization-ID", organization)
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	var result map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
		t.Fatalf("%s returned %d: %s", path, response.Code, response.Body.String())
	}
	return response.Code, result
}

func approvalReadOrder(t *testing.T, fixture operationalFixture, supplier string) string {
	t.Helper()
	status, result := fixture.call("POST", "/purchase-orders", map[string]any{
		"supplier_id":   supplier,
		"location_id":   fixture.location,
		"expected_date": time.Now().UTC().AddDate(0, 0, 3).Format("2006-01-02"),
		"items":         []item{{Product: fixture.product, Quantity: 1000}},
	}, "")
	if status != 200 {
		t.Fatalf("create purchase order: %d %+v", status, result)
	}
	return result["id"].(string)
}

func approvalReadSupplier(t *testing.T, fixture operationalFixture) string {
	t.Helper()
	status, result := fixture.call("POST", "/suppliers", map[string]any{"name": "Approval read supplier", "lead_time_days": 1}, "")
	if status != 200 {
		t.Fatalf("create supplier: %d %+v", status, result)
	}
	supplier := result["id"].(string)
	status, result = fixture.call("POST", "/supplier-products", map[string]any{"supplier_id": supplier, "product_id": fixture.product, "unit_cost_minor": 100, "moq_milli": 1000, "pack_milli": 1000}, "")
	if status != 200 {
		t.Fatalf("create supplier product: %d %+v", status, result)
	}
	return supplier
}

func TestApprovalReadsFilterBeforePaginationAndReportNextOffset(t *testing.T) {
	fixture := newOperationalFixture(t)
	supplier := approvalReadSupplier(t, fixture)
	draft := approvalReadOrder(t, fixture, supplier)
	first := approvalReadOrder(t, fixture, supplier)
	second := approvalReadOrder(t, fixture, supplier)
	_, err := fixture.pool.Exec(context.Background(), "UPDATE purchase_orders SET status='pending_approval',created_at=now()-interval '2 seconds' WHERE organization_id=$1 AND id=$2", fixture.org, first)
	if err != nil {
		t.Fatal(err)
	}
	_, err = fixture.pool.Exec(context.Background(), "UPDATE purchase_orders SET status='pending_approval',created_at=now()-interval '1 second' WHERE organization_id=$1 AND id=$2", fixture.org, second)
	if err != nil {
		t.Fatal(err)
	}
	status, result := fixture.call("GET", "/purchase-orders?status=pending_approval&limit=1&offset=0", nil, "")
	if status != 200 || len(result["items"].([]any)) != 1 || result["items"].([]any)[0].(map[string]any)["id"] != second || result["next_offset"] != float64(1) {
		t.Fatalf("first pending page: %d %+v", status, result)
	}
	status, result = fixture.call("GET", "/purchase-orders?status=pending_approval&limit=1&offset=1", nil, "")
	if status != 200 || len(result["items"].([]any)) != 1 || result["items"].([]any)[0].(map[string]any)["id"] != first || result["next_offset"] != nil {
		t.Fatalf("second pending page: %d %+v", status, result)
	}
	status, result = fixture.call("GET", "/purchase-orders?status=unknown", nil, "")
	if status != 422 {
		t.Fatalf("invalid status accepted: %d %+v", status, result)
	}
	status, result = fixture.call("GET", "/approvals?purchase_order_id=not-a-uuid", nil, "")
	if status != 422 {
		t.Fatalf("invalid approval filter accepted: %d %+v", status, result)
	}
	status, result = fixture.call("GET", "/purchase-orders?status=draft&limit=1&offset=1", nil, "")
	if status != 200 || len(result["items"].([]any)) != 0 || result["next_offset"] != nil || draft == "" {
		t.Fatalf("empty page next offset: %d %+v", status, result)
	}
}

func TestApprovalHistoryReadsFilterAndPaginateWithoutCrossingBranchesOrTenants(t *testing.T) {
	fixture := newOperationalFixture(t)
	supplier := approvalReadSupplier(t, fixture)
	first := approvalReadOrder(t, fixture, supplier)
	second := approvalReadOrder(t, fixture, supplier)
	for _, order := range []string{first, second} {
		_, err := fixture.pool.Exec(context.Background(), "INSERT INTO approval_decisions(organization_id,purchase_order_id,actor,decision,document_version,step_index,reason) VALUES($1,$2,'inventory-count-test-owner','recall',1,0,'')", fixture.org, order)
		if err != nil {
			t.Fatal(err)
		}
	}
	status, result := fixture.call("GET", "/approvals?purchase_order_id="+first+"&limit=1&offset=0", nil, "")
	if status != 200 || len(result["items"].([]any)) != 1 || result["items"].([]any)[0].(map[string]any)["purchase_order_id"] != first || result["next_offset"] != nil {
		t.Fatalf("filtered approval history: %d %+v", status, result)
	}
	status, result = fixture.call("GET", "/approvals?limit=1&offset=0", nil, "")
	if status != 200 || len(result["items"].([]any)) != 1 || result["next_offset"] != float64(1) {
		t.Fatalf("first approval page: %d %+v", status, result)
	}
	otherBranch := ""
	err := fixture.pool.QueryRow(context.Background(), "INSERT INTO branches(organization_id,name,code) VALUES($1,'Restricted other','READ-OTHER') RETURNING id", fixture.org).Scan(&otherBranch)
	if err != nil {
		t.Fatal(err)
	}
	var otherLocation string
	err = fixture.pool.QueryRow(context.Background(), "INSERT INTO locations(organization_id,branch_id,name,kind) VALUES($1,$2,'Restricted shelf','shelf') RETURNING id", fixture.org, otherBranch).Scan(&otherLocation)
	if err != nil {
		t.Fatal(err)
	}
	var foreignOrder string
	err = fixture.pool.QueryRow(context.Background(), "INSERT INTO purchase_orders(organization_id,supplier_id,location_id,total_minor,currency,supplier_name,lead_time_days,expected_date,created_by,status) SELECT organization_id,id,$2,100,'THB','Approval read supplier',1,current_date,'inventory-count-test-owner','pending_approval' FROM suppliers WHERE organization_id=$1 LIMIT 1 RETURNING id", fixture.org, otherLocation).Scan(&foreignOrder)
	if err != nil {
		t.Fatal(err)
	}
	_, err = fixture.pool.Exec(context.Background(), "INSERT INTO approval_decisions(organization_id,purchase_order_id,actor,decision,document_version,step_index,reason) VALUES($1,$2,'inventory-count-test-owner','recall',1,0,'')", fixture.org, foreignOrder)
	if err != nil {
		t.Fatal(err)
	}
	_, err = fixture.pool.Exec(context.Background(), "INSERT INTO approval_policies(organization_id,name,min_amount_minor,approver_role,allow_self_approval,branch_id) VALUES($1,'Restricted other policy',0,'organization_admin',false,$2)", fixture.org, otherBranch)
	if err != nil {
		t.Fatal(err)
	}
	restricted := fmt.Sprintf("approval-read-restricted-%d", time.Now().UnixNano())
	_, err = fixture.pool.Exec(context.Background(), "INSERT INTO users(subject) VALUES($1)", restricted)
	if err != nil {
		t.Fatal(err)
	}
	_, err = fixture.pool.Exec(context.Background(), "INSERT INTO memberships(organization_id,subject,role,branch_ids) VALUES($1,$2,'viewer',ARRAY[$3::uuid])", fixture.org, restricted, fixture.branch)
	if err != nil {
		t.Fatal(err)
	}
	status, result = approvalReadAs(t, fixture, restricted, fixture.org, "/purchase-orders?status=pending_approval")
	if status != 200 || len(result["items"].([]any)) != 0 {
		t.Fatalf("foreign branch order visible: %d %+v", status, result)
	}
	status, result = approvalReadAs(t, fixture, restricted, fixture.org, "/approvals")
	if status != 200 || len(result["items"].([]any)) != 2 {
		t.Fatalf("foreign branch approval visible: %d %+v", status, result)
	}
	status, result = approvalReadAs(t, fixture, restricted, fixture.org, "/approval-policies")
	if status != 200 || len(result["items"].([]any)) != 0 {
		t.Fatalf("foreign branch policy visible: %d %+v", status, result)
	}
	other := newOperationalFixture(t)
	status, result = approvalReadAs(t, fixture, restricted, other.org, "/purchase-orders")
	if status != 403 {
		t.Fatalf("cross tenant read accepted: %d %+v", status, result)
	}
}

func TestApprovalDecisionConcurrencyGuardsRejectStaleVersionAndStep(t *testing.T) {
	fixture := newOperationalFixture(t)
	supplier := approvalReadSupplier(t, fixture)
	status, result := fixture.call("POST", "/approval-policies", map[string]any{
		"name":                       "Two guarded decisions",
		"min_amount_minor":           0,
		"require_distinct_approvers": false,
		"steps": []any{
			map[string]any{"approver_role": "organization_admin", "allow_self_approval": false},
			map[string]any{"approver_role": "organization_admin", "allow_self_approval": false},
		},
	}, "")
	if status != 200 {
		t.Fatalf("create policy: %d %+v", status, result)
	}
	approver := fmt.Sprintf("approval-guard-%d", time.Now().UnixNano())
	status, result = fixture.call("POST", "/memberships", map[string]any{"subject": approver, "role": "organization_admin", "branch_ids": []string{fixture.branch}}, "")
	if status != 200 {
		t.Fatalf("create approver: %d %+v", status, result)
	}
	order := approvalReadOrder(t, fixture, supplier)
	path := "/purchase-orders/" + order
	status, result = fixture.call("POST", path+"/submit", map[string]any{}, "")
	if status != 200 {
		t.Fatalf("submit order: %d %+v", status, result)
	}
	status, result = fixture.call("POST", path+"/recall", map[string]any{"version": 1, "reason": "Re-open approval."}, "")
	if status != 200 {
		t.Fatalf("recall order: %d %+v", status, result)
	}
	status, result = fixture.call("POST", path+"/submit", map[string]any{}, "")
	if status != 200 || result["version"] != float64(2) {
		t.Fatalf("resubmit order: %d %+v", status, result)
	}
	status, result = fixtureCallAs(t, fixture, approver, path+"/approve", map[string]any{"version": 1, "step_index": 0})
	if status != 409 {
		t.Fatalf("stale version approved: %d %+v", status, result)
	}
	for _, body := range []map[string]any{{"version": 0, "step_index": 0}, {"version": 2, "step_index": -1}} {
		status, result = fixtureCallAs(t, fixture, approver, path+"/approve", body)
		if status != 422 {
			t.Fatalf("invalid decision guard accepted: %d %+v", status, result)
		}
	}
	status, result = fixtureCallAs(t, fixture, approver, path+"/approve", map[string]any{"version": 2, "step_index": 0})
	if status != 200 || result["approval_step_index"] != float64(1) {
		t.Fatalf("current first step rejected: %d %+v", status, result)
	}
	for _, body := range []map[string]any{{}, {"version": 2}, {"step_index": 1}, {"version": nil, "step_index": 1}, {"version": 2, "step_index": nil}} {
		status, result = fixtureCallAs(t, fixture, approver, path+"/approve", body)
		if status != 422 {
			t.Fatalf("missing approval guard accepted: %d %+v", status, result)
		}
	}
	var decisions, step int
	if err := fixture.pool.QueryRow(context.Background(), "SELECT count(*) FROM approval_decisions WHERE organization_id=$1 AND purchase_order_id=$2", fixture.org, order).Scan(&decisions); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		action string
		body   map[string]any
	}{
		{"reject", map[string]any{}},
		{"reject", map[string]any{"version": 2}},
		{"reject", map[string]any{"step_index": 1}},
		{"reject", map[string]any{"version": nil, "step_index": 1}},
		{"reject", map[string]any{"version": 2, "step_index": nil}},
		{"request-changes", map[string]any{"reason": "Guarded request changes."}},
		{"request-changes", map[string]any{"reason": "Guarded request changes.", "version": 2}},
		{"request-changes", map[string]any{"reason": "Guarded request changes.", "step_index": 1}},
		{"request-changes", map[string]any{"reason": "Guarded request changes.", "version": nil, "step_index": 1}},
		{"request-changes", map[string]any{"reason": "Guarded request changes.", "version": 2, "step_index": nil}},
	} {
		status, result = fixtureCallAs(t, fixture, approver, path+"/"+test.action, test.body)
		if status != 422 {
			t.Fatalf("missing %s guard accepted: %d %+v", test.action, status, result)
		}
		if err := fixture.pool.QueryRow(context.Background(), "SELECT count(*) FROM approval_decisions WHERE organization_id=$1 AND purchase_order_id=$2", fixture.org, order).Scan(&step); err != nil {
			t.Fatal(err)
		}
		if step != decisions {
			t.Fatalf("invalid %s inserted a decision: %d != %d", test.action, step, decisions)
		}
		if err := fixture.pool.QueryRow(context.Background(), "SELECT approval_step_index FROM purchase_orders WHERE organization_id=$1 AND id=$2", fixture.org, order).Scan(&step); err != nil {
			t.Fatal(err)
		}
		if step != 1 {
			t.Fatalf("invalid %s advanced the approval step: %d", test.action, step)
		}
	}
	status, result = fixtureCallAs(t, fixture, approver, path+"/approve", map[string]any{"version": 2, "step_index": 0})
	if status != 409 {
		t.Fatalf("stale step approved: %d %+v", status, result)
	}
	status, result = fixtureCallAs(t, fixture, approver, path+"/approve", map[string]any{"version": 2, "step_index": 1})
	if status != 200 || result["status"] != "approved" {
		t.Fatalf("current second step rejected: %d %+v", status, result)
	}
}
