-- View untuk API publik (hanya masked identity, tanpa plaintext)
-- Catatan: Table leak_records TIDAK menyimpan plaintext identity/password, jadi view aman secara default.

CREATE OR REPLACE VIEW leak_records_public AS
SELECT
  id,
  resource_kind,
  platform,
  domain,
  url,
  app_package,
  identity_type,
  identity_masked,      -- tampilkan masked yg sudah disimpan
  password_present,
  password_exposure,
  confidence,
  severity,
  status,
  evidence_url,
  source,
  found_at,
  created_at,
  updated_at,
  attributes
FROM leak_records;
