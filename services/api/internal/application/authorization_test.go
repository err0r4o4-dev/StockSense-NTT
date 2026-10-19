package application

import (
	"bytes"
	"context"
	"fmt"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestRoleAndBranchAuthorizationRejectsMutation(t *testing.T) {
	url := os.Getenv("STOCKSENSE_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("real PostgreSQL fixture required")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	var org, branch, otherBranch, location, product string
	if err = tx.QueryRow(ctx, "INSERT INTO organizations(name) VALUES('Authorization fixture') RETURNING id").Scan(&org); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "SELECT set_config('app.organization_id',$1,true)", org); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO branches(organization_id,name,code) VALUES($1,'Allowed','ALLOW') RETURNING id", org).Scan(&branch); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO branches(organization_id,name,code) VALUES($1,'Other','OTHER') RETURNING id", org).Scan(&otherBranch); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO locations(organization_id,branch_id,name,kind) VALUES($1,$2,'Other shelf','shelf') RETURNING id", org, otherBranch).Scan(&location); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO products(organization_id,sku,name) VALUES($1,'AUTH','Auth product') RETURNING id", org).Scan(&product); err != nil {
		t.Fatal(err)
	}
	actor := fmt.Sprintf("roles-fixture-%d", time.Now().UnixNano())
	if _, err = tx.Exec(ctx, "INSERT INTO users(subject) VALUES($1)", actor); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "INSERT INTO memberships(organization_id,subject,role,branch_ids) VALUES($1,$2,'viewer',ARRAY[$3::uuid])", org, actor, branch); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	handler := New(pool, "", "", func(context.Context) string { return actor }).Handler()
	for _, test := range []struct{ role, path, body string }{{"viewer", "/products", `{"name":"Not allowed","sku":"DENY"}`}, {"viewer", "/inventory/adjustments", fmt.Sprintf(`{"location_id":%q,"product_id":%q,"quantity_milli":1000,"reason":"deny"}`, location, product)}, {"branch_manager", "/inventory/adjustments", fmt.Sprintf(`{"location_id":%q,"product_id":%q,"quantity_milli":1000,"reason":"outside branch"}`, location, product)}, {"purchasing_manager", "/inventory/adjustments", fmt.Sprintf(`{"location_id":%q,"product_id":%q,"quantity_milli":1000,"reason":"wrong role"}`, location, product)}} {
		if _, err = pool.Exec(ctx, "UPDATE memberships SET role=$3 WHERE organization_id=$1 AND subject=$2", org, actor, test.role); err != nil {
			t.Fatal(err)
		}
		request := httptest.NewRequest("POST", "/api/v1"+test.path, bytes.NewBufferString(test.body))
		request.Header.Set("X-Organization-ID", org)
		request.Header.Set("Idempotency-Key", fmt.Sprintf("roles-%d", time.Now().UnixNano()))
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		if response.Code != 403 {
			t.Fatalf("%s %s got %d: %s", test.role, test.path, response.Code, response.Body.String())
		}
	}
}
