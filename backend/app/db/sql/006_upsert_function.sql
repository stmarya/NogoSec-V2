-- Upsert helper (untuk manual import / provider ingestor)
-- Backend cukup panggil function ini per-record untuk dedup otomatis.

CREATE OR REPLACE FUNCTION leak_records_upsert(
  p_resource_kind   TEXT,
  p_platform        TEXT,
  p_domain          TEXT,
  p_url             TEXT,
  p_app_package     TEXT,
  p_identity_type   TEXT,
  p_identity_masked TEXT,
  p_identity_hash   TEXT,
  p_password_present BOOLEAN,
  p_password_exposure TEXT,
  p_confidence      INT,
  p_severity        TEXT,
  p_status          TEXT,
  p_evidence_url    TEXT,
  p_source          TEXT,
  p_found_at        TIMESTAMPTZ,
  p_attributes      JSONB
)
RETURNS leak_records
LANGUAGE plpgsql
AS $$
DECLARE
  v_row leak_records;
BEGIN
  INSERT INTO leak_records (
    resource_kind, platform, domain, url, app_package,
    identity_type, identity_masked, identity_hash,
    password_present, password_exposure,
    confidence, severity, status,
    evidence_url, source, found_at, attributes
  )
  VALUES (
    COALESCE(p_resource_kind, 'unknown'),
    COALESCE(p_platform, 'unknown'),
    COALESCE(p_domain, ''),
    COALESCE(p_url, ''),
    COALESCE(p_app_package, ''),
    COALESCE(p_identity_type, 'unknown'),
    COALESCE(p_identity_masked, ''),
    COALESCE(p_identity_hash, ''),
    COALESCE(p_password_present, FALSE),
    COALESCE(p_password_exposure, 'unknown'),
    COALESCE(p_confidence, 80),
    COALESCE(p_severity, 'High'),
    COALESCE(p_status, 'New'),
    COALESCE(p_evidence_url, ''),
    COALESCE(p_source, 'manual'),
    COALESCE(p_found_at, now()),
    COALESCE(p_attributes, '{}'::jsonb)
  )
  ON CONFLICT (resource_kind, domain, url, app_package, identity_hash, evidence_url)
  DO UPDATE SET
    confidence   = EXCLUDED.confidence,
    severity     = EXCLUDED.severity,
    status       = EXCLUDED.status,
    found_at     = EXCLUDED.found_at,
    attributes   = leak_records.attributes || EXCLUDED.attributes, -- merge
    updated_at   = now()
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;
