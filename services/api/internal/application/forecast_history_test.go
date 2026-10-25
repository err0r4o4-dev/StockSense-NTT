package application

import (
	"context"
	"encoding/json"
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
