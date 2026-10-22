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

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestCatalogLifecycleDowngradeRefusesTransitionEvidence(t *testing.T) {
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
	schema := fmt.Sprintf("stocksense_catalog_lifecycle_%d", time.Now().UnixNano())
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "SET LOCAL search_path TO "+schema); err != nil {
		t.Fatal(err)
	}
	migrations, err := filepath.Glob("../../../migrations/*.up.sql")
	if err != nil || len(migrations) == 0 {
		t.Fatalf("discover migrations: %v", err)
	}
	for _, migration := range migrations {
		body, readErr := os.ReadFile(migration)
		if readErr != nil {
			t.Fatal(readErr)
		}
		if _, err = tx.Exec(ctx, string(body)); err != nil {
			t.Fatalf("%s: %v", migration, err)
		}
	}
	var organization, product string
	if err = tx.QueryRow(ctx, "INSERT INTO organizations(name) VALUES('Lifecycle rollback') RETURNING id").Scan(&organization); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO products(organization_id,sku,name) VALUES($1,'ROLLBACK','Rollback product') RETURNING id", organization).Scan(&product); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "UPDATE products SET archived_at=now(),lifecycle_version=2 WHERE id=$1", product); err != nil {
		t.Fatal(err)
	}
	down, err := os.ReadFile("../../../migrations/000016_catalog_lifecycle.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "SAVEPOINT lifecycle_downgrade"); err != nil {
		t.Fatal(err)
	}
	_, err = tx.Exec(ctx, string(down))
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "55000" || !strings.Contains(pgErr.Message, "lifecycle evidence") {
		t.Fatalf("catalog lifecycle downgrade did not refuse evidence loss: %v", err)
	}
	if _, err = tx.Exec(ctx, "ROLLBACK TO SAVEPOINT lifecycle_downgrade"); err != nil {
		t.Fatal(err)
	}
	var version int
	if err = tx.QueryRow(ctx, "SELECT lifecycle_version FROM products WHERE id=$1", product).Scan(&version); err != nil || version != 2 {
		t.Fatalf("refused downgrade changed lifecycle state: %d %v", version, err)
	}
}
