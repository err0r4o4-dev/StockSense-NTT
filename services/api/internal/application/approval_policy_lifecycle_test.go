package application

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func policyLifecycleFixture(t *testing.T) operationalFixture {
	t.Helper()
	databaseURL := os.Getenv("STOCKSENSE_TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("real PostgreSQL integration requires explicit configuration")
	}
	ctx := context.Background()
	admin, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(admin.Close)
	schema := pgx.Identifier{fmt.Sprintf("stocksense_policy_lifecycle_%d", time.Now().UnixNano())}.Sanitize()
	if _, err = admin.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := admin.Exec(ctx, "DROP SCHEMA "+schema+" CASCADE"); err != nil {
			t.Errorf("remove disposable policy schema: %v", err)
		}
	})
	scopedURL, err := url.Parse(databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	query := scopedURL.Query()
	query.Set("search_path", schema+",public")
	scopedURL.RawQuery = query.Encode()
	t.Setenv("STOCKSENSE_TEST_DATABASE_URL", scopedURL.String())
	pool, err := pgxpool.New(ctx, scopedURL.String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	migrations, err := filepath.Glob("../../migrations/*.up.sql")
	if err != nil || len(migrations) == 0 {
		t.Fatalf("discover migrations: %v", err)
	}
	for _, migration := range migrations {
		body, err := os.ReadFile(migration)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = pool.Exec(ctx, string(body)); err != nil {
			t.Fatalf("%s: %v", migration, err)
		}
	}
	return newOperationalFixture(t)
}

func policyLifecycleAs(t *testing.T, pool *pgxpool.Pool, actor, org, method, path string, body any) (int, map[string]any) {
	t.Helper()
	handler := New(pool, "", "", func(context.Context) string { return actor }).Handler()
	request := httptest.NewRequest(method, "/api/v1"+path, bytes.NewReader(jsonBytes(body)))
	request.Header.Set("X-Organization-ID", org)
	request.Header.Set("Idempotency-Key", fmt.Sprintf("policy-lifecycle-%d", time.Now().UnixNano()))
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	var result map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
		t.Fatalf("%s %s: %d %s", method, path, response.Code, response.Body.String())
	}
	return response.Code, result
}

