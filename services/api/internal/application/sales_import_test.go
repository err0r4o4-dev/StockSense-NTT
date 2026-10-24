package application

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func salesImportRow(fixture operationalFixture, source string) map[string]any {
	return map[string]any{"source_id": source, "branch_id": fixture.branch, "product_id": fixture.product, "date": time.Now().UTC().AddDate(0, 0, -1).Format("2006-01-02"), "quantity_milli": int64(1000)}
}

func salesImportState(t *testing.T, fixture operationalFixture, inventoryOnly bool) string {
	t.Helper()
	var snapshot string
	err := fixture.pool.QueryRow(context.Background(), `SELECT jsonb_build_object(
'balances',(SELECT jsonb_agg(to_jsonb(record) ORDER BY location_id,product_id) FROM inventory_balances record WHERE organization_id=$1),
'movements',(SELECT jsonb_agg(to_jsonb(record) ORDER BY id) FROM inventory_movements record WHERE organization_id=$1),
'imports',CASE WHEN $2 THEN NULL ELSE (SELECT jsonb_agg(to_jsonb(record) ORDER BY id) FROM import_jobs record WHERE organization_id=$1) END,
'sales',CASE WHEN $2 THEN NULL ELSE (SELECT jsonb_agg(to_jsonb(record) ORDER BY source_id) FROM sales_records record WHERE organization_id=$1) END,
'audit',CASE WHEN $2 THEN NULL ELSE (SELECT jsonb_agg(to_jsonb(record) ORDER BY id) FROM audit_events record WHERE organization_id=$1) END,
'outbox',CASE WHEN $2 THEN NULL ELSE (SELECT jsonb_agg(to_jsonb(record) ORDER BY id) FROM outbox_events record WHERE organization_id=$1) END,
'idempotency',CASE WHEN $2 THEN NULL ELSE (SELECT jsonb_agg(to_jsonb(record) ORDER BY key) FROM idempotency_records record WHERE organization_id=$1) END)::text`, fixture.org, inventoryOnly).Scan(&snapshot)
	if err != nil {
		t.Fatal(err)
	}
	return snapshot
}

func requireSalesImportResult(t *testing.T, status int, result map[string]any, inserted, duplicates int) string {
	t.Helper()
	job, valid := result["id"].(string)
	if status != 200 || !valid || !validID(job) || result["inserted"] != float64(inserted) || result["duplicates"] != float64(duplicates) {
		t.Fatalf("sales import result: %d %+v; want inserted=%d duplicates=%d", status, result, inserted, duplicates)
	}
	return job
}

func requireImportJobLifecycle(t *testing.T, fixture operationalFixture, job string, submitted, inserted, duplicates int) {
	t.Helper()
	var status string
	var submittedCount, rowCount, duplicateCount int
	var completedAt *time.Time
	err := fixture.pool.QueryRow(context.Background(), `SELECT status,submitted_count,row_count,duplicate_count,completed_at
FROM import_jobs WHERE organization_id=$1 AND id=$2`, fixture.org, job).Scan(&status, &submittedCount, &rowCount, &duplicateCount, &completedAt)
	if err != nil {
		t.Fatalf("read import lifecycle: %v", err)
	}
	if status != "committed" || submittedCount != submitted || rowCount != inserted || duplicateCount != duplicates || completedAt == nil {
		t.Fatalf("import lifecycle: status=%q submitted=%d inserted=%d duplicates=%d completed_at=%v; want committed/%d/%d/%d/non-null", status, submittedCount, rowCount, duplicateCount, completedAt, submitted, inserted, duplicates)
	}
}

