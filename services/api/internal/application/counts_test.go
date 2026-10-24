package application

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type operationalFixture struct {
	pool                                  *pgxpool.Pool
	org, branch, location, shelf, product string
	call                                  func(string, string, any, string) (int, map[string]any)
}

func newOperationalFixture(t *testing.T) operationalFixture {
	t.Helper()
	databaseURL := os.Getenv("STOCKSENSE_TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("real PostgreSQL integration requires explicit configuration")
	}
	pool, err := pgxpool.New(context.Background(), databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	fixture := operationalFixture{pool: pool}
	handler := New(pool, "", "", func(context.Context) string { return "inventory-count-test-owner" }).Handler()
	fixture.call = func(method, path string, body any, key string) (int, map[string]any) {
		t.Helper()
		if key == "" {
			key = fmt.Sprintf("count-test-%d", time.Now().UnixNano())
		}
		request := httptest.NewRequest(method, "/api/v1"+path, bytes.NewReader(jsonBytes(body)))
		request.Header.Set("X-Organization-ID", fixture.org)
		request.Header.Set("Idempotency-Key", key)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		var result map[string]any
		if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
			t.Fatalf("%s: %d %s", path, response.Code, response.Body.String())
		}
		return response.Code, result
	}
	create := func(path string, body any) string {
		status, result := fixture.call("POST", path, body, "")
		if status >= 300 {
			t.Fatalf("%s: %d %+v", path, status, result)
		}
		return result["id"].(string)
	}
	fixture.org = create("/organizations", map[string]any{"name": "Physical inventory test"})
	fixture.branch = create("/branches", map[string]any{"code": "COUNT", "name": "Count branch"})
	fixture.location = create("/locations", map[string]any{"branch_id": fixture.branch, "kind": "backroom", "name": "Backroom"})
	fixture.shelf = create("/locations", map[string]any{"branch_id": fixture.branch, "kind": "shelf", "name": "Shelf"})
	fixture.product = create("/products", map[string]any{"sku": "COUNT-ITEM", "name": "Count item"})
	status, result := fixture.call("POST", "/inventory/adjustments", map[string]any{"location_id": fixture.location, "product_id": fixture.product, "quantity_milli": 10000, "reason": "Opening"}, "")
	if status != 200 {
		t.Fatalf("opening stock: %d %+v", status, result)
	}
	return fixture
}

