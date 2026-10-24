package application

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"net/url"
	"reflect"
	"strings"
	"testing"
)

func TestSupplierSearchRejectsAmbiguousOrInvalidInput(t *testing.T) {
	for _, test := range []struct {
		query   string
		want    string
		invalid bool
	}{
		{"", "", false}, {"search=", "", false},
		{"search=%20%20ไทย+%25_+Vendor%20", "ไทย %_ Vendor", false},
		{"search=" + url.QueryEscape(strings.Repeat("ก", 200)), strings.Repeat("ก", 200), false},
		{"search=" + url.QueryEscape(strings.Repeat("ก", 201)), "", true},
		{"search=" + url.QueryEscape(strings.Repeat("😀", 200)), strings.Repeat("😀", 200), false},
		{"search=one&search=two", "", true}, {"search=&search=", "", true},
		{"search=%C2%A0%E3%80%80", "", false}, {"search=%5C%25_", "\\%_", false},
		{"search=%00", "", true}, {"search=%FF", "", true}, {"search=%ZZ", "", true},
	} {
		request := httptest.NewRequest("GET", "/api/v1/suppliers?"+test.query, nil)
		got, err := parseSupplierSearch(request)
		if (err != nil) != test.invalid || got != test.want {
			t.Errorf("query %q: got %q, err=%v", test.query, got, err)
		}
	}
}

func TestSupplierDirectoryStatusFilterRejectsDuplicateValues(t *testing.T) {
	for _, query := range []string{"status=active&status=archived", "status=unsupported", "status="} {
		if _, err := parseCatalogStatus(httptest.NewRequest("GET", "/api/v1/suppliers?"+query, nil)); err == nil {
			t.Fatalf("status query %q was accepted", query)
		}
	}
}

func TestSupplierDirectorySearchPagesLiteralNamesAndTenantScope(t *testing.T) {
	fixture := newOperationalFixture(t)
	foreign := newOperationalFixture(t)
	ids := []string{}
	for _, name := range []string{"Beta Supplier", "Beta Supplier", "Literal %_ Vendor", "Thai ไทย Supply"} {
		ids = append(ids, metadataCreate(t, fixture, "/suppliers", map[string]any{"name": name, "lead_time_days": 0})["id"].(string))
	}
	metadataCreate(t, foreign, "/suppliers", map[string]any{"name": "Beta Supplier", "lead_time_days": 0})
	var expected []string
	rows, err := fixture.pool.Query(context.Background(), "SELECT id::text FROM suppliers WHERE organization_id=$1 AND name='Beta Supplier' ORDER BY name,id", fixture.org)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			t.Fatal(err)
		}
		expected = append(expected, id)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		t.Fatal(err)
	}
	if len(expected) != 2 {
		t.Fatalf("duplicate-name fixture missing: %v", expected)
	}
	for _, test := range []struct {
		query string
		want  []string
	}{
		{"search=bEtA&limit=1", expected[:1]}, {"search=Beta&limit=1&offset=1", expected[1:]},
		{"search=Beta&limit=1&offset=2", []string{}}, {"search=%25", []string{ids[2]}},
		{"search=_", []string{ids[2]}}, {"search=" + url.QueryEscape(" ไทย "), []string{ids[3]}},
		{"search=" + url.QueryEscape("' OR true --"), []string{}},
	} {
		status, result := fixture.call("GET", "/suppliers?"+test.query, nil, "")
		if status != 200 {
			t.Fatalf("search: %d %+v", status, result)
		}
		got := []string{}
		for _, item := range result["items"].([]any) {
			row := item.(map[string]any)
			if row["organization_id"] != fixture.org {
				t.Fatal("foreign supplier returned")
			}
			got = append(got, row["id"].(string))
		}
		if !reflect.DeepEqual(got, test.want) {
			t.Fatalf("%s: got %v want %v", test.query, got, test.want)
		}
	}
	for _, query := range []string{"search=one&search=two", "search=" + strings.Repeat("x", 201), "search=%00", "search=%FF"} {
		status, result := fixture.call("GET", "/suppliers?"+query, nil, "")
		if status != 422 {
			t.Fatalf("invalid search: %d %+v", status, result)
		}
	}
}

func TestSupplierSearchPreservesReadRolesBranchScopeAndDeniesForeignOrganization(t *testing.T) {
	fixture := newOperationalFixture(t)
	foreign := newOperationalFixture(t)
	metadataCreate(t, fixture, "/suppliers", map[string]any{"name": "Visible supplier", "lead_time_days": 0})
	actor := fmt.Sprintf("supplier-search-reader-%s", fixture.org)
	ctx := context.Background()
	if _, err := fixture.pool.Exec(ctx, "INSERT INTO users(subject) VALUES($1)", actor); err != nil {
		t.Fatal(err)
	}
	handler := New(fixture.pool, "", "", func(context.Context) string { return actor }).Handler()
	read := func(org string) (int, map[string]any) {
		request := httptest.NewRequest("GET", "/api/v1/suppliers?search=visible&limit=1", bytes.NewReader(nil))
		request.Header.Set("X-Organization-ID", org)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		var body map[string]any
		if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		return response.Code, body
	}
	for _, role := range []string{"viewer", "branch_manager", "purchasing_manager", "organization_admin"} {
		if _, err := fixture.pool.Exec(ctx, "INSERT INTO memberships(organization_id,subject,role,branch_ids) VALUES($1,$2,$3,ARRAY[$4::uuid]) ON CONFLICT(organization_id,subject) DO UPDATE SET role=excluded.role", fixture.org, actor, role, fixture.branch); err != nil {
			t.Fatal(err)
		}
		status, body := read(fixture.org)
		if status != 200 || len(body["items"].([]any)) != 1 {
			t.Fatalf("%s organization-wide catalog read: %d %+v", role, status, body)
		}
		status, body = read(foreign.org)
		if status != 403 {
			t.Fatalf("foreign tenant read: %d %+v", status, body)
		}
	}
	if _, err := fixture.pool.Exec(ctx, "DELETE FROM memberships WHERE organization_id=$1 AND subject=$2", fixture.org, actor); err != nil {
		t.Fatal(err)
	}
	status, body := read(fixture.org)
	if status != 403 {
		t.Fatalf("revoked membership read: %d %+v", status, body)
	}
}
