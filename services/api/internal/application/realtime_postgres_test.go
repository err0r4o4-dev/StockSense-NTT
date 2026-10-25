package application

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestCanonicalBranchesSortsAndDeduplicatesScope(t *testing.T) {
	branches := canonicalBranches([]string{"BBBBBBBB-BBBB-4BBB-8BBB-BBBBBBBBBBBB", "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"})
	want := []string{"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"}
	if len(branches) != len(want) || branches[0] != want[0] || branches[1] != want[1] {
		t.Fatalf("canonicalBranches() = %v, want %v", branches, want)
	}
}

func TestRealtimePostgresAudienceIsolationRollbackReplayAndRevocation(t *testing.T) {
	databaseURL := os.Getenv("STOCKSENSE_TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("STOCKSENSE_TEST_DATABASE_URL required for realtime PostgreSQL regression")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	var tableName *string
	if err := pool.QueryRow(ctx, "SELECT to_regclass('realtime_audience_revisions')::text").Scan(&tableName); err != nil || tableName == nil {
		t.Fatal(err)
	}
	var forced bool
	if err = pool.QueryRow(ctx, `SELECT relforcerowsecurity FROM pg_class WHERE oid='realtime_audience_revisions'::regclass`).Scan(&forced); err != nil || !forced {
		t.Fatalf("realtime audience table must FORCE RLS: forced=%v err=%v", forced, err)
	}
	var runtimeRole bool
	if err = pool.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='stocksense_runtime')").Scan(&runtimeRole); err != nil {
		t.Fatal(err)
	}
	if runtimeRole {
		var canRead, canInsert, canUpdate, canDelete bool
		if err = pool.QueryRow(ctx, `SELECT has_table_privilege('stocksense_runtime','realtime_audience_revisions','SELECT'),
has_table_privilege('stocksense_runtime','realtime_audience_revisions','INSERT'),
has_table_privilege('stocksense_runtime','realtime_audience_revisions','UPDATE'),
has_table_privilege('stocksense_runtime','realtime_audience_revisions','DELETE')`).Scan(&canRead, &canInsert, &canUpdate, &canDelete); err != nil {
			t.Fatal(err)
		}
		if !canRead || !canInsert || !canUpdate || canDelete {
			t.Fatalf("runtime audience privileges read/insert/update/delete=%v/%v/%v/%v", canRead, canInsert, canUpdate, canDelete)
		}
	}

	suffix := fmt.Sprintf("%d", time.Now().UnixNano())
	actor, unrestricted := "realtime-branch-"+suffix, "realtime-admin-"+suffix
	var organization, branchA, branchB, location, product string
	if err = pool.QueryRow(ctx, "INSERT INTO organizations(name) VALUES($1) RETURNING id", "Realtime "+suffix).Scan(&organization); err != nil {
		t.Fatal(err)
	}
	if err = pool.QueryRow(ctx, "INSERT INTO branches(organization_id,name,code) VALUES($1,'A',$2) RETURNING id", organization, "A"+suffix).Scan(&branchA); err != nil {
		t.Fatal(err)
	}
	if err = pool.QueryRow(ctx, "INSERT INTO branches(organization_id,name,code) VALUES($1,'B',$2) RETURNING id", organization, "B"+suffix).Scan(&branchB); err != nil {
		t.Fatal(err)
	}
	if err = pool.QueryRow(ctx, "INSERT INTO locations(organization_id,branch_id,name,kind) VALUES($1,$2,'Shelf','shelf') RETURNING id", organization, branchA).Scan(&location); err != nil {
		t.Fatal(err)
	}
	if err = pool.QueryRow(ctx, "INSERT INTO products(organization_id,sku,name) VALUES($1,$2,'Rice') RETURNING id", organization, "R"+suffix).Scan(&product); err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, "INSERT INTO users(subject) VALUES($1),($2)", actor, unrestricted); err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, "INSERT INTO memberships(organization_id,subject,role,branch_ids) VALUES($1,$2,'inventory_operator',ARRAY[$3::uuid]),($1,$4,'organization_admin','{}')", organization, actor, branchA, unrestricted); err != nil {
		t.Fatal(err)
	}

	handler := New(pool, "", "", func(requestCtx context.Context) string {
		if requestCtx.Value(realtimeActorKey{}) == "admin" {
			return unrestricted
		}
		return actor
	}).Handler()
	request := func(subject string, method, path, body, key string) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, "/api/v1"+path, bytes.NewBufferString(body))
		req.Header.Set("X-Organization-ID", organization)
		if key != "" {
			req.Header.Set("Idempotency-Key", key)
		}
		if subject == "admin" {
			req = req.WithContext(context.WithValue(req.Context(), realtimeActorKey{}, "admin"))
		}
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, req)
		return response
	}
	read := func(subject string) (realtimeSample, int) {
		t.Helper()
		response := request(subject, http.MethodGet, "/realtime", "", "")
		if response.Code != http.StatusOK {
			t.Fatalf("realtime read status=%d body=%s", response.Code, response.Body.String())
		}
		var sample realtimeSample
		if err := json.Unmarshal(response.Body.Bytes(), &sample); err != nil {
			t.Fatal(err)
		}
		return sample, response.Code
	}
	branchBefore, _ := read("")
	adminBefore, _ := read("admin")

	// A change scoped to the other branch advances its audience and all, while
	// only an unrestricted observer can see the latter.
	if _, err = pool.Exec(ctx, "INSERT INTO outbox_events(organization_id,event_type,payload) VALUES($1,'branch-b',jsonb_build_object('resource_audiences',jsonb_build_array($2::text)))", organization, branchB); err != nil {
		t.Fatal(err)
	}
	branchAfterB, _ := read("")
	adminAfterB, _ := read("admin")
	if branchAfterB.Revision != branchBefore.Revision {
		t.Fatal("branch-restricted revision changed after another branch write")
	}
	if adminAfterB.Revision == adminBefore.Revision {
		t.Fatal("unrestricted revision did not change after outbox insert")
	}
	unknown := request("admin", http.MethodPost, "/branches", fmt.Sprintf(`{"name":"New branch","code":"N%s"}`, suffix), "realtime-unknown-"+suffix)
	if unknown.Code != http.StatusOK {
		t.Fatalf("unknown-scope mutation status=%d body=%s", unknown.Code, unknown.Body.String())
	}
	branchAfterUnknown, _ := read("")
	adminAfterUnknown, _ := read("admin")
	if branchAfterUnknown.Revision != branchAfterB.Revision {
		t.Fatal("unknown mutation advanced a branch-restricted revision")
	}
	if adminAfterUnknown.Revision == adminAfterB.Revision {
		t.Fatal("unknown mutation did not advance the unrestricted revision")
	}

	// Outbox and audience increments share the caller transaction.
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "INSERT INTO outbox_events(organization_id,event_type,payload) VALUES($1,'rollback',jsonb_build_object('resource_audiences',jsonb_build_array($2::text)))", organization, branchA); err != nil {
		t.Fatal(err)
	}
	if err = tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	branchAfterRollback, _ := read("")
	if branchAfterRollback.Revision != branchAfterUnknown.Revision {
		t.Fatal("rolled back outbox insert advanced the readable revision")
	}

	// A normal mutation is idempotent: its replay returns without inserting a
	// second outbox row or advancing the audience revision.
	body := fmt.Sprintf(`{"location_id":%q,"product_id":%q,"quantity_milli":1000,"reason":"Opening"}`, location, product)
	key := "realtime-idempotency-" + suffix
	if response := request("", http.MethodPost, "/inventory/adjustments", body, key); response.Code != http.StatusOK {
		t.Fatalf("initial mutation status=%d body=%s", response.Code, response.Body.String())
	}
	branchAfterMutation, _ := read("")
	if response := request("", http.MethodPost, "/inventory/adjustments", body, key); response.Code != http.StatusOK {
		t.Fatalf("idempotent replay status=%d body=%s", response.Code, response.Body.String())
	}
	branchAfterReplay, _ := read("")
	if branchAfterReplay.Revision != branchAfterMutation.Revision {
		t.Fatal("idempotent replay advanced the audience revision")
	}

	if _, err = pool.Exec(ctx, "UPDATE memberships SET branch_ids=ARRAY[$3::uuid] WHERE organization_id=$1 AND subject=$2", organization, actor, branchB); err != nil {
		t.Fatal(err)
	}
	branchAfterScopeChange, _ := read("")
	if branchAfterScopeChange.Scope == branchAfterReplay.Scope {
		t.Fatal("membership branch change did not change scope token")
	}
	var otherOrganization string
	if err = pool.QueryRow(ctx, "INSERT INTO organizations(name) VALUES($1) RETURNING id", "Other realtime "+suffix).Scan(&otherOrganization); err != nil {
		t.Fatal(err)
	}
	otherRequest := httptest.NewRequest(http.MethodGet, "/api/v1/realtime", nil)
	otherRequest.Header.Set("X-Organization-ID", otherOrganization)
	otherResponse := httptest.NewRecorder()
	handler.ServeHTTP(otherResponse, otherRequest)
	if otherResponse.Code != http.StatusForbidden {
		t.Fatalf("cross-tenant realtime read status=%d body=%s", otherResponse.Code, otherResponse.Body.String())
	}
	if _, err = pool.Exec(ctx, "DELETE FROM memberships WHERE organization_id=$1 AND subject=$2", organization, actor); err != nil {
		t.Fatal(err)
	}
	response := request("", http.MethodGet, "/realtime", "", "")
	if response.Code != http.StatusForbidden {
		t.Fatalf("revoked membership status=%d body=%s", response.Code, response.Body.String())
	}
}

type realtimeActorKey struct{}
