CREATE TABLE IF NOT EXISTS auth_sessions (
 session_id_hash bytea PRIMARY KEY CHECK(octet_length(session_id_hash) = 32),
 subject text NOT NULL,
 access_token_ciphertext bytea NOT NULL,
 refresh_token_ciphertext bytea NOT NULL,
 access_expires_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS auth_sessions_expiry ON auth_sessions(expires_at) WHERE revoked_at IS NULL;
