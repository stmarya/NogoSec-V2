-- Migration: token tables for password reset & activation
-- Safe to re-run with IF NOT EXISTS guards

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,
  expires_at   TIMESTAMPTZ NOT NULL,
  used_at      TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_prt_user_expires
  ON password_reset_tokens (user_id, expires_at);
CREATE INDEX IF NOT EXISTS ix_prt_used
  ON password_reset_tokens (used_at);

CREATE TABLE IF NOT EXISTS activation_tokens (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,
  expires_at   TIMESTAMPTZ NOT NULL,
  used_at      TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_act_user_expires
  ON activation_tokens (user_id, expires_at);
CREATE INDEX IF NOT EXISTS ix_act_used
  ON activation_tokens (used_at);