func TestSalesImportRequiresExplicitExactQuantity(t *testing.T) {
	fixture := newOperationalFixture(t)
	for _, test := range []struct {
		name     string
		quantity any
		missing  bool
	}{
		{name: "missing", missing: true},
		{name: "null", quantity: nil},
		{name: "string", quantity: "1000"},
		{name: "fraction", quantity: json.RawMessage("1.5")},
		{name: "decimal token", quantity: json.RawMessage("1.0")},
		{name: "exponent token", quantity: json.RawMessage("1e3")},
		{name: "boolean", quantity: true},
		{name: "array", quantity: []int{1000}},
		{name: "object", quantity: map[string]int{"value": 1000}},
		{name: "negative", quantity: int64(-1)},
		{name: "above maximum", quantity: int64(1000000000001)},
		{name: "int64 overflow", quantity: json.RawMessage("9223372036854775808")},
	} {
		t.Run(test.name, func(t *testing.T) {
			before := salesImportState(t, fixture, false)
			row := salesImportRow(fixture, "invalid-quantity")
			row["quantity_milli"] = test.quantity
			if test.missing {
				delete(row, "quantity_milli")
			}
			status, result := fixture.call("POST", "/sales/import", map[string]any{"source": "CSV review", "rows": []any{salesImportRow(fixture, "must-rollback"), row}}, "")
			if status != 422 {
				t.Fatalf("invalid quantity accepted: %d %+v", status, result)
			}
			if salesImportState(t, fixture, false) != before {
				t.Fatal("rejected quantity persisted sales, jobs, stock, audit, outbox or idempotency")
			}
		})
	}
	for _, source := range []string{"", strings.Repeat("x", 201), strings.Repeat("ข", 201)} {
		before := salesImportState(t, fixture, false)
		row := salesImportRow(fixture, source)
		row["quantity_milli"] = 0
		status, result := fixture.call("POST", "/sales/import", map[string]any{"source": "CSV review", "rows": []any{row}}, "")
		if status != 422 || salesImportState(t, fixture, false) != before {
			t.Fatalf("invalid source identifier accepted or persisted effects: %d %+v", status, result)
		}
	}
	inventory := salesImportState(t, fixture, true)
	for index, quantity := range []int64{0, 1, 1000000000000} {
		row := salesImportRow(fixture, fmt.Sprintf("0000%d", index))
		row["quantity_milli"] = quantity
		if index == 2 {
			row["source_id"] = strings.Repeat("ข", 200)
		}
		status, result := fixture.call("POST", "/sales/import", map[string]any{"source": "CSV review", "rows": []any{row}}, "")
		job := requireSalesImportResult(t, status, result, 1, 0)
		var stored int64
		var storedJob string
		err := fixture.pool.QueryRow(context.Background(), "SELECT quantity_milli,import_id FROM sales_records WHERE organization_id=$1 AND source_id=$2", fixture.org, row["source_id"]).Scan(&stored, &storedJob)
		if err != nil || stored != quantity || storedJob != job {
			t.Fatalf("explicit integer quantity was not preserved: %d %s %v", stored, storedJob, err)
		}
	}
	if salesImportState(t, fixture, true) != inventory {
		t.Fatal("sales-history import changed balances, reservations or inventory movements")
	}
}

