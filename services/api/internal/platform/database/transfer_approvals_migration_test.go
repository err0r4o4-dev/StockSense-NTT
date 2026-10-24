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
		if filepath.Base(name) == "000014_transfer_approval_reservations.up.sql" {
			break
		}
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
	downBody, err := os.ReadFile(filepath.Join("..", "..", "..", "migrations", "000013_transfer_approvals.down.sql"))
	if err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		name      string
		statement string
	}{
		{"created by", "INSERT INTO transfer_orders(organization_id,source_location_id,destination_location_id,created_by) VALUES($1,$2,$3,'transfer-guard-user')"},
		{"policy", "INSERT INTO transfer_orders(organization_id,source_location_id,destination_location_id,approval_policy_id) VALUES($1,$2,$3,$4)"},
		{"steps", "INSERT INTO transfer_orders(organization_id,source_location_id,destination_location_id,approval_steps) VALUES($1,$2,$3,'[]')"},
		{"step index", "INSERT INTO transfer_orders(organization_id,source_location_id,destination_location_id,approval_step_index) VALUES($1,$2,$3,1)"},
		{"expiry", "INSERT INTO transfer_orders(organization_id,source_location_id,destination_location_id,approval_expires_at) VALUES($1,$2,$3,now())"},
		{"distinct approvers", "INSERT INTO transfer_orders(organization_id,source_location_id,destination_location_id,require_distinct_approvers) VALUES($1,$2,$3,true)"},
		{"approver role", "INSERT INTO transfer_orders(organization_id,source_location_id,destination_location_id,approver_role) VALUES($1,$2,$3,'organization_admin')"},
		{"self approval", "INSERT INTO transfer_orders(organization_id,source_location_id,destination_location_id,allow_self_approval) VALUES($1,$2,$3,true)"},
		{"version", "INSERT INTO transfer_orders(organization_id,source_location_id,destination_location_id,version) VALUES($1,$2,$3,2)"},
		{"approved version", "INSERT INTO transfer_orders(organization_id,source_location_id,destination_location_id,approved_version) VALUES($1,$2,$3,1)"},
		{"transfer decision", "INSERT INTO approval_decisions(organization_id,transfer_order_id,actor,decision,document_version,step_index,reason) VALUES($1,$2,'transfer-guard-user','approve',1,0,'Approved')"},
	} {
		t.Run(test.name, func(t *testing.T) {
			variant, err := tx.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer variant.Rollback(ctx)
			if test.name == "transfer decision" {
				if err = variant.QueryRow(ctx, "INSERT INTO transfer_orders(organization_id,source_location_id,destination_location_id) VALUES($1,$2,$3) RETURNING id", orgId, locA, locB).Scan(&transferId); err != nil {
					t.Fatal(err)
				}
			}
			args := []any{orgId, locA, locB}
			if test.name == "policy" {
				args = append(args, policyId)
			}
			if test.name == "transfer decision" {
				args = []any{orgId, transferId}
			}
			if _, err = variant.Exec(ctx, test.statement, args...); err != nil {
				t.Fatal(err)
			}
			_, err = variant.Exec(ctx, string(downBody))
			if err == nil {
				t.Fatal("expected downgrade to fail when transfer approval metadata or decisions exist")
			}
			var pgErr *pgconn.PgError
			if !errors.As(err, &pgErr) || pgErr.Code != "55000" {
				t.Fatalf("expected SQLSTATE 55000, got %v", err)
			}
		})
	}
}
