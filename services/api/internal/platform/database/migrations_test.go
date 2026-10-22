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

func TestMigrationsDownUpWithinRollback(t *testing.T) {
	url := os.Getenv("STOCKSENSE_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("PostgreSQL integration requires explicit test database")
	}
	pool, err := pgxpool.New(context.Background(), url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	ctx := context.Background()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	schema := fmt.Sprintf("stocksense_migration_test_%d", time.Now().UnixNano())
	if _, err = tx.Exec(ctx, "CREATE SCHEMA "+pgx.Identifier{schema}.Sanitize()); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "SET LOCAL search_path TO "+pgx.Identifier{schema}.Sanitize()); err != nil {
		t.Fatal(err)
	}
	migrations, err := filepath.Glob(filepath.Join("..", "..", "..", "migrations", "*.up.sql"))
	if err != nil || len(migrations) == 0 {
		t.Fatalf("discover migrations: %v", err)
	}
	apply := func(name string) {
		t.Helper()
		body, err := os.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = tx.Exec(ctx, string(body)); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
	}
	for _, name := range migrations {
		apply(name)
	}
	for index := len(migrations) - 1; index >= 0; index-- {
		down := strings.TrimSuffix(migrations[index], ".up.sql") + ".down.sql"
		if filepath.Base(migrations[index]) == "000015_runtime_receipt_privileges.up.sql" {
			// Security repairs are forward-only even on an empty schema. Exercise
			// the refusal, then retain the historical 1..14 rollback coverage.
			if _, err := tx.Exec(ctx, "SAVEPOINT security_downgrade"); err != nil {
				t.Fatal(err)
			}
			body, err := os.ReadFile(down)
			if err != nil {
				t.Fatal(err)
			}
			_, err = tx.Exec(ctx, string(body))
			var pgErr *pgconn.PgError
			if !errors.As(err, &pgErr) || pgErr.Code != "55000" {
				t.Fatalf("security downgrade must refuse with 55000: %v", err)
			}
			if _, err := tx.Exec(ctx, "ROLLBACK TO SAVEPOINT security_downgrade"); err != nil {
				t.Fatal(err)
			}
			continue
		}
		apply(down)
	}
	for _, name := range migrations {
		apply(name)
	}
	var tables int
	if err = tx.QueryRow(ctx, "SELECT count(*) FROM information_schema.tables WHERE table_schema=$1 AND table_name IN ('inventory_movements','organizations','auth_sessions','organization_creation_requests','stock_counts','stock_count_items')", schema).Scan(&tables); err != nil || tables != 6 {
		t.Fatalf("recreated schema invalid: %d %v", tables, err)
	}
}

func TestApprovalRollbackRefusesLossOfWorkflowEvidence(t *testing.T) {
	url := os.Getenv("STOCKSENSE_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("PostgreSQL integration requires explicit test database")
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
	schema := pgx.Identifier{fmt.Sprintf("stocksense_approval_rollback_%d", time.Now().UnixNano())}.Sanitize()
	if _, err = tx.Exec(ctx, "CREATE SCHEMA "+schema+"; SET LOCAL search_path TO "+schema); err != nil {
		t.Fatal(err)
	}
	migrations, err := filepath.Glob(filepath.Join("..", "..", "..", "migrations", "*.up.sql"))
	if err != nil || len(migrations) == 0 {
		t.Fatalf("discover migrations: %v", err)
	}
	for _, name := range migrations {
		body, err := os.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = tx.Exec(ctx, string(body)); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
	}
	if _, err = tx.Exec(ctx, "INSERT INTO users(subject) VALUES('rollback-test')"); err != nil {
		t.Fatal(err)
	}
	var orderID string
	err = tx.QueryRow(ctx, `WITH organization AS (
 INSERT INTO organizations(name) VALUES('Rollback evidence') RETURNING id
), branch AS (
 INSERT INTO branches(organization_id,name,code) SELECT id,'Test','TEST' FROM organization RETURNING organization_id,id
), location AS (
 INSERT INTO locations(organization_id,branch_id,name,kind) SELECT organization_id,id,'Test','backroom' FROM branch RETURNING organization_id,id
), supplier AS (
 INSERT INTO suppliers(organization_id,name,lead_time_days) SELECT id,'Test',1 FROM organization RETURNING id
)
INSERT INTO purchase_orders(organization_id,supplier_id,location_id,total_minor,currency,supplier_name,lead_time_days,expected_date,created_by)
SELECT location.organization_id,supplier.id,location.id,100,'THB','Test',1,current_date,'rollback-test' FROM location,supplier RETURNING id`).Scan(&orderID)
	if err != nil {
		t.Fatal(err)
	}
	down, err := os.ReadFile(filepath.Join("..", "..", "..", "migrations", "000009_multistep_approvals.down.sql"))
	if err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct{ name, statement string }{
		{"approved snapshot", `UPDATE purchase_orders SET status='approved',approval_steps='[{"approver_role":"organization_admin"}]',approval_step_index=1,approval_expires_at=now()+interval '1 hour' WHERE id=$1`},
		{"recall history", `INSERT INTO approval_decisions(organization_id,purchase_order_id,actor,decision,document_version,reason) SELECT organization_id,id,'rollback-test','recall',1,'Reprice' FROM purchase_orders WHERE id=$1`},
		{"requested changes", `INSERT INTO approval_decisions(organization_id,purchase_order_id,actor,decision,document_version,reason) SELECT organization_id,id,'rollback-test','request_changes',1,'Correct quantity' FROM purchase_orders WHERE id=$1`},
		{"approval reason", `INSERT INTO approval_decisions(organization_id,purchase_order_id,actor,decision,document_version,reason) SELECT organization_id,id,'rollback-test','reject',1,'Budget limit' FROM purchase_orders WHERE id=$1`},
		{"later step", `INSERT INTO approval_decisions(organization_id,purchase_order_id,actor,decision,document_version,step_index) SELECT organization_id,id,'rollback-test','approve',1,1 FROM purchase_orders WHERE id=$1`},
		{"configured steps", `INSERT INTO approval_policies(organization_id,name,min_amount_minor,approver_role,steps) SELECT organization_id,'Steps',0,'organization_admin','[{"approver_role":"organization_admin"}]' FROM purchase_orders WHERE id=$1`},
		{"configured expiry", `INSERT INTO approval_policies(organization_id,name,min_amount_minor,approver_role,expires_after_hours) SELECT organization_id,'Expiry',0,'organization_admin',48 FROM purchase_orders WHERE id=$1`},
	} {
		t.Run(test.name, func(t *testing.T) {
			variant, err := tx.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer variant.Rollback(ctx)
			if _, err = variant.Exec(ctx, test.statement, orderID); err != nil {
				t.Fatal(err)
			}
			attempt, err := variant.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			_, rollbackErr := attempt.Exec(ctx, string(down))
			if err := attempt.Rollback(ctx); err != nil {
				t.Fatal(err)
			}
			if rollbackErr == nil || !strings.Contains(rollbackErr.Error(), "approval workflow evidence") {
				t.Fatalf("downgrade did not explicitly preserve approval workflow evidence: %v", rollbackErr)
			}
			var count int
			if err = variant.QueryRow(ctx, "SELECT count(approval_steps) FROM purchase_orders WHERE id=$1", orderID).Scan(&count); err != nil {
				t.Fatalf("approval columns lost after refused downgrade: %v", err)
			}
		})
	}
}
