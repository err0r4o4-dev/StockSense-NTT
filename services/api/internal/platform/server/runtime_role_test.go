package server

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestStartupRejectsMigrationRoleInEveryEnvironment(t *testing.T) {
	url := os.Getenv("STOCKSENSE_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("isolated privileged STOCKSENSE_TEST_DATABASE_URL required")
	}
	pool, err := pgxpool.New(context.Background(), url)
	if err != nil {
		t.Fatal("cannot construct isolated pool")
	}
	defer pool.Close()
	for _, environment := range []string{"", "development", "test", "production"} {
		t.Run(environment, func(t *testing.T) {
			_, err := New(pool, Config{Environment: environment, Origin: "https://app.example", Issuer: "https://issuer.example", CognitoDomain: "https://login.example"})
			if err == nil || !strings.Contains(err.Error(), "runtime database role") {
				t.Fatalf("migration owner was not rejected by runtime validation: %v", err)
			}
		})
	}
}

func TestRuntimeValidationRejectsPrivilegeEscalationPaths(t *testing.T) {
	url := os.Getenv("STOCKSENSE_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("isolated privileged STOCKSENSE_TEST_DATABASE_URL required")
	}
	ctx := context.Background()
	admin, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal("cannot construct isolated pool")
	}
	defer admin.Close()
	role := fmt.Sprintf("runtime_guard_%d", time.Now().UnixNano())
	// Unique disposable test credentials, never real configuration.
	password := role + "_isolated_only"
	if _, err = admin.Exec(ctx, "CREATE ROLE "+role+" LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS PASSWORD '"+password+"'"); err != nil {
		t.Fatal(err)
	}
	defer func() {
		if _, err := admin.Exec(ctx, "DROP OWNED BY "+role+"; DROP ROLE "+role); err != nil {
			t.Error(err)
		}
	}()
	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal("invalid isolated configuration")
	}
	config.ConnConfig.User, config.ConnConfig.Password = role, password
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal("cannot construct restricted login pool")
	}
	defer pool.Close()
	if err := ValidateRuntimeRole(ctx, pool); err != nil {
		t.Fatalf("restricted non-owner login rejected: %v", err)
	}
	for _, privilege := range []string{"BYPASSRLS", "CREATEROLE", "CREATEDB", "SUPERUSER"} {
		if _, err := admin.Exec(ctx, "ALTER ROLE "+role+" "+privilege); err != nil {
			t.Fatal(err)
		}
		if err := ValidateRuntimeRole(ctx, pool); err == nil {
			t.Errorf("accepted %s", privilege)
		}
		if _, err := admin.Exec(ctx, "ALTER ROLE "+role+" NO"+privilege); err != nil {
			t.Fatal(err)
		}
	}
	var owner string
	if err := admin.QueryRow(ctx, "SELECT current_user").Scan(&owner); err != nil {
		t.Fatal(err)
	}
	// NOINHERIT still permits SET ROLE and must not hide owner membership.
	if _, err := admin.Exec(ctx, "GRANT "+pgx.Identifier{owner}.Sanitize()+" TO "+role); err != nil {
		t.Fatal(err)
	}
	if err := ValidateRuntimeRole(ctx, pool); err == nil {
		t.Error("accepted NOINHERIT privileged membership")
	}
}
