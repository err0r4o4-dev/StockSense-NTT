package database

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

func importLifecycleMigrationTx(t *testing.T, includeLifecycle bool) pgx.Tx {
	t.Helper()
	url := os.Getenv("STOCKSENSE_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("PostgreSQL integration requires explicit test database")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = tx.Rollback(ctx) })
	schema := fmt.Sprintf("stocksense_import_lifecycle_%d", time.Now().UnixNano())
	if _, err = tx.Exec(ctx, "CREATE SCHEMA "+pgx.Identifier{schema}.Sanitize()); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "SET LOCAL search_path TO "+pgx.Identifier{schema}.Sanitize()); err != nil {
		t.Fatal(err)
	}
	migrations, err := filepath.Glob("../../../migrations/*.up.sql")
	if err != nil || len(migrations) == 0 {
		t.Fatalf("discover migrations: %v", err)
	}
	for _, migration := range migrations {
		if !includeLifecycle && strings.HasPrefix(filepath.Base(migration), "000017_") {
			break
		}
		body, readErr := os.ReadFile(migration)
		if readErr != nil {
			t.Fatal(readErr)
		}
		if _, err = tx.Exec(ctx, string(body)); err != nil {
			t.Fatalf("%s: %v", migration, err)
		}
	}
	return tx
}

func TestImportLifecycleUpgradePreservesUnknownLegacyReconciliation(t *testing.T) {
	tx := importLifecycleMigrationTx(t, false)
	ctx := context.Background()
	var organization string
	if err := tx.QueryRow(ctx, "INSERT INTO organizations(name) VALUES('Legacy import history') RETURNING id").Scan(&organization); err != nil {
		t.Fatal(err)
	}
	for _, count := range []int{0, 2} {
		if _, err := tx.Exec(ctx, "INSERT INTO import_jobs(organization_id,source,row_count,actor,created_at) VALUES($1,'legacy',$2,'legacy-actor','2026-01-01T00:00:00Z')", organization, count); err != nil {
			t.Fatal(err)
		}
	}
	up, err := os.ReadFile("../../../migrations/000017_import_job_lifecycle.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, string(up)); err != nil {
		t.Fatal(err)
	}
	var total, known int
	var original bool
	err = tx.QueryRow(ctx, `SELECT count(*),count(submitted_count)+count(duplicate_count)+count(completed_at),
bool_and(status='committed' AND actor='legacy-actor' AND created_at='2026-01-01T00:00:00Z')
FROM import_jobs WHERE organization_id=$1`, organization).Scan(&total, &known, &original)
	if err != nil || total != 2 || known != 0 || !original {
		t.Fatalf("upgrade invented reconciliation or changed legacy history: total=%d known=%d original=%t err=%v", total, known, original, err)
	}
	var inserted int
	if err = tx.QueryRow(ctx, "SELECT sum(row_count) FROM import_jobs WHERE organization_id=$1", organization).Scan(&inserted); err != nil || inserted != 2 {
		t.Fatalf("upgrade changed legacy inserted counts: %d %v", inserted, err)
	}
}

func TestImportLifecycleDowngradeRefusesReconciliationEvidenceLoss(t *testing.T) {
	tx := importLifecycleMigrationTx(t, true)
	ctx := context.Background()
	var organization, job string
	if err := tx.QueryRow(ctx, "INSERT INTO organizations(name) VALUES('Import lifecycle rollback') RETURNING id").Scan(&organization); err != nil {
		t.Fatal(err)
	}
	if err := tx.QueryRow(ctx, "INSERT INTO import_jobs(organization_id,source,row_count,submitted_count,duplicate_count,status,actor,completed_at) VALUES($1,'rollback',1,2,1,'committed','rollback-test',clock_timestamp()) RETURNING id", organization).Scan(&job); err != nil {
		t.Fatal(err)
	}
	down, err := os.ReadFile("../../../migrations/000017_import_job_lifecycle.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "SAVEPOINT import_lifecycle_downgrade"); err != nil {
		t.Fatal(err)
	}
	_, err = tx.Exec(ctx, string(down))
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "55000" || !strings.Contains(pgErr.Message, "import lifecycle evidence") {
		t.Fatalf("import lifecycle downgrade did not refuse evidence loss for %s: %v", job, err)
	}
	if _, err = tx.Exec(ctx, "ROLLBACK TO SAVEPOINT import_lifecycle_downgrade"); err != nil {
		t.Fatal(err)
	}
	var duplicateCount int
	if err = tx.QueryRow(ctx, "SELECT duplicate_count FROM import_jobs WHERE id=$1", job).Scan(&duplicateCount); err != nil || duplicateCount != 1 {
		t.Fatalf("refused downgrade changed import lifecycle evidence: %d %v", duplicateCount, err)
	}
}

func TestImportLifecycleDowngradeSeesEvidenceAsNonSuperuserOwner(t *testing.T) {
	tx := importLifecycleMigrationTx(t, true)
	ctx := context.Background()
	var organization, schema string
	if err := tx.QueryRow(ctx, "INSERT INTO organizations(name) VALUES('Hidden import evidence') RETURNING id").Scan(&organization); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "INSERT INTO import_jobs(organization_id,source,row_count,submitted_count,duplicate_count,status,actor,completed_at) VALUES($1,'hidden',1,1,0,'committed','rollback-test',clock_timestamp())", organization); err != nil {
		t.Fatal(err)
	}
	if err := tx.QueryRow(ctx, "SELECT current_schema()").Scan(&schema); err != nil {
		t.Fatal(err)
	}
	role := pgx.Identifier{fmt.Sprintf("import_rollback_owner_%d", time.Now().UnixNano())}.Sanitize()
	if _, err := tx.Exec(ctx, "CREATE ROLE "+role+" NOLOGIN NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA "+pgx.Identifier{schema}.Sanitize()+" TO "+role+"; ALTER TABLE import_jobs OWNER TO "+role+"; SET LOCAL ROLE "+role+"; SELECT set_config('app.organization_id','',true)"); err != nil {
		t.Fatal(err)
	}
	var visible int
	if err := tx.QueryRow(ctx, "SELECT count(*) FROM import_jobs").Scan(&visible); err != nil || visible != 0 {
		t.Fatalf("test requires RLS-hidden history: visible=%d err=%v", visible, err)
	}
	down, err := os.ReadFile("../../../migrations/000017_import_job_lifecycle.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "SAVEPOINT hidden_import_downgrade"); err != nil {
		t.Fatal(err)
	}
	_, err = tx.Exec(ctx, string(down))
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "55000" {
		t.Fatalf("downgrade lost RLS-hidden reconciliation evidence: %v", err)
	}
	if _, err = tx.Exec(ctx, "ROLLBACK TO SAVEPOINT hidden_import_downgrade"); err != nil {
		t.Fatal(err)
	}
	var forced bool
	if err = tx.QueryRow(ctx, "SELECT relforcerowsecurity FROM pg_class WHERE oid='import_jobs'::regclass").Scan(&forced); err != nil || !forced {
		t.Fatalf("refused downgrade changed FORCE RLS: forced=%t err=%v", forced, err)
	}
	if _, err = tx.Exec(ctx, "RESET ROLE"); err != nil {
		t.Fatal(err)
	}
	var submitted int
	if err = tx.QueryRow(ctx, "SELECT submitted_count FROM import_jobs WHERE organization_id=$1", organization).Scan(&submitted); err != nil || submitted != 1 {
		t.Fatalf("refused downgrade changed saved evidence: submitted=%d err=%v", submitted, err)
	}
}
