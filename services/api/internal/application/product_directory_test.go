package application

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"reflect"
	"testing"
)

func TestProductCategoryFilterRejectsAmbiguousInput(t *testing.T) {
	const id = "ABCDEF01-0000-4000-8000-000000000001"
	for _, test := range []struct {
		query         string
		want          string
		none, invalid bool
	}{
		{"", "", false, false}, {"search=existing", "", false, false},
		{"category_id=" + id, id, false, false}, {"category_id=none", "", true, false},
		{"category_id=", "", false, true}, {"category_id=None", "", false, true},
		{"category_id=null", "", false, true}, {"category_id=invalid", "", false, true},
		{"category_id=%20" + id, "", false, true}, {"category_id=none&category_id=none", "", false, true},
		{"category_id=" + id + "&category_id=none", "", false, true},
		{"category_id=%00", "", false, true}, {"category_id=%FF", "", false, true}, {"category_id=%ZZ", "", false, true},
	} {
		category, none, err := parseProductCategory(httptest.NewRequest("GET", "/api/v1/products?"+test.query, nil))
		got := ""
		if category != nil {
			got = *category
		}
		if (err != nil) != test.invalid || got != test.want || none != test.none {
			t.Errorf("query %q: category=%q none=%v err=%v", test.query, got, none, err)
		}
	}
}

func TestCatalogStatusFilterDefaultsAndRejectsAmbiguousInput(t *testing.T) {
	for _, test := range []struct {
		query, want string
		invalid     bool
	}{
		{"", "active", false}, {"status=active", "active", false}, {"status=archived", "archived", false}, {"status=all", "all", false},
		{"status=", "", true}, {"status=ACTIVE", "", true}, {"status=unknown", "", true}, {"status=active&status=all", "", true}, {"status=%FF", "", true},
	} {
		status, err := parseCatalogStatus(httptest.NewRequest("GET", "/api/v1/products?"+test.query, nil))
		if (err != nil) != test.invalid || status != test.want {
			t.Errorf("query %q: status=%q err=%v", test.query, status, err)
		}
	}
}

func TestProductDirectoryFiltersBeforePagingAndCombinesExistingSearch(t *testing.T) {
	fixture := newOperationalFixture(t)
	foreign := newOperationalFixture(t)
	category := metadataCreate(t, fixture, "/product-categories", map[string]any{"name": "Own category"})["id"].(string)
	foreignCategory := metadataCreate(t, foreign, "/product-categories", map[string]any{"name": "Own category"})["id"].(string)
	ids := []string{}
	for index, sku := range []string{"FILTER-A", "FILTER-B", "FILTER-C", "FILTER-D"} {
		id := metadataCreate(t, fixture, "/products", map[string]any{"sku": sku, "name": "Product " + sku, "unit": "each", "safety_stock_milli": 0})["id"].(string)
		ids = append(ids, id)
		if index == 0 || index == 2 {
			status, result := fixture.call("PATCH", "/products/"+id+"/metadata", map[string]any{"category_id": category}, "")
			if status != 200 {
				t.Fatalf("category assignment: %d %+v", status, result)
			}
		}
	}
	for _, test := range []struct {
		query string
		want  []string
	}{
		{"search=FILTER-", ids},
		{"category_id=" + category + "&limit=1", ids[:1]},
		{"category_id=" + category + "&limit=1&offset=1", ids[2:3]},
		{"category_id=" + category + "&limit=1&offset=2", []string{}},
		{"category_id=" + category + "&search=FILTER-C", ids[2:3]},
		{"category_id=" + category + "&search=filter-_", []string{ids[0], ids[2]}},
		{"category_id=none&search=FILTER-", []string{ids[1], ids[3]}},
		{"category_id=" + foreignCategory, []string{}},
		{"category_id=00000000-0000-4000-8000-999999999999", []string{}},
	} {
		status, result := fixture.call("GET", "/products?"+test.query, nil, "")
		if status != 200 {
			t.Fatalf("filter: %d %+v", status, result)
		}
		got := []string{}
		for _, item := range result["items"].([]any) {
			row := item.(map[string]any)
			if row["organization_id"] != fixture.org {
				t.Fatal("foreign product returned")
			}
			got = append(got, row["id"].(string))
		}
		if !reflect.DeepEqual(got, test.want) {
			t.Fatalf("%s: got %v want %v", test.query, got, test.want)
		}
	}
	for _, query := range []string{"category_id=", "category_id=none&category_id=none", "category_id=invalid", "category_id=%00"} {
		status, result := fixture.call("GET", "/products?"+query, nil, "")
		if status != 422 {
			t.Fatalf("invalid category: %d %+v", status, result)
		}
	}
}

func TestProductCategoryReadPreservesMembershipAndBranchRules(t *testing.T) {
	fixture := newOperationalFixture(t)
	foreign := newOperationalFixture(t)
	actor := fmt.Sprintf("product-filter-reader-%s", fixture.org)
	ctx := context.Background()
	if _, err := fixture.pool.Exec(ctx, "INSERT INTO users(subject) VALUES($1)", actor); err != nil {
		t.Fatal(err)
	}
	handler := New(fixture.pool, "", "", func(context.Context) string { return actor }).Handler()
	read := func(org string) int {
		request := httptest.NewRequest("GET", "/api/v1/products?category_id=none&limit=1", nil)
		request.Header.Set("X-Organization-ID", org)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		var body map[string]any
		if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		return response.Code
	}
	for _, role := range []string{"viewer", "branch_manager", "purchasing_manager", "organization_admin"} {
		if _, err := fixture.pool.Exec(ctx, "INSERT INTO memberships(organization_id,subject,role,branch_ids) VALUES($1,$2,$3,ARRAY[$4::uuid]) ON CONFLICT(organization_id,subject) DO UPDATE SET role=excluded.role", fixture.org, actor, role, fixture.branch); err != nil {
			t.Fatal(err)
		}
		if status := read(fixture.org); status != 200 {
			t.Fatalf("%s branch-scoped catalog read: %d", role, status)
		}
		if status := read(foreign.org); status != 403 {
			t.Fatalf("foreign organization: %d", status)
		}
	}
	if _, err := fixture.pool.Exec(ctx, "DELETE FROM memberships WHERE organization_id=$1 AND subject=$2", fixture.org, actor); err != nil {
		t.Fatal(err)
	}
	if status := read(fixture.org); status != 403 {
		t.Fatalf("revoked reader: %d", status)
	}
}
