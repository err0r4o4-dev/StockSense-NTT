package database

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestTransferApprovalsDowngradeGuard(t *testing.T) {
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
	schema := pgx.Identifier{fmt.Sprintf("stocksense_transfer_approval_rollback_%d", time.Now().UnixNano())}.Sanitize()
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

	var orgId, branchA, branchB, locA, locB, transferId, policyId string
	if err = tx.QueryRow(ctx, "INSERT INTO organizations(name) VALUES('Transfer Guard Org') RETURNING id").Scan(&orgId); err != nil {
		t.Fatal(err)
	}
	_, _ = tx.Exec(ctx, "INSERT INTO users(subject) VALUES('transfer-guard-user') ON CONFLICT DO NOTHING")
	if err = tx.QueryRow(ctx, "INSERT INTO branches(organization_id,name,code) VALUES($1,'Branch A','BA') RETURNING id", orgId).Scan(&branchA); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO branches(organization_id,name,code) VALUES($1,'Branch B','BB') RETURNING id", orgId).Scan(&branchB); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO locations(organization_id,branch_id,name,kind) VALUES($1,$2,'Loc A','warehouse') RETURNING id", orgId, branchA).Scan(&locA); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO locations(organization_id,branch_id,name,kind) VALUES($1,$2,'Loc B','warehouse') RETURNING id", orgId, branchB).Scan(&locB); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO approval_policies(organization_id,name,min_amount_minor,approver_role) VALUES($1,'Transfer Policy',0,'organization_admin') RETURNING id", orgId).Scan(&policyId); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO transfer_orders(organization_id,source_location_id,destination_location_id,status,approval_policy_id) VALUES($1,$2,$3,'pending_approval',$4) RETURNING id", orgId, locA, locB, policyId).Scan(&transferId); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "INSERT INTO approval_decisions(organization_id,transfer_order_id,actor,decision,document_version,step_index,reason) VALUES($1,$2,'transfer-guard-user','approve',1,0,'Approved')", orgId, transferId); err != nil {
		t.Fatal(err)
	}

	downBody, err := os.ReadFile(filepath.Join("..", "..", "..", "migrations", "000013_transfer_approvals.down.sql"))
	if err != nil {
		t.Fatal(err)
	}
	_, err = tx.Exec(ctx, string(downBody))
	if err == nil {
		t.Fatal("expected downgrade to fail when transfer approval decisions or policy references exist")
	}
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "55000" {
		t.Fatalf("expected SQLSTATE 55000, got %v", err)
	}
}
