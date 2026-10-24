package server

import (
	"context"
	_ "embed"
	"errors"

	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed runtime_role.sql
var runtimeRoleQuery string

func ValidateRuntimeRole(ctx context.Context, pool *pgxpool.Pool) error {
	if pool == nil {
		return errors.New("database is required")
	}
	var unsafe bool
	if err := pool.QueryRow(ctx, runtimeRoleQuery).Scan(&unsafe); err != nil {
		// Do not expose connection strings/credentials in startup errors.
		return errors.New("runtime database role validation failed")
	}
	if unsafe {
		return errors.New("runtime database role must be restricted: no superuser, BYPASSRLS, ownership, schema CREATE or membership in privileged roles; use separate migration credentials")
	}
	return nil
}
