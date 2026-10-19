package auth

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// PostgresSessionStore stores opaque BFF sessions. It hashes session IDs and
// encrypts access and refresh tokens before they leave process memory.
type PostgresSessionStore struct {
	pool *pgxpool.Pool
	gcm  cipher.AEAD
}

func NewPostgresSessionStore(pool *pgxpool.Pool, sessionSecret []byte) (*PostgresSessionStore, error) {
	if pool == nil {
		return nil, errors.New("auth: PostgreSQL pool is required")
	}
	if len(sessionSecret) < 32 {
		return nil, errors.New("auth: session secret must be at least 32 bytes")
	}
	key := sha256.Sum256(append([]byte("stocksense/auth/session-encryption/v1"), sessionSecret...))
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return nil, fmt.Errorf("auth: AES cipher: %w", err)
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, fmt.Errorf("auth: AES-GCM: %w", err)
	}
	return &PostgresSessionStore{pool: pool, gcm: gcm}, nil
}

func (s *PostgresSessionStore) Create(ctx context.Context, session Session) error {
	if session.ID == "" || session.Subject == "" || session.ExpiresAt.IsZero() || !session.ExpiresAt.After(time.Now()) {
		return errors.New("auth: invalid session")
	}
	accessToken, err := s.encrypt([]byte(session.Subject), session.AccessToken)
	if err != nil {
		return err
	}
	refreshToken, err := s.encrypt([]byte(session.Subject), session.RefreshToken)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `INSERT INTO auth_sessions (session_id_hash, subject, access_token_ciphertext, refresh_token_ciphertext, access_expires_at, expires_at)
		VALUES ($1, $2, $3, $4, $5, $6)`, sessionIDHash(session.ID), session.Subject, accessToken, refreshToken, session.AccessExpiresAt, session.ExpiresAt)
	return err
}

func (s *PostgresSessionStore) Get(ctx context.Context, id string) (Session, bool, error) {
	var session Session
	var accessToken, refreshToken []byte
	err := s.pool.QueryRow(ctx, `SELECT subject, access_token_ciphertext, refresh_token_ciphertext, access_expires_at, expires_at
		FROM auth_sessions WHERE session_id_hash = $1 AND revoked_at IS NULL AND expires_at > now()`, sessionIDHash(id)).Scan(&session.Subject, &accessToken, &refreshToken, &session.AccessExpiresAt, &session.ExpiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Session{}, false, nil
	}
	if err != nil {
		return Session{}, false, err
	}
	var decryptErr error
	session.AccessToken, decryptErr = s.decrypt([]byte(session.Subject), accessToken)
	if decryptErr != nil {
		return Session{}, false, decryptErr
	}
	session.RefreshToken, decryptErr = s.decrypt([]byte(session.Subject), refreshToken)
	if decryptErr != nil {
		return Session{}, false, decryptErr
	}
	session.ID = id
	return session, true, nil
}

func (s *PostgresSessionStore) Update(ctx context.Context, session Session) error {
	if session.ID == "" || session.Subject == "" {
		return errors.New("auth: invalid session")
	}
	accessToken, err := s.encrypt([]byte(session.Subject), session.AccessToken)
	if err != nil {
		return err
	}
	refreshToken, err := s.encrypt([]byte(session.Subject), session.RefreshToken)
	if err != nil {
		return err
	}
	command, err := s.pool.Exec(ctx, `UPDATE auth_sessions SET access_token_ciphertext = $2, refresh_token_ciphertext = $3, access_expires_at = $4
		WHERE session_id_hash = $1 AND subject = $5 AND revoked_at IS NULL AND expires_at > now()`, sessionIDHash(session.ID), accessToken, refreshToken, session.AccessExpiresAt, session.Subject)
	if err != nil {
		return err
	}
	if command.RowsAffected() != 1 {
		return errors.New("auth: session not found or revoked")
	}
	return nil
}

func (s *PostgresSessionStore) Delete(ctx context.Context, id string) error {
	_, err := s.pool.Exec(ctx, `UPDATE auth_sessions SET revoked_at = now() WHERE session_id_hash = $1 AND revoked_at IS NULL`, sessionIDHash(id))
	return err
}

func (s *PostgresSessionStore) encrypt(aad []byte, value string) ([]byte, error) {
	nonce := make([]byte, s.gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	return s.gcm.Seal(nonce, nonce, []byte(value), aad), nil
}

func (s *PostgresSessionStore) decrypt(aad, value []byte) (string, error) {
	if len(value) < s.gcm.NonceSize() {
		return "", errors.New("auth: malformed encrypted session token")
	}
	plain, err := s.gcm.Open(nil, value[:s.gcm.NonceSize()], value[s.gcm.NonceSize():], aad)
	if err != nil {
		return "", errors.New("auth: could not decrypt session token")
	}
	return string(plain), nil
}

func sessionIDHash(id string) []byte { hash := sha256.Sum256([]byte(id)); return hash[:] }
