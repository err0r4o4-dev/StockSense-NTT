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

func TestTransferApprovalReservationMigrationConvertsPendingTransfers(t *testing.T) {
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
	schema := pgx.Identifier{fmt.Sprintf("stocksense_transfer_reservation_%d", time.Now().UnixNano())}.Sanitize()
	if _, err = tx.Exec(ctx, "CREATE SCHEMA "+schema+"; SET LOCAL search_path TO "+schema); err != nil {
		t.Fatal(err)
	}
	for number := 1; number <= 13; number++ {
		body, err := os.ReadFile(filepath.Join("..", "..", "..", "migrations", fmt.Sprintf("%06d", number)+map[int]string{1: "_core", 2: "_auth", 3: "_hardening", 4: "_inventory_counts", 5: "_replenishment", 6: "_transfer_planning", 7: "_transfer_timing", 8: "_product_metadata", 9: "_multistep_approvals", 10: "_approval_policy_lifecycle", 11: "_approval_conditions", 12: "_goods_receipt_items", 13: "_transfer_approvals"}[number]+".up.sql"))
		if err != nil {
			t.Fatal(err)
		}
		if _, err = tx.Exec(ctx, string(body)); err != nil {
			t.Fatalf("migration %d: %v", number, err)
		}
	}

	var org, branchA, branchB, source, destination, productA, productB, policy, pendingA, pendingB, approved string
	if err = tx.QueryRow(ctx, "INSERT INTO organizations(name) VALUES('Reservation Migration') RETURNING id").Scan(&org); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "INSERT INTO users(subject) VALUES('reservation-migration-user')"); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO branches(organization_id,name,code) VALUES($1,'A','A') RETURNING id", org).Scan(&branchA); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO branches(organization_id,name,code) VALUES($1,'B','B') RETURNING id", org).Scan(&branchB); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO locations(organization_id,branch_id,name,kind) VALUES($1,$2,'Source','warehouse') RETURNING id", org, branchA).Scan(&source); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO locations(organization_id,branch_id,name,kind) VALUES($1,$2,'Destination','warehouse') RETURNING id", org, branchB).Scan(&destination); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO products(organization_id,sku,name) VALUES($1,'A','Product A') RETURNING id", org).Scan(&productA); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO products(organization_id,sku,name) VALUES($1,'B','Product B') RETURNING id", org).Scan(&productB); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "INSERT INTO inventory_balances(organization_id,location_id,product_id,on_hand_milli,reserved_milli) VALUES($1,$2,$3,1000,700),($1,$2,$4,1000,400)", org, source, productA, productB); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO approval_policies(organization_id,name,min_amount_minor,approver_role) VALUES($1,'Policy',0,'organization_admin') RETURNING id", org).Scan(&policy); err != nil {
		t.Fatal(err)
	}
	insert := `INSERT INTO transfer_orders(organization_id,source_location_id,destination_location_id,status,approval_policy_id,approval_steps,approval_step_index,approval_expires_at,require_distinct_approvers,approver_role,allow_self_approval,version,approved_version,created_by)
VALUES($1,$2,$3,$4,$5,'[{"approver_role":"organization_admin"}]',1,now()+interval '1 hour',true,'organization_admin',true,4,4,'reservation-migration-user') RETURNING id`
	if err = tx.QueryRow(ctx, insert, org, source, destination, "pending_approval", policy).Scan(&pendingA); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, insert, org, source, destination, "pending_approval", policy).Scan(&pendingB); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, insert, org, source, destination, "approved", policy).Scan(&approved); err != nil {
		t.Fatal(err)
	}
	var replenishment string
	if err = tx.QueryRow(ctx, "INSERT INTO replenishment_tasks(organization_id,source_location_id,destination_location_id,actor) VALUES($1,$2,$3,'reservation-migration-user') RETURNING id", org, source, destination).Scan(&replenishment); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "INSERT INTO transfer_order_items(organization_id,transfer_order_id,product_id,quantity_milli) VALUES($1,$2,$3,200),($1,$4,$3,100),($1,$5,$6,400)", org, pendingA, productA, pendingB, approved, productB); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "INSERT INTO replenishment_items(organization_id,replenishment_id,product_id,quantity_milli) VALUES($1,$2,$3,400)", org, replenishment, productA); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "INSERT INTO approval_decisions(organization_id,transfer_order_id,actor,decision,document_version,step_index,reason) VALUES($1,$2,'reservation-migration-user','approve',4,0,'Preserve history')", org, pendingA); err != nil {
		t.Fatal(err)
	}

	body, err := os.ReadFile(filepath.Join("..", "..", "..", "migrations", "000014_transfer_approval_reservations.up.sql"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, string(body)); err != nil {
		t.Fatal(err)
	}

	var status string
	var version, index int
	var policyID, steps, expiry, role, approvedVersion *string
	var distinct, self bool
	if err = tx.QueryRow(ctx, "SELECT status,version,approval_step_index,approval_policy_id::text,approval_steps::text,approval_expires_at::text,require_distinct_approvers,approver_role,allow_self_approval,approved_version::text FROM transfer_orders WHERE id=$1", pendingA).Scan(&status, &version, &index, &policyID, &steps, &expiry, &distinct, &role, &self, &approvedVersion); err != nil {
		t.Fatal(err)
	}
	if status != "draft" || version != 5 || index != 0 || policyID != nil || steps != nil || expiry != nil || distinct || role != nil || self || approvedVersion != nil {
		t.Fatalf("pending transfer retained approval state: status=%q version=%d index=%d policy=%v steps=%v expiry=%v distinct=%t role=%v self=%t approved=%v", status, version, index, policyID, steps, expiry, distinct, role, self, approvedVersion)
	}
	var decisions, pendingReserved, approvedReserved int64
	if err = tx.QueryRow(ctx, "SELECT count(*) FROM approval_decisions WHERE organization_id=$1 AND transfer_order_id=$2", org, pendingA).Scan(&decisions); err != nil || decisions != 1 {
		t.Fatalf("approval history was not preserved: %d %v", decisions, err)
	}
	if err = tx.QueryRow(ctx, "SELECT reserved_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", org, source, productA).Scan(&pendingReserved); err != nil || pendingReserved != 400 {
		t.Fatalf("pending reservation release did not preserve replenishment hold: %d %v", pendingReserved, err)
	}
	if err = tx.QueryRow(ctx, "SELECT reserved_milli FROM inventory_balances WHERE organization_id=$1 AND location_id=$2 AND product_id=$3", org, source, productB).Scan(&approvedReserved); err != nil || approvedReserved != 400 {
		t.Fatalf("approved reservation changed: %d %v", approvedReserved, err)
	}
	if err = tx.QueryRow(ctx, "SELECT status FROM transfer_orders WHERE id=$1", approved).Scan(&status); err != nil || status != "approved" {
		t.Fatalf("approved transfer changed: %q %v", status, err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO transfer_orders(organization_id,source_location_id,destination_location_id) VALUES($1,$2,$3) RETURNING status", org, source, destination).Scan(&status); err != nil || status != "draft" {
		t.Fatalf("transfer default is not draft: %q %v", status, err)
	}
}

func TestTransferApprovalReservationMigrationRefusesMissingPendingReservation(t *testing.T) {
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
	schema := pgx.Identifier{fmt.Sprintf("stocksense_transfer_reservation_inconsistent_%d", time.Now().UnixNano())}.Sanitize()
	if _, err = tx.Exec(ctx, "CREATE SCHEMA "+schema+"; SET LOCAL search_path TO "+schema); err != nil {
		t.Fatal(err)
	}
	for number := 1; number <= 13; number++ {
		body, err := os.ReadFile(filepath.Join("..", "..", "..", "migrations", fmt.Sprintf("%06d", number)+map[int]string{1: "_core", 2: "_auth", 3: "_hardening", 4: "_inventory_counts", 5: "_replenishment", 6: "_transfer_planning", 7: "_transfer_timing", 8: "_product_metadata", 9: "_multistep_approvals", 10: "_approval_policy_lifecycle", 11: "_approval_conditions", 12: "_goods_receipt_items", 13: "_transfer_approvals"}[number]+".up.sql"))
		if err != nil {
			t.Fatal(err)
		}
		if _, err = tx.Exec(ctx, string(body)); err != nil {
			t.Fatalf("migration %d: %v", number, err)
		}
	}
	var org, branchA, branchB, source, destination, product, pending, approved string
	if err = tx.QueryRow(ctx, "INSERT INTO organizations(name) VALUES('Inconsistent Reservation Migration') RETURNING id").Scan(&org); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO branches(organization_id,name,code) VALUES($1,'A','A') RETURNING id", org).Scan(&branchA); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO branches(organization_id,name,code) VALUES($1,'B','B') RETURNING id", org).Scan(&branchB); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO locations(organization_id,branch_id,name,kind) VALUES($1,$2,'Source','warehouse') RETURNING id", org, branchA).Scan(&source); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO locations(organization_id,branch_id,name,kind) VALUES($1,$2,'Destination','warehouse') RETURNING id", org, branchB).Scan(&destination); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO products(organization_id,sku,name) VALUES($1,'A','Product A') RETURNING id", org).Scan(&product); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "INSERT INTO inventory_balances(organization_id,location_id,product_id,on_hand_milli,reserved_milli) VALUES($1,$2,$3,100,4)", org, source, product); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO transfer_orders(organization_id,source_location_id,destination_location_id,status) VALUES($1,$2,$3,'pending_approval') RETURNING id", org, source, destination).Scan(&pending); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO transfer_orders(organization_id,source_location_id,destination_location_id,status) VALUES($1,$2,$3,'approved') RETURNING id", org, source, destination).Scan(&approved); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "INSERT INTO transfer_order_items(organization_id,transfer_order_id,product_id,quantity_milli) VALUES($1,$2,$3,3),($1,$4,$3,4)", org, pending, product, approved); err != nil {
		t.Fatal(err)
	}
	body, err := os.ReadFile(filepath.Join("..", "..", "..", "migrations", "000014_transfer_approval_reservations.up.sql"))
	if err != nil {
		t.Fatal(err)
	}
	_, err = tx.Exec(ctx, string(body))
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "55000" {
		t.Fatalf("expected inconsistent reservations to fail with SQLSTATE 55000, got %v", err)
	}
}
