package database

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestForcedTenantRLSBlocksNonOwnerUnscopedAndCrossTenantAccess(t *testing.T) {
	databaseURL := os.Getenv("STOCKSENSE_TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("STOCKSENSE_TEST_DATABASE_URL is required for privileged PostgreSQL RLS regression")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	role := fmt.Sprintf("stocksense_rls_test_%d", time.Now().UnixNano())
	if _, err = pool.Exec(ctx, "CREATE ROLE "+role+" NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := pool.Exec(ctx, "DROP OWNED BY "+role); err != nil {
			t.Errorf("drop disposable role ownership: %v", err)
		}
		if _, err := pool.Exec(ctx, "DROP ROLE "+role); err != nil {
			t.Errorf("drop disposable role: %v", err)
		}
	})
	if _, err = pool.Exec(ctx, "GRANT "+role+" TO CURRENT_USER"); err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, "GRANT SELECT, INSERT, UPDATE ON branches TO "+role); err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, "GRANT SELECT, INSERT ON users TO "+role); err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, "GRANT SELECT, INSERT, UPDATE ON stock_counts, stock_count_items TO "+role); err != nil {
		t.Fatal(err)
	}

	var superuser, bypass bool
	if err = pool.QueryRow(ctx, "SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=$1", role).Scan(&superuser, &bypass); err != nil {
		t.Fatal(err)
	}
	if superuser || bypass {
		t.Fatal("test role must be a non-superuser without BYPASSRLS")
	}
	withRoleTransaction(t, ctx, pool, role, "", func(tx pgx.Tx) {
		subject := "runtime-upsert-" + role
		if _, err := tx.Exec(ctx, "INSERT INTO users(subject) VALUES($1) ON CONFLICT DO NOTHING", subject); err != nil {
			t.Fatalf("runtime user bootstrap insert: %v", err)
		}
		if _, err := tx.Exec(ctx, "INSERT INTO users(subject) VALUES($1) ON CONFLICT DO NOTHING", subject); err != nil {
			t.Fatalf("runtime user bootstrap conflict path: %v", err)
		}
	})

	organizationA := createRLSFixtureOrganization(t, ctx, pool, "rls-a")
	organizationB := createRLSFixtureOrganization(t, ctx, pool, "rls-b")
	branchA := createRLSFixtureBranch(t, ctx, pool, organizationA, "A")
	branchB := createRLSFixtureBranch(t, ctx, pool, organizationB, "B")
	actor := "rls-count-actor-" + role
	createRLSFixtureUser(t, ctx, pool, actor)
	countA := createRLSFixtureCount(t, ctx, pool, organizationA, branchA, actor, "A")
	countB := createRLSFixtureCount(t, ctx, pool, organizationB, branchB, actor, "B")
	ownerTable := createOwnerRLSFixtureTable(t, ctx, pool, role, organizationA, organizationB)
	t.Cleanup(func() {
		deleteRLSFixtureOrganization(ctx, pool, organizationA)
		deleteRLSFixtureOrganization(ctx, pool, organizationB)
	})

	withRoleTransaction(t, ctx, pool, role, "", func(tx pgx.Tx) {
		var count int
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM branches").Scan(&count); err != nil {
			t.Fatal(err)
		}
		if count != 0 {
			t.Fatalf("unscoped tenant query returned %d branch rows", count)
		}
	})
	withRoleTransaction(t, ctx, pool, role, organizationA, func(tx pgx.Tx) {
		var count int
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM branches").Scan(&count); err != nil {
			t.Fatal(err)
		}
		if count != 1 {
			t.Fatalf("tenant scope returned %d branch rows, want 1", count)
		}
		command, err := tx.Exec(ctx, "UPDATE branches SET name='cross-tenant-write' WHERE id=$1", branchB)
		if err != nil {
			t.Fatal(err)
		}
		if command.RowsAffected() != 0 {
			t.Fatal("cross-tenant update affected a row")
		}
		command, err = tx.Exec(ctx, "UPDATE branches SET name='tenant-a-write' WHERE id=$1", branchA)
		if err != nil || command.RowsAffected() != 1 {
			t.Fatalf("same-tenant update failed: rows=%d err=%v", command.RowsAffected(), err)
		}
	})
	withRoleTransaction(t, ctx, pool, role, "", func(tx pgx.Tx) {
		for _, table := range []string{"stock_counts", "stock_count_items"} {
			var count int
			if err := tx.QueryRow(ctx, "SELECT count(*) FROM "+table).Scan(&count); err != nil {
				t.Fatal(err)
			}
			if count != 0 {
				t.Fatalf("unscoped %s query returned %d rows", table, count)
			}
		}
	})
	withRoleTransaction(t, ctx, pool, role, organizationA, func(tx pgx.Tx) {
		for _, table := range []string{"stock_counts", "stock_count_items"} {
			var count int
			if err := tx.QueryRow(ctx, "SELECT count(*) FROM "+table).Scan(&count); err != nil {
				t.Fatal(err)
			}
			if count != 1 {
				t.Fatalf("tenant %s query returned %d rows, want 1", table, count)
			}
		}
		command, err := tx.Exec(ctx, "UPDATE stock_counts SET reason='cross-tenant-write' WHERE id=$1", countB.id)
		if err != nil || command.RowsAffected() != 0 {
			t.Fatalf("cross-tenant count update: rows=%d err=%v", command.RowsAffected(), err)
		}
		command, err = tx.Exec(ctx, "UPDATE stock_counts SET reason='tenant-a-write' WHERE id=$1", countA.id)
		if err != nil || command.RowsAffected() != 1 {
			t.Fatalf("same-tenant count update failed: rows=%d err=%v", command.RowsAffected(), err)
		}
		_, err = tx.Exec(ctx, "INSERT INTO stock_counts(organization_id,location_id,actor,reason) VALUES($1,$2,$3,'cross-tenant-insert')", organizationB, countB.location, actor)
		if err == nil {
			t.Fatal("cross-tenant count insert succeeded")
		}
	})
	withRoleTransaction(t, ctx, pool, role, organizationA, func(tx pgx.Tx) {
		_, err := tx.Exec(ctx, "INSERT INTO branches(organization_id,name,code) VALUES($1,'cross-tenant-insert','cross')", organizationB)
		if err == nil {
			t.Fatal("cross-tenant insert succeeded")
		}
	})
	withRoleTransaction(t, ctx, pool, role, "", func(tx pgx.Tx) {
		var count int
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM "+ownerTable).Scan(&count); err != nil {
			t.Fatal(err)
		}
		if count != 0 {
			t.Fatalf("forced RLS table owner read %d unscoped rows", count)
		}
	})
	withRoleTransaction(t, ctx, pool, role, organizationA, func(tx pgx.Tx) {
		var count int
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM "+ownerTable).Scan(&count); err != nil {
			t.Fatal(err)
		}
		if count != 1 {
			t.Fatalf("forced RLS table owner read %d tenant rows, want 1", count)
		}
	})
}