func TestStockCountReconcilesInsteadOfAddingAndRejectsStale(t *testing.T) {
	fixture := newOperationalFixture(t)
	body := map[string]any{"location_id": fixture.location, "reason": "Physical count", "items": []any{map[string]any{"product_id": fixture.product, "counted_milli": 7000}}}
	status, result := fixture.call("POST", "/inventory/counts", body, "")
	if status != 200 {
		t.Fatalf("create count: %d %+v", status, result)
	}
	count := result["id"].(string)
	for attempt := 0; attempt < 2; attempt++ {
		status, result = fixture.call("POST", "/inventory/counts/"+count+"/apply", map[string]any{}, "apply-count-once")
		if status != 200 {
			t.Fatalf("apply count: %d %+v", status, result)
		}
	}
	var hand, ledger int64
	err := fixture.pool.QueryRow(context.Background(), "SELECT on_hand_milli,(SELECT sum(quantity_milli) FROM inventory_movements WHERE organization_id=$1 AND location_id=$2 AND product_id=$3) FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", fixture.org, fixture.location, fixture.product).Scan(&hand, &ledger)
	if err != nil {
		t.Fatal(err)
	}
	if hand != 7000 || ledger != 7000 {
		t.Fatalf("snapshot was added or ledger lost: %d/%d", hand, ledger)
	}
	status, result = fixture.call("POST", "/inventory/counts", body, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	stale := result["id"].(string)
	status, result = fixture.call("POST", "/inventory/adjustments", map[string]any{"location_id": fixture.location, "product_id": fixture.product, "quantity_milli": 1000, "reason": "Sold or received after count"}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	status, result = fixture.call("POST", "/inventory/counts/"+stale+"/apply", map[string]any{}, "")
	if status != 409 {
		t.Fatalf("stale count accepted: %d %+v", status, result)
	}
}

func TestSnapshotDeduplicatesSourceAndCannotEraseReservations(t *testing.T) {
	fixture := newOperationalFixture(t)
	snapshot := map[string]any{"source": "external inventory", "snapshot_id": "snapshot-1", "location_id": fixture.location, "observed_at": time.Now().UTC().Format(time.RFC3339Nano), "items": []any{map[string]any{"product_id": fixture.product, "counted_milli": 8000}}}
	var firstID string
	for attempt := 0; attempt < 2; attempt++ {
		status, result := fixture.call("POST", "/inventory/snapshots", snapshot, "")
		if status != 200 {
			t.Fatalf("snapshot %d %+v", status, result)
		}
		if attempt == 0 {
			firstID = result["id"].(string)
		} else if result["id"] != firstID {
			t.Fatal("source snapshot was not deduplicated")
		}
	}
	snapshot["items"] = []any{map[string]any{"product_id": fixture.product, "counted_milli": 9000}}
	status, result := fixture.call("POST", "/inventory/snapshots", snapshot, "")
	if status != 409 {
		t.Fatalf("changed snapshot accepted %d %+v", status, result)
	}
	configureTransferApproval(t, fixture)
	status, result = fixture.call("POST", "/transfers", map[string]any{"source_location_id": fixture.location, "destination_location_id": fixture.shelf, "items": []item{{Product: fixture.product, Quantity: 6000}}}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	approveSecurityTransfer(t, fixture, result["id"].(string))
	snapshot["snapshot_id"] = "snapshot-2"
	snapshot["observed_at"] = time.Now().UTC().Format(time.RFC3339Nano)
	snapshot["items"] = []any{map[string]any{"product_id": fixture.product, "counted_milli": 1000}}
	status, result = fixture.call("POST", "/inventory/snapshots", snapshot, "")
	if status != 409 {
		t.Fatalf("snapshot erased reservation: %d %+v", status, result)
	}
	var hand, reserved int64
	if err := fixture.pool.QueryRow(context.Background(), "SELECT on_hand_milli,reserved_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", fixture.org, fixture.location, fixture.product).Scan(&hand, &reserved); err != nil {
		t.Fatal(err)
	}
	if hand != 8000 || reserved != 6000 {
		t.Fatalf("failed snapshot changed stock: %d/%d", hand, reserved)
	}
}

func TestCountRequiresExplicitQuantityAndSupportsZero(t *testing.T) {
	fixture := newOperationalFixture(t)
	for _, line := range []any{map[string]any{"product_id": fixture.product}, map[string]any{"product_id": fixture.product, "counted_milli": -1}} {
		status, result := fixture.call("POST", "/inventory/counts", map[string]any{"location_id": fixture.location, "reason": "Check invalid input", "items": []any{line}}, "")
		if status != 422 {
			t.Fatalf("invalid count accepted: %d %+v", status, result)
		}
	}
	status, result := fixture.call("POST", "/inventory/counts", map[string]any{"location_id": fixture.location, "reason": "Physically empty", "items": []any{map[string]any{"product_id": fixture.product, "counted_milli": 0}}}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	status, result = fixture.call("POST", "/inventory/counts/"+result["id"].(string)+"/apply", map[string]any{}, "")
	if status != 200 {
		t.Fatal(status, result)
	}
	var hand int64
	if err := fixture.pool.QueryRow(context.Background(), "SELECT on_hand_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", fixture.org, fixture.location, fixture.product).Scan(&hand); err != nil {
		t.Fatal(err)
	}
	if hand != 0 {
		t.Fatalf("zero count not applied: %d", hand)
	}
}

func TestSnapshotReplayRechecksBranchAuthorization(t *testing.T) {
	fixture := newOperationalFixture(t)
	snapshot := map[string]any{"source": "branch scope", "snapshot_id": "scoped-snapshot", "location_id": fixture.location, "observed_at": time.Now().UTC().Format(time.RFC3339Nano), "items": []any{map[string]any{"product_id": fixture.product, "counted_milli": 5000}}}
	status, result := fixture.call("POST", "/inventory/snapshots", snapshot, "snapshot-scope-key")
	if status != 200 {
		t.Fatal(status, result)
	}
	var otherBranch string
	err := fixture.pool.QueryRow(context.Background(), "INSERT INTO branches(organization_id,name,code) VALUES($1,'Restricted branch','RESTRICT') RETURNING id", fixture.org).Scan(&otherBranch)
	if err != nil {
		t.Fatal(err)
	}
	_, err = fixture.pool.Exec(context.Background(), "UPDATE memberships SET role='branch_manager',branch_ids=ARRAY[$2::uuid] WHERE organization_id=$1 AND subject='inventory-count-test-owner'", fixture.org, otherBranch)
	if err != nil {
		t.Fatal(err)
	}
	replayStatus, replayResult := fixture.call("POST", "/inventory/snapshots", snapshot, "snapshot-scope-key")
	if replayStatus != 409 {
		t.Fatalf("cached response bypassed changed authorization: %d %+v", replayStatus, replayResult)
	}
	for _, path := range []string{"/inventory/snapshots", "/inventory/counts/" + result["id"].(string) + "/apply"} {
		status, result = fixture.call("POST", path, snapshot, "")
		if status != 403 {
			t.Fatalf("out-of-scope operation accepted: %s %d %+v", path, status, result)
		}
	}
}
