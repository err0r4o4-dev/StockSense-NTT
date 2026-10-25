package retailimport

import (
	"context"
	"fmt"
	"github.com/jackc/pgx/v5"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// Real PostgreSQL catches COPY/RLS/transaction failures that doubles conceal.
func TestBulkTransactionReconciliationReplayConflictAndAuthority(t *testing.T) {
	url := os.Getenv("STOCKSENSE_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("explicit disposable PostgreSQL required")
	}
	ctx := context.Background()
	owner, err := pgx.Connect(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer owner.Close(ctx)
	schema := fmt.Sprintf("bulk_%d", time.Now().UnixNano())
	quoted := pgx.Identifier{schema}.Sanitize()
	if _, err = owner.Exec(ctx, "CREATE SCHEMA "+quoted+"; SET search_path TO "+quoted+",public"); err != nil {
		t.Fatal(err)
	}
	defer owner.Exec(ctx, "DROP SCHEMA "+quoted+" CASCADE")
	files, _ := filepath.Glob("../../migrations/*.up.sql")
	for _, file := range files {
		sql, e := os.ReadFile(file)
		if e != nil {
			t.Fatal(e)
		}
		if _, err = owner.Exec(ctx, string(sql)); err != nil {
			t.Fatalf("migration %s: %v", file, err)
		}
	}
	if _, err = owner.Exec(ctx, "GRANT USAGE ON SCHEMA "+quoted+" TO stocksense_runtime; GRANT SELECT,INSERT,UPDATE ON ALL TABLES IN SCHEMA "+quoted+" TO stocksense_runtime; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA "+quoted+" TO stocksense_runtime"); err != nil {
		t.Fatal(err)
	}
	const org = "11111111-1111-4111-8111-111111111111"
	const branch = "22222222-2222-4222-8222-222222222222"
	const product = "33333333-3333-4333-8333-333333333333"
	_, err = owner.Exec(ctx, `INSERT INTO organizations(id,name) VALUES('`+org+`','Bulk fixture'); INSERT INTO users(subject) VALUES('importer'),('viewer'); INSERT INTO memberships(organization_id,subject,role) VALUES('`+org+`','importer','organization_admin'),('`+org+`','viewer','viewer'); SELECT set_config('app.organization_id','`+org+`',false); INSERT INTO branches(id,organization_id,name,code) VALUES('`+branch+`','`+org+`','1','1'); INSERT INTO products(id,organization_id,sku,name) VALUES('`+product+`','`+org+`','1001305','Real source SKU');`)
	if err != nil {
		t.Fatal(err)
	}
	conn, err := pgx.Connect(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close(ctx)
	if _, err = conn.Exec(ctx, "SET search_path TO "+quoted+",public; SET ROLE stocksense_runtime"); err != nil {
		t.Fatal(err)
	}
	target := Target{org, "importer", "favorita", strings.Repeat("a", 64)}
	products := map[string]string{"1001305": product}
	row := Row{"favorita:v1:6ac04ee782ef88ed392b57c87d0a39dd98cc30eecb4550e80e9cca583f83cb96", "1001305", "2013-01-02", 2000}
	file := Artifact{Path: "sales/1/sales-00001.csv", Branch: "1", Rows: 1, SHA256: strings.Repeat("b", 64)}
	result, err := ImportBatch(ctx, conn, target, file, branch, products, []Row{row})
	if err != nil || result.Inserted != 1 || result.Duplicates != 0 {
		t.Fatalf("first COPY commit: %+v %v", result, err)
	}
	replay, err := ImportBatch(ctx, conn, target, file, branch, products, []Row{row})
	if err != nil || replay != result {
		t.Fatalf("checkpoint replay: %+v %v", replay, err)
	}
	var jobs, audits, events, keys, sales, movements int
	check := func(want int) {
		t.Helper()
		err = owner.QueryRow(ctx, `SELECT (SELECT count(*) FROM import_jobs),(SELECT count(*) FROM audit_events),(SELECT count(*) FROM outbox_events),(SELECT count(*) FROM idempotency_records),(SELECT count(*) FROM sales_records),(SELECT count(*) FROM inventory_movements)`).Scan(&jobs, &audits, &events, &keys, &sales, &movements)
		if err != nil || jobs != want || audits != want || events != want || keys != want || sales != 1 || movements != 0 {
			t.Fatalf("atomic effects jobs/audit/outbox/checkpoints/sales/movements=%d/%d/%d/%d/%d/%d %v", jobs, audits, events, keys, sales, movements, err)
		}
	}
	check(1)
	changed := file
	changed.SHA256 = strings.Repeat("c", 64)
	if _, err = ImportBatch(ctx, conn, target, changed, branch, products, []Row{row}); err == nil {
		t.Fatal("changed manifest file replay accepted")
	}
	check(1)
	duplicate := file
	duplicate.Path = "sales/1/sales-00002.csv"
	dupe, err := ImportBatch(ctx, conn, target, duplicate, branch, products, []Row{row})
	if err != nil || dupe.Inserted != 0 || dupe.Duplicates != 1 {
		t.Fatalf("duplicate reconciliation: %+v %v", dupe, err)
	}
	check(2)
	conflict := file
	conflict.Path = "sales/1/sales-00003.csv"
	changedRow := row
	changedRow.Quantity = 3000
	if _, err = ImportBatch(ctx, conn, target, conflict, branch, products, []Row{changedRow}); err == nil {
		t.Fatal("conflicting source row accepted")
	}
	check(2)
	denied := target
	denied.Actor = "viewer"
	if _, err = ImportBatch(ctx, conn, denied, file, branch, products, []Row{row}); err == nil {
		t.Fatal("viewer checkpoint replay accepted")
	}
	check(2)
	denied = target
	denied.Organization = "44444444-4444-4444-8444-444444444444"
	if _, err = ImportBatch(ctx, conn, denied, file, branch, products, []Row{row}); err == nil {
		t.Fatal("foreign tenant accepted")
	}
	check(2)
	if _, err = owner.Exec(ctx, `CREATE FUNCTION fail_bulk_outbox() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'probe outbox failure'; END $$; CREATE TRIGGER fail_bulk_outbox BEFORE INSERT ON outbox_events FOR EACH ROW EXECUTE FUNCTION fail_bulk_outbox()`); err != nil {
		t.Fatal(err)
	}
	late := file
	late.Path = "sales/1/sales-00004.csv"
	newRow := row
	newRow.SourceID = "new-valid-source-for-transaction-probe"
	if _, err = ImportBatch(ctx, conn, target, late, branch, products, []Row{newRow}); err == nil {
		t.Fatal("outbox failure accepted")
	}
	check(2)
	if _, err = owner.Exec(ctx, `DROP TRIGGER fail_bulk_outbox ON outbox_events; REVOKE UPDATE ON organizations,users FROM stocksense_runtime`); err != nil {
		t.Fatal(err)
	}
	catalog := map[string]CatalogProduct{"abc": {SKU: "abc", Name: "Source product", Unit: "unit"}}
	provisioned, branches, productMap, err := ProvisionSource(ctx, conn, "importer", "uci", "Provision fixture", "GBP", []string{"online-channel"}, catalog)
	if err != nil || len(branches) != 1 || len(productMap) != 1 {
		t.Fatalf("provision with restricted grants: %+v %v", provisioned, err)
	}
	replayed, branches2, products2, err := ProvisionSource(ctx, conn, "importer", "uci", "Provision fixture", "GBP", []string{"online-channel"}, catalog)
	if err != nil || replayed != provisioned || branches2["online-channel"] != branches["online-channel"] || products2["abc"] != productMap["abc"] {
		t.Fatalf("provision replay: %+v %v", replayed, err)
	}
}