func withRoleTransaction(t *testing.T, ctx context.Context, pool *pgxpool.Pool, role, organization string, check func(pgx.Tx)) {
	t.Helper()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "SET LOCAL ROLE "+role); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "SELECT set_config('app.organization_id',$1,true)", organization); err != nil {
		t.Fatal(err)
	}
	check(tx)
}

func createRLSFixtureOrganization(t *testing.T, ctx context.Context, pool *pgxpool.Pool, suffix string) string {
	t.Helper()
	var organization string
	if err := pool.QueryRow(ctx, "INSERT INTO organizations(name) VALUES($1) RETURNING id", "RLS fixture "+suffix).Scan(&organization); err != nil {
		t.Fatal(err)
	}
	return organization
}

func createRLSFixtureBranch(t *testing.T, ctx context.Context, pool *pgxpool.Pool, organization, code string) string {
	t.Helper()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "SELECT set_config('app.organization_id',$1,true)", organization); err != nil {
		t.Fatal(err)
	}
	var branch string
	if err = tx.QueryRow(ctx, "INSERT INTO branches(organization_id,name,code) VALUES($1,$2,$3) RETURNING id", organization, "RLS branch "+code, "RLS-"+code).Scan(&branch); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	return branch
}

func createRLSFixtureUser(t *testing.T, ctx context.Context, pool *pgxpool.Pool, subject string) {
	t.Helper()
	if _, err := pool.Exec(ctx, "INSERT INTO users(subject) VALUES($1)", subject); err != nil {
		t.Fatal(err)
	}
}