func TestSalesImportBatchReconciliationIsAtomic(t *testing.T) {
	fixture := newOperationalFixture(t)
	foreign := newOperationalFixture(t)
	inventory := salesImportState(t, fixture, true)
	first := salesImportRow(fixture, "00001")
	input := map[string]any{"source": "CSV review", "rows": []any{first}}
	status, result := fixture.call("POST", "/sales/import", input, "sales-batch-replay")
	job := requireSalesImportResult(t, status, result, 1, 0)
	requireImportJobLifecycle(t, fixture, job, 1, 1, 0)
	before := salesImportState(t, fixture, false)
	status, result = fixture.call("POST", "/sales/import", input, "sales-batch-replay")
	if requireSalesImportResult(t, status, result, 1, 0) != job || salesImportState(t, fixture, false) != before {
		t.Fatal("idempotent replay changed response, job, sales, audit, outbox or idempotency")
	}
	changed := salesImportRow(fixture, "00001")
	changed["quantity_milli"] = 2000
	status, result = fixture.call("POST", "/sales/import", map[string]any{"source": "CSV review", "rows": []any{changed}}, "sales-batch-replay")
	if status != 409 || salesImportState(t, fixture, false) != before {
		t.Fatalf("changed idempotent request accepted or persisted effects: %d %+v", status, result)
	}
	status, result = fixture.call("POST", "/sales/import", input, "")
	duplicateJob := requireSalesImportResult(t, status, result, 0, 1)
	requireImportJobLifecycle(t, fixture, duplicateJob, 1, 0, 1)
	if duplicateJob == job {
		t.Fatal("new request did not create its own duplicate-reconciliation job")
	}
	for _, expected := range []struct {
		job  string
		rows int
	}{{job, 1}, {duplicateJob, 0}} {
		var count int
		if err := fixture.pool.QueryRow(context.Background(), "SELECT row_count FROM import_jobs WHERE organization_id=$1 AND id=$2", fixture.org, expected.job).Scan(&count); err != nil || count != expected.rows {
			t.Fatalf("incorrect import job row count: %d want %d: %v", count, expected.rows, err)
		}
	}
	status, result = fixture.call("GET", "/imports", nil, "")
	if status != 200 {
		t.Fatalf("import history: %d %+v", status, result)
	}
	items, ok := result["items"].([]any)
	if !ok || len(items) != 2 {
		t.Fatalf("import history items: %#v", result["items"])
	}
	for _, raw := range items {
		item, ok := raw.(map[string]any)
		if !ok || item["status"] != "committed" || item["completed_at"] == nil {
			t.Fatalf("import history omitted lifecycle fields: %#v", raw)
		}
	}
	var jobs, audits, events, requests int
	if err := fixture.pool.QueryRow(context.Background(), `SELECT
(SELECT count(*) FROM import_jobs WHERE organization_id=$1),
(SELECT count(*) FROM audit_events WHERE organization_id=$1 AND action='POST /api/v1/sales/import'),
(SELECT count(*) FROM outbox_events WHERE organization_id=$1 AND event_type='POST /api/v1/sales/import'),
(SELECT count(*) FROM idempotency_records WHERE organization_id=$1 AND action='POST /api/v1/sales/import')`, fixture.org).Scan(&jobs, &audits, &events, &requests); err != nil || jobs != 2 || audits != 2 || events != 2 || requests != 2 {
		t.Fatalf("import success/replay transaction effects: jobs=%d audit=%d outbox=%d requests=%d: %v", jobs, audits, events, requests, err)
	}
	var branch, product, date string
	var quantity int64
	if err := fixture.pool.QueryRow(context.Background(), "SELECT branch_id,product_id,to_char(date,'YYYY-MM-DD'),quantity_milli FROM sales_records WHERE organization_id=$1 AND source_id='00001'", fixture.org).Scan(&branch, &product, &date, &quantity); err != nil || branch != fixture.branch || product != fixture.product || date != first["date"] || quantity != 1000 {
		t.Fatalf("original sales row changed during reconciliation: %s %s %s %d %v", branch, product, date, quantity, err)
	}
	otherBranch := metadataCreate(t, fixture, "/branches", map[string]any{"code": "CSV-OTHER", "name": "Other CSV branch"})["id"].(string)
	otherProduct := metadataCreate(t, fixture, "/products", map[string]any{"sku": "CSV-OTHER", "name": "Other CSV product"})["id"].(string)
	for _, test := range []struct {
		name   string
		field  string
		value  any
		status int
	}{
		{name: "changed quantity", field: "quantity_milli", value: 2000, status: 409},
		{name: "changed branch", field: "branch_id", value: otherBranch, status: 409},
		{name: "changed product", field: "product_id", value: otherProduct, status: 409},
		{name: "changed date", field: "date", value: time.Now().UTC().AddDate(0, 0, -2).Format("2006-01-02"), status: 409},
		{name: "foreign product", field: "product_id", value: foreign.product, status: 422},
		{name: "foreign branch", field: "branch_id", value: foreign.branch, status: 422},
		{name: "invalid product identifier", field: "product_id", value: "not-a-uuid", status: 422},
		{name: "invalid date", field: "date", value: "2026-02-30", status: 422},
		{name: "future date", field: "date", value: time.Now().UTC().AddDate(0, 0, 1).Format("2006-01-02"), status: 422},
	} {
		t.Run(test.name, func(t *testing.T) {
			before := salesImportState(t, fixture, false)
			foreignBefore := salesImportState(t, foreign, false)
			source := "00001"
			if test.status == 422 {
				source = "invalid-reference"
			}
			invalid := salesImportRow(fixture, source)
			invalid[test.field] = test.value
			status, result := fixture.call("POST", "/sales/import", map[string]any{"source": "CSV review", "rows": []any{salesImportRow(fixture, "must-rollback"), invalid}}, "")
			if status != test.status {
				t.Fatalf("invalid reconciliation: %d %+v; want %d", status, result, test.status)
			}
			if salesImportState(t, fixture, false) != before || salesImportState(t, foreign, false) != foreignBefore {
				t.Fatal("failed batch changed either tenant's sales, jobs, stock, audit, outbox or idempotency")
			}
		})
	}
	t.Run("conflicting rows within one file", func(t *testing.T) {
		before := salesImportState(t, fixture, false)
		conflicting := salesImportRow(fixture, "same-file-conflict")
		conflicting["quantity_milli"] = 2000
		status, result := fixture.call("POST", "/sales/import", map[string]any{"source": "CSV review", "rows": []any{salesImportRow(fixture, "same-file-conflict"), conflicting}}, "")
		if status != 409 || salesImportState(t, fixture, false) != before {
			t.Fatalf("conflicting file was not rolled back: %d %+v", status, result)
		}
	})
	t.Run("identical rows within one file", func(t *testing.T) {
		row := salesImportRow(fixture, "same-file-identical")
		status, result := fixture.call("POST", "/sales/import", map[string]any{"source": "CSV review", "rows": []any{row, row}}, "")
		requireSalesImportResult(t, status, result, 1, 1)
	})
	t.Run("same source and idempotency key in another tenant", func(t *testing.T) {
		before := salesImportState(t, fixture, false)
		foreignInventory := salesImportState(t, foreign, true)
		row := salesImportRow(foreign, "00001")
		row["quantity_milli"] = 3000
		status, result := foreign.call("POST", "/sales/import", map[string]any{"source": "Other tenant CSV", "rows": []any{row}}, "sales-batch-replay")
		requireSalesImportResult(t, status, result, 1, 0)
		var stored int64
		if err := foreign.pool.QueryRow(context.Background(), "SELECT quantity_milli FROM sales_records WHERE organization_id=$1 AND source_id='00001'", foreign.org).Scan(&stored); err != nil || stored != 3000 {
			t.Fatalf("tenant-scoped source identity was not preserved: %d %v", stored, err)
		}
		if salesImportState(t, fixture, false) != before || salesImportState(t, foreign, true) != foreignInventory {
			t.Fatal("other tenant's import changed original tenant or inventory")
		}
	})
	t.Run("role membership and branch authorization", func(t *testing.T) {
		actor := "csv-import-" + fixture.org
		ctx := context.Background()
		if _, err := fixture.pool.Exec(ctx, "INSERT INTO users(subject) VALUES($1)", actor); err != nil {
			t.Fatal(err)
		}
		if _, err := fixture.pool.Exec(ctx, "INSERT INTO memberships(organization_id,subject,role,branch_ids) VALUES($1,$2,'viewer',ARRAY[$3::uuid])", fixture.org, actor, fixture.branch); err != nil {
			t.Fatal(err)
		}
		handler := New(fixture.pool, "", "", func(context.Context) string { return actor }).Handler()
		for _, test := range []struct {
			role   string
			branch string
			status int
		}{
			{role: "viewer", branch: fixture.branch, status: 403},
			{role: "purchasing_manager", branch: fixture.branch, status: 403},
			{role: "inventory_operator", branch: otherBranch, status: 403},
			{role: "branch_manager", branch: otherBranch, status: 403},
			{role: "inventory_operator", branch: fixture.branch, status: 200},
		} {
			if _, err := fixture.pool.Exec(ctx, "UPDATE memberships SET role=$3 WHERE organization_id=$1 AND subject=$2", fixture.org, actor, test.role); err != nil {
				t.Fatal(err)
			}
			before := salesImportState(t, fixture, false)
			row := salesImportRow(fixture, "authorized-operator")
			row["branch_id"] = test.branch
			request := httptest.NewRequest("POST", "/api/v1/sales/import", bytes.NewReader(jsonBytes(map[string]any{"source": "CSV review", "rows": []any{row}})))
			request.Header.Set("X-Organization-ID", fixture.org)
			request.Header.Set("Idempotency-Key", "csv-role-"+test.role+"-"+test.branch)
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, request)
			if response.Code != test.status {
				t.Fatalf("%s import to %s: %d %s", test.role, test.branch, response.Code, response.Body.String())
			}
			if test.status != 200 && salesImportState(t, fixture, false) != before {
				t.Fatal("denied import persisted effects")
			}
			if test.status == 200 {
				var result map[string]any
				if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
					t.Fatal(err)
				}
				requireSalesImportResult(t, response.Code, result, 1, 0)
			}
		}
		before := salesImportState(t, foreign, false)
		request := httptest.NewRequest("POST", "/api/v1/sales/import", bytes.NewReader(jsonBytes(map[string]any{"source": "CSV review", "rows": []any{salesImportRow(foreign, "unauthorized-tenant")}})))
		request.Header.Set("X-Organization-ID", foreign.org)
		request.Header.Set("Idempotency-Key", "csv-no-tenant-membership")
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		if response.Code != 403 || salesImportState(t, foreign, false) != before {
			t.Fatalf("import without tenant membership accepted or persisted effects: %d %s", response.Code, response.Body.String())
		}
	})
	if salesImportState(t, fixture, true) != inventory {
		t.Fatal("sales import mutated stock, reservations or opening ledger history")
	}
}
