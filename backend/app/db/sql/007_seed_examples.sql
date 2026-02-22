-- Contoh insert aman (hash identity dihitung di SQL hanya untuk contoh/dev)
-- Di produksi: hitung hash di backend dan pass ke function sebagai p_identity_hash.

-- Helper hash (DEV ONLY — gunakan salt dev tetap untuk deterministik)
-- sha256_hex('value||salt')
WITH params AS (
  SELECT
    'web'::TEXT               AS resource_kind,
    'web'::TEXT               AS platform,
    'accounts.google.com'::TEXT AS domain,
    'https://accounts.google.com/'::TEXT AS url,
    ''::TEXT                  AS app_package,
    'email'::TEXT             AS identity_type,
    'j***@gmail.com'::TEXT    AS identity_masked,
    encode(digest('jaxontnaroznowski@gmail.com' || 'devsalt','sha256'),'hex') AS identity_hash,
    TRUE                      AS password_present,
    'plaintext'::TEXT         AS password_exposure,
    85                        AS confidence,
    'High'::TEXT              AS severity,
    'New'::TEXT               AS status,
    ''::TEXT                  AS evidence_url,
    'manual'::TEXT            AS source,
    now()::timestamptz        AS found_at,
    jsonb_build_object('path','/') AS attributes
)
SELECT * FROM leak_records_upsert(
  (SELECT resource_kind FROM params),
  (SELECT platform FROM params),
  (SELECT domain FROM params),
  (SELECT url FROM params),
  (SELECT app_package FROM params),
  (SELECT identity_type FROM params),
  (SELECT identity_masked FROM params),
  (SELECT identity_hash FROM params),
  (SELECT password_present FROM params),
  (SELECT password_exposure FROM params),
  (SELECT confidence FROM params),
  (SELECT severity FROM params),
  (SELECT status FROM params),
  (SELECT evidence_url FROM params),
  (SELECT source FROM params),
  (SELECT found_at FROM params),
  (SELECT attributes FROM params)
);

-- Contoh android/token
WITH params AS (
  SELECT
    'android'::TEXT             AS resource_kind,
    'mobile'::TEXT              AS platform,
    ''::TEXT                    AS domain,
    ''::TEXT                    AS url,
    'com.pinterest'::TEXT       AS app_package,
    'email'::TEXT               AS identity_type,
    'n***@gmail.com'::TEXT      AS identity_masked,
    encode(digest('noura.27.may@gmail.com' || 'devsalt','sha256'),'hex') AS identity_hash,
    TRUE                        AS password_present,
    'plaintext'::TEXT           AS password_exposure,
    85                          AS confidence,
    'High'::TEXT                AS severity,
    'New'::TEXT                 AS status,
    ''::TEXT                    AS evidence_url,
    'manual'::TEXT              AS source,
    now()::timestamptz          AS found_at,
    jsonb_build_object('token_android','kCyQ...','path','/') AS attributes
)
SELECT * FROM leak_records_upsert(
  (SELECT resource_kind FROM params),
  (SELECT platform FROM params),
  (SELECT domain FROM params),
  (SELECT url FROM params),
  (SELECT app_package FROM params),
  (SELECT identity_type FROM params),
  (SELECT identity_masked FROM params),
  (SELECT identity_hash FROM params),
  (SELECT password_present FROM params),
  (SELECT password_exposure FROM params),
  (SELECT confidence FROM params),
  (SELECT severity FROM params),
  (SELECT status FROM params),
  (SELECT evidence_url FROM params),
  (SELECT source FROM params),
  (SELECT found_at FROM params),
  (SELECT attributes FROM params)
);