type rlsCountFixture struct {
	id, location string
}

func createRLSFixtureCount(t *testing.T, ctx context.Context, pool *pgxpool.Pool, organization, branch, actor, code string) rlsCountFixture {
	t.Helper()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "SELECT set_config('app.organization_id',$1,true)", organization); err != nil {
		t.Fatal(err)
	}
	var location, product, count string
	if err = tx.QueryRow(ctx, "INSERT INTO locations(organization_id,branch_id,name,kind) VALUES($1,$2,$3,'shelf') RETURNING id", organization, branch, "RLS count location "+code).Scan(&location); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO products(organization_id,sku,name) VALUES($1,$2,$3) RETURNING id", organization, "RLS-COUNT-"+code, "RLS count product "+code).Scan(&product); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, "INSERT INTO stock_counts(organization_id,location_id,actor,reason) VALUES($1,$2,$3,'RLS count fixture') RETURNING id", organization, location, actor).Scan(&count); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "INSERT INTO stock_count_items(organization_id,stock_count_id,product_id,counted_milli,expected_on_hand_milli,expected_reserved_milli,balance_updated_at) VALUES($1,$2,$3,0,0,0,now())", organization, count, product); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	return rlsCountFixture{id: count, location: location}
}

func createOwnerRLSFixtureTable(t *testing.T, ctx context.Context, pool *pgxpool.Pool, role, organizationA, organizationB string) string {
	t.Helper()
	table := fmt.Sprintf("stocksense_rls_owner_%d", time.Now().UnixNano())
	policy := table + "_tenant"
	if _, err := pool.Exec(ctx, "CREATE TABLE "+table+" (organization_id uuid NOT NULL, value text NOT NULL)"); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, "ALTER TABLE "+table+" ENABLE ROW LEVEL SECURITY"); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, "CREATE POLICY "+policy+" ON "+table+" USING (organization_id = nullif(current_setting('app.organization_id',true),'')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.organization_id',true),'')::uuid)"); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, "INSERT INTO "+table+"(organization_id,value) VALUES($1,'a'),($2,'b')", organizationA, organizationB); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, "ALTER TABLE "+table+" FORCE ROW LEVEL SECURITY"); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, "ALTER TABLE "+table+" OWNER TO "+role); err != nil {
		t.Fatal(err)
	}
	return table
}

func deleteRLSFixtureOrganization(ctx context.Context, pool *pgxpool.Pool, organization string) {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "SELECT set_config('app.organization_id',$1,true)", organization); err != nil {
		return
	}
	if _, err = tx.Exec(ctx, "DELETE FROM stock_count_items WHERE organization_id=$1", organization); err != nil {
		return
	}
	if _, err = tx.Exec(ctx, "DELETE FROM stock_counts WHERE organization_id=$1", organization); err != nil {
		return
	}
	if _, err = tx.Exec(ctx, "DELETE FROM locations WHERE organization_id=$1", organization); err != nil {
		return
	}
	if _, err = tx.Exec(ctx, "DELETE FROM products WHERE organization_id=$1", organization); err != nil {
		return
	}
	if _, err = tx.Exec(ctx, "DELETE FROM branches WHERE organization_id=$1", organization); err != nil {
		return
	}
	if _, err = tx.Exec(ctx, "DELETE FROM organizations WHERE id=$1", organization); err != nil {
		return
	}
	_ = tx.Commit(ctx)
}
