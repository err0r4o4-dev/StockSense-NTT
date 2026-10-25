package application

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"testing"
)

func TestForecastHistoryPaginatesAfterBranchScope(t *testing.T) {
	fixture := newOperationalFixture(t)
	otherBranch := ""
	if err := fixture.pool.QueryRow(context.Background(), "INSERT INTO branches(organization_id,name,code) VALUES($1,'Forecast other','FORECAST-OTHER') RETURNING id", fixture.org).Scan(&otherBranch); err != nil {
		t.Fatal(err)
	}
	for index := 0; index < 3; index++ {
		branch := fixture.branch
		if index == 1 {
			branch = otherBranch
		}
		if _, err := fixture.pool.Exec(context.Background(), `INSERT INTO forecast_runs(organization_id,branch_id,product_id,result,created_at)
VALUES($1,$2,$3,'{"model":"seasonal","model_version":"test","points":[]}'::jsonb,now()-($4::integer * interval '1 second'))`, fixture.org, branch, fixture.product, index); err != nil {
			t.Fatal(err)
		}
	}
	actor := "forecast-history-restricted"
	if _, err := fixture.pool.Exec(context.Background(), "INSERT INTO users(subject) VALUES($1)", actor); err != nil {
		t.Fatal(err)
	}
	if _, err := fixture.pool.Exec(context.Background(), "INSERT INTO memberships(organization_id,subject,role,branch_ids) VALUES($1,$2,'viewer',ARRAY[$3::uuid])", fixture.org, actor, fixture.branch); err != nil {
		t.Fatal(err)
	}

	status, first := forecastHistoryAs(t, fixture, actor, "/forecasts?limit=1&offset=0")
	if status != 200 || len(first["items"].([]any)) != 1 || first["next_offset"] != float64(1) {
		t.Fatalf("first forecast page: %d %+v", status, first)
	}
	status, second := forecastHistoryAs(t, fixture, actor, "/forecasts?limit=1&offset=1")
	if status != 200 || len(second["items"].([]any)) != 1 || second["next_offset"] != nil {
		t.Fatalf("second forecast page should exclude restricted branch and end: %d %+v", status, second)
	}
	for _, page := range []map[string]any{first, second} {
		for _, value := range page["items"].([]any) {
			if value.(map[string]any)["branch_id"] != fixture.branch {
				t.Fatalf("foreign branch leaked into forecast page: %+v", value)
			}
		}
	}
	status, filtered := forecastHistoryAs(t, fixture, actor, "/forecasts?limit=20&product_id="+fixture.product)
	if status != 200 || len(filtered["items"].([]any)) != 2 || filtered["next_offset"] != nil {
		t.Fatalf("product filtering must preserve branch scope: %d %+v", status, filtered)
	}
	for _, value := range filtered["items"].([]any) {
		if value.(map[string]any)["branch_id"] != fixture.branch {
			t.Fatalf("restricted branch leaked with product filter: %+v", value)
		}
	}
}

func forecastHistoryAs(t *testing.T, fixture operationalFixture, actor, path string) (int, map[string]any) {
	t.Helper()
	handler := New(fixture.pool, "", "", func(context.Context) string { return actor }).Handler()
	request := httptest.NewRequest("GET", "/api/v1"+path, nil)
	request.Header.Set("X-Organization-ID", fixture.org)
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	var result map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
		t.Fatalf("%s returned %d: %s", path, response.Code, response.Body.String())
	}
	return response.Code, result
}

func TestForecastHistoryFiltersProductBeforePagination(t *testing.T) {
	fixture := newOperationalFixture(t)
	status, other := fixture.call("POST", "/products", map[string]any{"sku": "FORECAST-OTHER", "name": "Other forecast product"}, "")
	if status != 200 {
		t.Fatalf("create product: %d %+v", status, other)
	}
	for index, product := range []string{fixture.product, other["id"].(string), fixture.product} {
		if _, err := fixture.pool.Exec(context.Background(), `INSERT INTO forecast_runs(organization_id,branch_id,product_id,result,created_at) VALUES($1,$2,$3,'{"points":[]}'::jsonb,now()-($4::integer * interval '1 second'))`, fixture.org, fixture.branch, product, index); err != nil {
			t.Fatal(err)
		}
	}
	for offset := 0; offset < 2; offset++ {
		path := fmt.Sprintf("/forecasts?limit=1&offset=%d&product_id=%s", offset, fixture.product)
		status, page := fixture.call("GET", path, nil, "")
		if status != 200 || len(page["items"].([]any)) != 1 || page["items"].([]any)[0].(map[string]any)["product_id"] != fixture.product {
			t.Fatalf("filtered page: %d %+v", status, page)
		}
		if (offset == 0 && page["next_offset"] != float64(1)) || (offset == 1 && page["next_offset"] != nil) {
			t.Fatalf("filtered continuation: %+v", page)
		}
	}
	for _, filter := range []string{"", "invalid", fixture.product + "&product_id=" + fixture.product} {
		status, page := fixture.call("GET", "/forecasts?product_id="+filter, nil, "")
		if status != 422 {
			t.Fatalf("invalid filter: %d %+v", status, page)
		}
	}
	foreign := newOperationalFixture(t)
	status, page := fixture.call("GET", "/forecasts?product_id="+foreign.product, nil, "")
	if status != 404 {
		t.Fatalf("foreign product filter: %d %+v", status, page)
	}
}
