package auth

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestPostgresSessionStoreEncryptsTokensExpiresAndRevokes(t *testing.T) {
	databaseURL := os.Getenv("STOCKSENSE_TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("STOCKSENSE_TEST_DATABASE_URL is not configured")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	runAuthMigration(t, ctx, pool)
	store, err := NewPostgresSessionStore(pool, []byte(strings.Repeat("k", 32)))
	if err != nil {
		t.Fatal(err)
	}
	const subject = "auth-postgres-store-test"
	if _, err = pool.Exec(ctx, "DELETE FROM auth_sessions WHERE subject = $1", subject); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(ctx, "DELETE FROM auth_sessions WHERE subject = $1", subject) })
	session := Session{ID: "opaque-test-session", Subject: subject, AccessToken: "access-token-secret", RefreshToken: "refresh-token-secret", AccessExpiresAt: time.Now().Add(time.Minute), ExpiresAt: time.Now().Add(time.Hour)}
	if err := store.Create(ctx, session); err != nil {
		t.Fatal(err)
	}
	var storedID, storedAccess, storedRefresh []byte
	if err := pool.QueryRow(ctx, "SELECT session_id_hash, access_token_ciphertext, refresh_token_ciphertext FROM auth_sessions WHERE subject = $1", subject).Scan(&storedID, &storedAccess, &storedRefresh); err != nil {
		t.Fatal(err)
	}
	if string(storedID) == session.ID || strings.Contains(string(storedAccess), session.AccessToken) || strings.Contains(string(storedRefresh), session.RefreshToken) {
		t.Fatal("session identifiers or tokens were stored in plaintext")
	}
	got, ok, err := store.Get(ctx, session.ID)
	if err != nil || !ok || got.AccessToken != session.AccessToken || got.RefreshToken != session.RefreshToken {
		t.Fatalf("Get() = %#v, %v, %v", got, ok, err)
	}
	if err := store.Delete(ctx, session.ID); err != nil {
		t.Fatal(err)
	}
	if _, ok, err := store.Get(ctx, session.ID); err != nil || ok {
		t.Fatalf("revoked session returned: ok=%v err=%v", ok, err)
	}
	if err := store.Create(ctx, Session{ID: "expired-test-session", Subject: subject, AccessToken: "expired", AccessExpiresAt: time.Now().Add(time.Minute), ExpiresAt: time.Now().Add(time.Hour)}); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, "UPDATE auth_sessions SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 second' WHERE subject = $1 AND session_id_hash = $2", subject, sessionIDHash("expired-test-session")); err != nil {
		t.Fatal(err)
	}
	if _, ok, err := store.Get(ctx, "expired-test-session"); err != nil || ok {
		t.Fatalf("expired session returned: ok=%v err=%v", ok, err)
	}
}

func runAuthMigration(t *testing.T, ctx context.Context, pool *pgxpool.Pool) {
	t.Helper()
	migration, err := os.ReadFile(filepath.Join("..", "..", "..", "migrations", "000002_auth.up.sql"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, string(migration)); err != nil {
		t.Fatal(err)
	}
}