func TestApprovalPolicyLifecycleVersionsAndSnapshots(t *testing.T) {
	fixture := policyLifecycleFixture(t)
	status, policy := fixture.call("POST", "/approval-policies", map[string]any{"name": "Original", "approver_role": "organization_admin", "allow_self_approval": true}, "")
	if status != 200 || policy["version"] != float64(1) || policy["active"] != true {
		t.Fatalf("compatible create defaults: %d %+v", status, policy)
	}
	path := "/approval-policies/" + policy["id"].(string)
	supplier := approvalReadSupplier(t, fixture)
	oldOrder := approvalReadOrder(t, fixture, supplier)
	status, snapshot := fixture.call("POST", "/purchase-orders/"+oldOrder+"/submit", map[string]any{}, "")
	if status != 200 {
		t.Fatal(status, snapshot)
	}
	replacement := map[string]any{"version": 1, "name": "Replacement", "min_amount_minor": 0, "branch_id": fixture.branch, "expires_after_hours": 48, "require_distinct_approvers": false, "steps": []approvalStep{{"purchasing_manager", false}, {"organization_admin", false}}}
	status, policy = fixture.call("PATCH", path, replacement, "policy-edit-replay")
	if status != 200 || policy["version"] != float64(2) || policy["active"] != true || policy["name"] != "Replacement" {
		t.Fatalf("replace policy: %d %+v", status, policy)
	}
	status, replay := fixture.call("PATCH", path, replacement, "policy-edit-replay")
	if status != 200 || !bytes.Equal(jsonBytes(policy), jsonBytes(replay)) {
		t.Fatalf("edit replay changed response: %d %+v", status, replay)
	}
	changedPayload := map[string]any{}
	for key, value := range replacement {
		changedPayload[key] = value
	}
	changedPayload["name"] = "Different payload"
	status, result := fixture.call("PATCH", path, changedPayload, "policy-edit-replay")
	if status != 409 {
		t.Fatalf("changed idempotent edit accepted: %d %+v", status, result)
	}
	status, result = fixture.call("PATCH", path, replacement, "")
	if status != 409 {
		t.Fatalf("stale edit accepted: %d %+v", status, result)
	}
	newOrder := approvalReadOrder(t, fixture, supplier)
	status, submitted := fixture.call("POST", "/purchase-orders/"+newOrder+"/submit", map[string]any{}, "")
	if status != 200 || submitted["approver_role"] != "purchasing_manager" || submitted["require_distinct_approvers"] != false || len(submitted["approval_steps"].([]any)) != 2 {
		t.Fatalf("new submission did not use replacement: %d %+v", status, submitted)
	}
	for _, transition := range []struct {
		action  string
		version int
		active  bool
	}{{"deactivate", 2, false}, {"reactivate", 3, true}} {
		body := map[string]any{"version": transition.version}
		key := "policy-" + transition.action + "-replay"
		status, policy = fixture.call("POST", path+"/"+transition.action, body, key)
		if status != 200 || policy["version"] != float64(transition.version+1) || policy["active"] != transition.active {
			t.Fatalf("%s: %d %+v", transition.action, status, policy)
		}
		status, replay = fixture.call("POST", path+"/"+transition.action, body, key)
		if status != 200 || !bytes.Equal(jsonBytes(policy), jsonBytes(replay)) {
			t.Fatalf("%s replay: %d %+v", transition.action, status, replay)
		}
		status, result = fixture.call("POST", path+"/"+transition.action, body, "")
		if status != 409 {
			t.Fatalf("stale %s accepted: %d %+v", transition.action, status, result)
		}
		if !transition.active {
			blocked := approvalReadOrder(t, fixture, supplier)
			status, result = fixture.call("POST", "/purchase-orders/"+blocked+"/submit", map[string]any{}, "")
			if status != 409 {
				t.Fatalf("inactive policy selected: %d %+v", status, result)
			}
		}
	}
	status, result = fixture.call("GET", "/purchase-orders", nil, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	found := false
	for _, entry := range result["items"].([]any) {
		order := entry.(map[string]any)
		if order["id"] == oldOrder {
			found = true
			for _, field := range []string{"approval_steps", "approval_step_index", "approval_expires_at", "require_distinct_approvers", "approval_policy_id", "approver_role", "allow_self_approval", "version", "status"} {
				if !bytes.Equal(jsonBytes(order[field]), jsonBytes(snapshot[field])) {
					t.Fatalf("submitted snapshot %s changed: %v != %v", field, order[field], snapshot[field])
				}
			}
		}
	}
	if !found {
		t.Fatal("submitted order missing from reads")
	}
	status, result = fixture.call("POST", path+"/deactivate", map[string]any{"version": 4}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	status, result = fixture.call("POST", "/purchase-orders/"+oldOrder+"/approve", map[string]any{"version": 1, "step_index": 0}, "")
	if status != 200 || result["status"] != "approved" {
		t.Fatalf("inactive policy broke frozen approval: %d %+v", status, result)
	}
	status, result = fixture.call("POST", path+"/reactivate", map[string]any{"version": 5}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	futureOrder := approvalReadOrder(t, fixture, supplier)
	status, result = fixture.call("POST", "/purchase-orders/"+futureOrder+"/submit", map[string]any{}, "")
	if status != 200 || result["approval_policy_id"] != policy["id"] {
		t.Fatalf("reactivation did not permit future submission: %d %+v", status, result)
	}
	status, result = fixture.call("GET", "/approval-policies", nil, "")
	if status != 200 || result["items"].([]any)[0].(map[string]any)["version"] != float64(6) || result["items"].([]any)[0].(map[string]any)["active"] != true {
		t.Fatalf("lifecycle fields missing from read: %d %+v", status, result)
	}
	var audits, events, requests int
	err := fixture.pool.QueryRow(context.Background(), `SELECT (SELECT count(*) FROM audit_events WHERE organization_id=$1 AND resource_id LIKE $2), (SELECT count(*) FROM outbox_events WHERE organization_id=$1 AND payload->>'resource_path' LIKE $2), (SELECT count(*) FROM idempotency_records WHERE organization_id=$1 AND action LIKE $3)`, fixture.org, "/api/v1"+path+"%", "% /api/v1"+path+"%").Scan(&audits, &events, &requests)
	if err != nil || audits != 5 || events != 5 || requests != 5 {
		t.Fatalf("atomic lifecycle evidence or replay duplication: %d/%d/%d %v", audits, events, requests, err)
	}
}

func TestApprovalPolicyLifecycleRuntimeGrants(t *testing.T) {
	fixture := policyLifecycleFixture(t)
	ctx := context.Background()
	role := fmt.Sprintf("stocksense_policy_runtime_%d", time.Now().UnixNano())
	if _, err := fixture.pool.Exec(ctx, "CREATE ROLE "+role+" NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := fixture.pool.Exec(ctx, "DROP OWNED BY "+role); err != nil {
			t.Error(err)
		}
		if _, err := fixture.pool.Exec(ctx, "DROP ROLE "+role); err != nil {
			t.Error(err)
		}
	})
	var schema string
	if err := fixture.pool.QueryRow(ctx, "SELECT current_schema()").Scan(&schema); err != nil {
		t.Fatal(err)
	}
	script, err := os.ReadFile("../../../../infra/local/runtime-role.sql")
	if err != nil {
		t.Fatal(err)
	}
	_, grants, found := strings.Cut(string(script), "GRANT USAGE ON SCHEMA public")
	if !found {
		t.Fatal("runtime role script has no grants section")
	}
	grants = "GRANT USAGE ON SCHEMA public" + grants
	grants = strings.ReplaceAll(grants, "public", pgx.Identifier{schema}.Sanitize())
	grants = strings.ReplaceAll(grants, "stocksense_runtime", role)
	grants = strings.ReplaceAll(grants, `:"migration_role"`, "CURRENT_USER")
	if _, err = fixture.pool.Exec(ctx, grants); err != nil {
		t.Fatal(err)
	}
	config, err := pgxpool.ParseConfig(os.Getenv("STOCKSENSE_TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	config.AfterConnect = func(ctx context.Context, conn *pgx.Conn) error {
		_, err := conn.Exec(ctx, "SET ROLE "+role)
		return err
	}
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	status, policy := policyLifecycleAs(t, pool, "inventory-count-test-owner", fixture.org, "POST", "/approval-policies", map[string]any{"name": "Runtime", "approver_role": "organization_admin"})
	if status != 200 {
		t.Fatal(status, policy)
	}
	path := "/approval-policies/" + policy["id"].(string)
	for index, action := range []string{"edit", "deactivate", "reactivate"} {
		method, target, body := "POST", path+"/"+action, map[string]any{"version": index + 1}
		if action == "edit" {
			method, target = "PATCH", path
			body["name"], body["approver_role"] = "Runtime edited", "organization_admin"
		}
		status, result := policyLifecycleAs(t, pool, "inventory-count-test-owner", fixture.org, method, target, body)
		if status != 200 || result["version"] != float64(index+2) {
			t.Fatalf("runtime %s: %d %+v", action, status, result)
		}
	}
	if _, err := pool.Exec(ctx, "DELETE FROM approval_policies WHERE false"); err == nil || !strings.Contains(err.Error(), "permission denied") {
		t.Fatalf("runtime can delete policy evidence: %v", err)
	}
}

func TestApprovalPolicyLifecycleGuardsAndAuthorization(t *testing.T) {
	fixture := policyLifecycleFixture(t)
	status, policy := fixture.call("POST", "/approval-policies", map[string]any{"name": "Scoped", "branch_id": fixture.branch, "approver_role": "organization_admin"}, "")
	if status != 200 {
		t.Fatal(status, policy)
	}
	path := "/approval-policies/" + policy["id"].(string)
	for _, guard := range []any{nil, 0, -1, 1.5, "1"} {
		for _, action := range []string{"edit", "deactivate", "reactivate"} {
			body := map[string]any{"version": guard}
			method, target := "POST", path+"/"+action
			if action == "edit" {
				method, target = "PATCH", path
				body["name"], body["approver_role"] = "Guarded", "organization_admin"
			}
			status, result := fixture.call(method, target, body, "")
			if status != 422 {
				t.Fatalf("invalid %s guard %v: %d %+v", action, guard, status, result)
			}
			delete(body, "version")
			status, result = fixture.call(method, target, body, "")
			if status != 422 {
				t.Fatalf("missing %s guard: %d %+v", action, status, result)
			}
		}
	}
	for _, body := range []map[string]any{
		{"version": 1, "name": "", "approver_role": "organization_admin"},
		{"version": 1, "name": "Bad", "approver_role": "viewer"},
		{"version": 1, "name": "Bad", "approver_role": "organization_admin", "expires_after_hours": 0},
		{"version": 1, "name": "Bad", "approver_role": "organization_admin", "min_amount_minor": -1},
		{"version": 1, "name": "Bad", "approver_role": "organization_admin", "active": false},
	} {
		status, result := fixture.call("PATCH", path, body, "")
		if status != 422 {
			t.Fatalf("invalid replacement accepted: %d %+v", status, result)
		}
	}
	status, branch := fixture.call("POST", "/branches", map[string]any{"name": "Other branch", "code": "OTHER"}, "")
	if status != 200 {
		t.Fatal(status, branch)
	}
	for _, membership := range []struct{ actor, role, branch string }{
		{"policy-viewer", "viewer", fixture.branch},
		{"policy-scoped-admin", "organization_admin", fixture.branch},
		{"policy-other-admin", "organization_admin", branch["id"].(string)},
	} {
		status, result := fixture.call("POST", "/memberships", map[string]any{"subject": membership.actor, "role": membership.role, "branch_ids": []string{membership.branch}}, "")
		if status != 200 {
			t.Fatal(status, result)
		}
	}
	for _, actor := range []string{"policy-viewer", "policy-other-admin"} {
		for _, action := range []string{"deactivate", "reactivate"} {
			status, result := policyLifecycleAs(t, fixture.pool, actor, fixture.org, "POST", path+"/"+action, map[string]any{"version": 1})
			if status != 403 {
				t.Fatalf("unauthorized %s %s: %d %+v", actor, action, status, result)
			}
		}
		status, result := policyLifecycleAs(t, fixture.pool, actor, fixture.org, "PATCH", path, map[string]any{"version": 1, "name": "Forbidden", "branch_id": fixture.branch, "approver_role": "organization_admin"})
		if status != 403 {
			t.Fatalf("unauthorized edit %s: %d %+v", actor, status, result)
		}
	}
	status, result := policyLifecycleAs(t, fixture.pool, "policy-scoped-admin", fixture.org, "PATCH", path, map[string]any{"version": 1, "name": "Allowed", "branch_id": fixture.branch, "approver_role": "organization_admin"})
	if status != 200 || result["version"] != float64(2) {
		t.Fatalf("scoped admin cannot edit own branch: %d %+v", status, result)
	}
	for _, destination := range []any{nil, branch["id"]} {
		status, result = policyLifecycleAs(t, fixture.pool, "policy-scoped-admin", fixture.org, "PATCH", path, map[string]any{"version": 2, "name": "Escape", "branch_id": destination, "approver_role": "organization_admin"})
		if status != 403 {
			t.Fatalf("scoped policy escaped branch: %d %+v", status, result)
		}
	}
	status, result = policyLifecycleAs(t, fixture.pool, "policy-scoped-admin", fixture.org, "POST", "/approval-policies", map[string]any{"name": "Unauthorized global policy", "approver_role": "organization_admin"})
	if status != 403 {
		t.Fatalf("scoped admin created an organization-wide policy: %d %+v", status, result)
	}
	status, global := fixture.call("POST", "/approval-policies", map[string]any{"name": "Global", "approver_role": "organization_admin"}, "")
	if status != 200 {
		t.Fatal(status, global)
	}
	for _, action := range []string{"edit", "deactivate", "reactivate"} {
		method, target, body := "POST", "/approval-policies/"+global["id"].(string)+"/"+action, map[string]any{"version": 1}
		if action == "edit" {
			method, target = "PATCH", "/approval-policies/"+global["id"].(string)
			body["name"], body["branch_id"], body["approver_role"] = "Capture global", fixture.branch, "organization_admin"
		}
		status, result = policyLifecycleAs(t, fixture.pool, "policy-scoped-admin", fixture.org, method, target, body)
		if status != 403 {
			t.Fatalf("scoped admin changed global policy: %d %+v", status, result)
		}
	}
	other := newOperationalFixture(t)
	for _, action := range []string{"edit", "deactivate", "reactivate"} {
		method, target, body := "POST", path+"/"+action, map[string]any{"version": 2}
		if action == "edit" {
			method, target = "PATCH", path
			body["name"], body["approver_role"] = "Foreign edit", "organization_admin"
		}
		status, result = policyLifecycleAs(t, fixture.pool, "inventory-count-test-owner", other.org, method, target, body)
		if status != 404 {
			t.Fatalf("foreign tenant %s policy visible: %d %+v", action, status, result)
		}
	}
	status, result = fixture.call("PATCH", path, map[string]any{"version": 2, "name": "Foreign branch", "branch_id": other.branch, "approver_role": "organization_admin"}, "")
	if status != 422 {
		t.Fatalf("foreign branch accepted: %d %+v", status, result)
	}
	var version int
	var active bool
	if err := fixture.pool.QueryRow(context.Background(), "SELECT version,active FROM approval_policies WHERE organization_id=$1 AND id=$2", fixture.org, policy["id"]).Scan(&version, &active); err != nil || version != 2 || !active {
		t.Fatalf("invalid requests changed state: %d/%v %v", version, active, err)
	}
	var audits, events, requests int
	err := fixture.pool.QueryRow(context.Background(), `SELECT (SELECT count(*) FROM audit_events WHERE organization_id=$1 AND resource_id LIKE $2), (SELECT count(*) FROM outbox_events WHERE organization_id=$1 AND payload->>'resource_path' LIKE $2), (SELECT count(*) FROM idempotency_records WHERE organization_id=$1 AND action LIKE $3)`, fixture.org, "/api/v1"+path+"%", "% /api/v1"+path+"%").Scan(&audits, &events, &requests)
	if err != nil || audits != 1 || events != 1 || requests != 1 {
		t.Fatalf("invalid requests persisted evidence: %d/%d/%d %v", audits, events, requests, err)
	}
}

func TestApprovalPolicyLifecycleMigrationRollbackGuards(t *testing.T) {
	fixture := policyLifecycleFixture(t)
	ctx := context.Background()
	down, err := os.ReadFile("../../migrations/000010_approval_policy_lifecycle.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	for _, state := range []string{"version=2", "active=false"} {
		t.Run(state, func(t *testing.T) {
			tx, err := fixture.pool.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback(ctx)
			if _, err = tx.Exec(ctx, "INSERT INTO approval_policies(organization_id,name,min_amount_minor,approver_role) VALUES($1,'Rollback guard',0,'organization_admin')", fixture.org); err != nil {
				t.Fatal(err)
			}
			if _, err = tx.Exec(ctx, "UPDATE approval_policies SET "+state+" WHERE organization_id=$1", fixture.org); err != nil {
				t.Fatal(err)
			}
			attempt, err := tx.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			_, downgradeErr := attempt.Exec(ctx, string(down))
			if err = attempt.Rollback(ctx); err != nil {
				t.Fatal(err)
			}
			if downgradeErr == nil || !strings.Contains(downgradeErr.Error(), "policy lifecycle evidence") {
				t.Fatalf("destructive downgrade accepted: %v", downgradeErr)
			}
			var count int
			if err = tx.QueryRow(ctx, "SELECT count(version) FROM approval_policies WHERE organization_id=$1", fixture.org).Scan(&count); err != nil || count != 1 {
				t.Fatalf("guard lost lifecycle columns: %d %v", count, err)
			}
		})
	}
	tx, err := fixture.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, string(down)); err != nil {
		t.Fatalf("safe downgrade failed: %v", err)
	}
	if _, err = tx.Exec(ctx, "INSERT INTO approval_policies(organization_id,name,min_amount_minor,approver_role) VALUES($1,'Existing before lifecycle',0,'organization_admin')", fixture.org); err != nil {
		t.Fatal(err)
	}
	up, err := os.ReadFile("../../migrations/000010_approval_policy_lifecycle.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, string(up)); err != nil {
		t.Fatalf("reapply lifecycle migration: %v", err)
	}
	var version int
	var active bool
	if err = tx.QueryRow(ctx, "SELECT version,active FROM approval_policies WHERE organization_id=$1", fixture.org).Scan(&version, &active); err != nil || version != 1 || !active {
		t.Fatalf("existing row defaults: %d/%v %v", version, active, err)
	}
	for _, state := range []string{"version=0", "version=-1", "version=NULL", "active=NULL"} {
		attempt, err := tx.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		_, updateErr := attempt.Exec(ctx, "UPDATE approval_policies SET "+state+" WHERE organization_id=$1", fixture.org)
		if err = attempt.Rollback(ctx); err != nil {
			t.Fatal(err)
		}
		if updateErr == nil {
			t.Fatalf("invalid lifecycle state accepted: %s", state)
		}
	}
}

func TestApprovalPolicyLifecycleActiveMatching(t *testing.T) {
	fixture := policyLifecycleFixture(t)
	status, fallback := fixture.call("POST", "/approval-policies", map[string]any{"name": "Active fallback", "min_amount_minor": 0, "approver_role": "organization_admin"}, "")
	if status != 200 {
		t.Fatal(status, fallback)
	}
	status, preferred := fixture.call("POST", "/approval-policies", map[string]any{"name": "Preferred", "min_amount_minor": 50, "branch_id": fixture.branch, "approver_role": "purchasing_manager"}, "")
	if status != 200 {
		t.Fatal(status, preferred)
	}
	supplier := approvalReadSupplier(t, fixture)
	for _, phase := range []struct {
		policy     string
		deactivate bool
	}{{preferred["id"].(string), false}, {fallback["id"].(string), true}} {
		if phase.deactivate {
			status, result := fixture.call("POST", "/approval-policies/"+preferred["id"].(string)+"/deactivate", map[string]any{"version": 1}, "")
			if status != 200 {
				t.Fatal(status, result)
			}
		}
		order := approvalReadOrder(t, fixture, supplier)
		status, result := fixture.call("POST", "/purchase-orders/"+order+"/submit", map[string]any{}, "")
		if status != 200 || result["approval_policy_id"] != phase.policy {
			t.Fatalf("active policy selection: %d %+v", status, result)
		}
	}
	status, result := fixture.call("POST", "/approval-policies/"+fallback["id"].(string)+"/deactivate", map[string]any{"version": 1}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	status, result = fixture.call("POST", "/approval-policies", map[string]any{"name": "Nonmatching threshold", "min_amount_minor": 101, "approver_role": "organization_admin"}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	order := approvalReadOrder(t, fixture, supplier)
	status, result = fixture.call("POST", "/purchase-orders/"+order+"/submit", map[string]any{}, "")
	if status != 409 {
		t.Fatalf("nonmatching active policy bypassed approval: %d %+v", status, result)
	}
	var state string
	var steps []byte
	if err := fixture.pool.QueryRow(context.Background(), "SELECT status,approval_steps FROM purchase_orders WHERE organization_id=$1 AND id=$2", fixture.org, order).Scan(&state, &steps); err != nil || state != "draft" || steps != nil {
		t.Fatalf("blocked submission changed order: %s %s %v", state, steps, err)
	}
}

func TestApprovalPolicyLifecycleConcurrentVersionGuard(t *testing.T) {
	fixture := policyLifecycleFixture(t)
	status, policy := fixture.call("POST", "/approval-policies", map[string]any{"name": "Concurrent policy", "approver_role": "organization_admin"}, "")
	if status != 200 {
		t.Fatal(status, policy)
	}
	path := "/approval-policies/" + policy["id"].(string)
	handler := New(fixture.pool, "", "", func(context.Context) string { return "inventory-count-test-owner" }).Handler()
	start := make(chan struct{})
	responses := make(chan *httptest.ResponseRecorder, 2)
	for _, name := range []string{"First edit", "Second edit"} {
		go func(name string) {
			<-start
			request := httptest.NewRequest("PATCH", "/api/v1"+path, bytes.NewReader(jsonBytes(map[string]any{"version": 1, "name": name, "approver_role": "organization_admin"})))
			request.Header.Set("X-Organization-ID", fixture.org)
			request.Header.Set("Idempotency-Key", "concurrent-policy-"+name)
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, request)
			responses <- response
		}(name)
	}
	close(start)
	first, second := (<-responses).Code, (<-responses).Code
	if !((first == 200 && second == 409) || (first == 409 && second == 200)) {
		t.Fatalf("concurrent stale guard: %d/%d", first, second)
	}
	var version, audits int
	err := fixture.pool.QueryRow(context.Background(), `SELECT version,(SELECT count(*) FROM audit_events WHERE organization_id=$1 AND resource_id=$3) FROM approval_policies WHERE organization_id=$1 AND id=$2`, fixture.org, policy["id"], "/api/v1"+path).Scan(&version, &audits)
	if err != nil || version != 2 || audits != 1 {
		t.Fatalf("concurrent edits lost guard or audit: %d/%d %v", version, audits, err)
	}
}
