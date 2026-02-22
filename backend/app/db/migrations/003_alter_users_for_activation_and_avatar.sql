-- Migration: add avatar_url & switch default is_active to false for new users

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS avatar_url TEXT;

-- Change default for future inserts only (existing rows unaffected)
ALTER TABLE users
  ALTER COLUMN is_active SET DEFAULT FALSE;
