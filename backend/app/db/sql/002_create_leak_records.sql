-- Flexible single-table model + JSONB attributes
-- Notes:
-- - Tidak menyimpan plaintext password. Simpan indikator (password_present) & exposure.
-- - Identity disimpan sbg hash (identity_hash) + tampilan masked (identity_masked).
-- - Kolom string penting dibuat NOT NULL DEFAULT '' agar UNIQUE bisa efektif walau data opsional.

CREATE TABLE IF NOT EXISTS leak_records (
  id               BIGSERIAL PRIMARY KEY,
  resource_kind    TEXT NOT NULL CHECK (resource_kind IN ('web','android','account_pair','source_link','unknown')),
  platform         TEXT NOT NULL CHECK (platform IN ('web','mobile','unknown')) DEFAULT 'unknown',

  domain           TEXT NOT NULL DEFAULT '',      -- e.g. accounts.google.com
  url              TEXT NOT NULL DEFAULT '',      -- optional; default ''
  app_package      TEXT NOT NULL DEFAULT '',      -- for android, e.g. com.pinterest

  identity_type    TEXT NOT NULL DEFAULT 'unknown',  -- 'email' | 'phone' | 'username' | 'unknown'
  identity_masked  TEXT NOT NULL DEFAULT '',         -- redacted display only
  identity_hash    TEXT NOT NULL DEFAULT '',         -- required for dedup; computed di backend (sha256 hex) atau via pgcrypto

  password_present BOOLEAN NOT NULL DEFAULT FALSE,
  password_exposure TEXT NOT NULL DEFAULT 'unknown', -- 'plaintext' | 'hash' | 'unknown'

  confidence       INT NOT NULL DEFAULT 80,
  severity         TEXT NOT NULL DEFAULT 'High',     -- e.g. Low/Medium/High/Critical
  status           TEXT NOT NULL DEFAULT 'New',

  evidence_url     TEXT NOT NULL DEFAULT '',         -- source proof link (t.me, forum, dll)
  source           TEXT NOT NULL DEFAULT 'manual',   -- 'manual', 'csv', 'json', 'provider:name'

  found_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),

  attributes       JSONB NOT NULL DEFAULT '{}'::jsonb -- free-form: { "path":"/", "token_android":"...", "notes":{...} }
);

-- Uniqueness untuk de-dup (kombinasi fleksibel):
-- Gunakan nilai '' untuk yang kosong agar ON CONFLICT bisa bekerja (NULL tidak bisa).
ALTER TABLE leak_records
  ADD CONSTRAINT uq_leak_records_dedup UNIQUE (resource_kind, domain, url, app_package, identity_hash, evidence_url);
