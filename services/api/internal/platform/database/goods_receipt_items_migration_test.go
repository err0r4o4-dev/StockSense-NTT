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

func TestGoodsReceiptItemsDowngradeGuard(t *testing.T) {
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
	schema := pgx.Identifier{fmt.Sprintf("stocksense_receipt_rollback_%d", time.Now().UnixNano())}.Sanitize()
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

	var orgId, docId, receiptId, prodId string
	if err = tx.QueryRow(ctx, "INSERT INTO organizations(name) VALUES('Receipt Guard Org') RETURNING id").Scan(&orgId); err != nil {
		t.Fatal(err)
	}
	_, _ = tx.Exec(ctx, "INSERT INTO users(subject) VALUES('receipt-tester') ON CONFLICT DO NOTHING")
	if err = tx.QueryRow(ctx, "INSERT INTO products(organization_id,name,sku) VALUES($1,'Widget','WDG-1') RETURNING id", orgId).Scan(&prodId); err != nil {
		t.Fatal(err)
	}
	docId = prodId // use valid uuid as document_id
	if err = tx.QueryRow(ctx, "INSERT INTO goods_receipts(organization_id,document_id,document_type,items,actor) VALUES($1,$2,'purchase','[]'::jsonb,'receipt-tester') RETURNING id", orgId, docId).Scan(&receiptId); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "INSERT INTO goods_receipt_items(organization_id,goods_receipt_id,product_id,accepted_milli,rejected_milli,rejection_reason) VALUES($1,$2,$3,1000,500,'Damaged packaging')", orgId, receiptId, prodId); err != nil {
		t.Fatal(err)
	}

	downBody, err := os.ReadFile(filepath.Join("..", "..", "..", "migrations", "000012_goods_receipt_items.down.sql"))
	if err != nil {
		t.Fatal(err)
	}
	_, err = tx.Exec(ctx, string(downBody))
	if err == nil {
		t.Fatal("expected downgrade to fail when goods_receipt_items contains records")
	}
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "55000" {
		t.Fatalf("expected SQLSTATE 55000, got %v", err)
	}
}
