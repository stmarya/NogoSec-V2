-- =============================================================
-- sql/002_import_from_staging_v2.sql — FULL FINAL VERSION
-- Perbaikan: parsing tanggal robust (Indonesia/English), aman dari error
--  - Menghapus nama hari lokal (Senin, Selasa, Rabu, Kamis, Jumat, Sabtu, Minggu)
--  - Mapping bulan Indonesia → English (Januari→Jan, dst)
--  - Mencoba beberapa format tanggal secara bertahap (tanpa meledak)
--  - Tetap gunakan enum & tabel dari 001_reports_init.sql
-- =============================================================

-- Pastikan UUID function tersedia
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Helper: normalisasi & parse timestamp (aman, return NULL kalau gagal)
CREATE OR REPLACE FUNCTION public.util_parse_ts(p_text text)
RETURNS timestamptz
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  s text;
  r timestamptz;
BEGIN
  IF p_text IS NULL OR btrim(p_text) = '' THEN
    RETURN NULL;
  END IF;

  s := btrim(p_text);
  -- hapus nama hari di depan: "Jumat, 28 ..." / "Friday, 28 ..."
  s := regexp_replace(s, '^\s*[A-Za-zÀ-ÿ]+,\s*', '', 'g');
  -- hapus WIB/WITA/WIT di ujung jika ada
  s := regexp_replace(s, '\s+(WIB|WITA|WIT)\s*$', '', 'i');
  -- ganti bulan Indonesia → English short
  s := regexp_replace(s, '(?i)\bJanuari\b', 'Jan', 'g');
  s := regexp_replace(s, '(?i)\bFebruari\b', 'Feb', 'g');
  s := regexp_replace(s, '(?i)\bMaret\b',    'Mar', 'g');
  s := regexp_replace(s, '(?i)\bApril\b',    'Apr', 'g');
  s := regexp_replace(s, '(?i)\bMei\b',      'May', 'g');
  s := regexp_replace(s, '(?i)\bJuni\b',     'Jun', 'g');
  s := regexp_replace(s, '(?i)\bJuli\b',     'Jul', 'g');
  s := regexp_replace(s, '(?i)\bAgustus\b',  'Aug', 'g');
  s := regexp_replace(s, '(?i)\bSeptember\b','Sep', 'g');
  s := regexp_replace(s, '(?i)\bOktober\b',  'Oct', 'g');
  -- handle dua ejaan
  s := regexp_replace(s, '(?i)\bNopember\b', 'Nov', 'g');
  s := regexp_replace(s, '(?i)\bNovember\b', 'Nov', 'g');
  s := regexp_replace(s, '(?i)\bDesember\b', 'Dec', 'g');

  -- rapikan pemisah: ganti 'T' jadi spasi, hilangkan titik setelah bulan
  s := replace(s, 'T', ' ');
  s := replace(s, '.', '');

  -- 1) coba cast langsung (ISO, dlsb)
  BEGIN r := s::timestamptz; IF r IS NOT NULL THEN RETURN r; END IF; EXCEPTION WHEN OTHERS THEN NULL; END;
  -- 2) YYYY-MM-DD HH24:MI:SS
  BEGIN r := to_timestamp(s, 'YYYY-MM-DD HH24:MI:SS')::timestamptz; RETURN r; EXCEPTION WHEN OTHERS THEN NULL; END;
  -- 3) DD Mon YYYY HH24:MI:SS
  BEGIN r := to_timestamp(s, 'DD Mon YYYY HH24:MI:SS')::timestamptz; RETURN r; EXCEPTION WHEN OTHERS THEN NULL; END;
  -- 4) Mon DD YYYY HH24:MI:SS
  BEGIN r := to_timestamp(s, 'Mon DD YYYY HH24:MI:SS')::timestamptz; RETURN r; EXCEPTION WHEN OTHERS THEN NULL; END;
  -- 5) DD/MM/YYYY HH24:MI:SS
  BEGIN r := to_timestamp(s, 'DD/MM/YYYY HH24:MI:SS')::timestamptz; RETURN r; EXCEPTION WHEN OTHERS THEN NULL; END;
  -- 6) YYYY/MM/DD HH24:MI:SS
  BEGIN r := to_timestamp(s, 'YYYY/MM/DD HH24:MI:SS')::timestamptz; RETURN r; EXCEPTION WHEN OTHERS THEN NULL; END;
  -- 7) 12 jam dengan AM/PM
  BEGIN r := to_timestamp(s, 'DD Mon YYYY HH12:MI:SS AM')::timestamptz; RETURN r; EXCEPTION WHEN OTHERS THEN NULL; END;

  RETURN NULL;
END;
$$;

-- (opsional) unique key untuk dedupe
ALTER TABLE public.report ADD CONSTRAINT IF NOT EXISTS uq_report_dedupe UNIQUE (dedupe_key);

-- =============== STAGING (jika belum ada) ===============
CREATE TABLE IF NOT EXISTS public.report_staging (
  timestamp_text        text,
  email_address         text,
  client                text,
  ip                    text,
  categories            text,
  reportdate            text,
  status                text,
  provider              text,
  country               text,
  hash_file             text,
  file_name             text,
  url                   text,
  comment               text,
  pemindaian            text,
  total_aktivitas       text,
  status_sent           text,
  source_event          text,
  destination_ip        text,
  action                text,
  file_path             text,
  malware_name          text,
  target_host           text,
  url_request           text,
  analisa               text,
  referensi_ip          text,
  kategori              text,
  sent_status           text,
  time_sent             text,
  passed                text,
  status_addreport      text,
  sent_addreport        text,
  time_sent_appreport   text,
  passed_addreport      text,
  web_attack            text,
  severity              text,
  evidance              text,
  username              text,
  log_details           text
);

-- =============== MAPPING & TRANSFORM ===============
WITH
cat_map(label, enum_val) AS (
  VALUES
    ('malicious url',  'malicious_url'),
    ('web attack',     'web_attack'),
    ('malware',        'malware'),
    ('remoting',       'remoting')
),
act_map(label, enum_val) AS (
  VALUES
    ('blocked',          'block'),
    ('block',            'block'),
    ('allow',            'allow'),
    ('monitor',          'other'),         -- tidak ada 'monitor' di enum → other
    ('file quarantined', 'quarantine'),
    ('quarantined',      'quarantine'),
    ('dropped',          'drop'),
    ('alert',            'alert'),
    ('erase',            'erase')
),
sev_map(label, enum_val) AS (
  VALUES
    ('critical','critical'),
    ('high',    'high'),
    ('medium',  'medium'),
    ('low',     'low'),
    ('info',    'low') -- fallback info → low
),

src AS (
  SELECT
    s.*,
    COALESCE(NULLIF(TRIM(s.categories),''), NULLIF(TRIM(s.kategori),'')) AS category_raw,
    NULLIF(TRIM(s.status),'')    AS status_raw,
    NULLIF(TRIM(s.action),'')    AS action_raw,
    NULLIF(TRIM(s.severity),'')  AS severity_raw,

    COALESCE(NULLIF(TRIM(s.ip),''), NULLIF(TRIM(s.url),''), NULLIF(TRIM(s.hash_file),'')) AS indicator_main,
    NULLIF(TRIM(s.destination_ip),'') AS dest_ip_raw
  FROM public.report_staging s
),

norm AS (
  SELECT
    src.*,
    COALESCE(cm.enum_val, 'other') AS category_enum,
    COALESCE(am.enum_val, 'other') AS action_enum,
    COALESCE(sm.enum_val, 'low')   AS severity_enum
  FROM src
  LEFT JOIN cat_map cm ON lower(src.category_raw) = cm.label
  LEFT JOIN act_map am ON lower(src.action_raw)   = am.label
  LEFT JOIN sev_map sm ON lower(src.severity_raw) = sm.label
),

_ts AS (
  SELECT
    n.*,
    public.util_parse_ts(n.reportdate)      AS reported_at_ts,
    public.util_parse_ts(n.timestamp_text)  AS timestamp_ts
  FROM norm n
),

_ts2 AS (
  SELECT
    t.*,
    CASE
      WHEN t.time_sent ~ '^\d{2}:\d{2}:\d{2}$' AND t.reported_at_ts IS NOT NULL THEN
        (date_trunc('day', t.reported_at_ts) + (t.time_sent::time))::timestamptz
      ELSE public.util_parse_ts(t.time_sent)
    END AS time_sent_ts
  FROM _ts t
)

-- =============== INSERT KE TABEL FINAL ===============
, ins_report AS (
  INSERT INTO public.report (
    id,
    created_at, updated_at,
    reported_at, report_date_raw,
    reporter_name, client,
    category, category_raw,
    ip, dest_ip_raw, url, hash_file, file_name, malware_name,
    target_host, url_request_raw,
    status_raw, provider, country,
    action_raw, action_primary, action_all,
    severity_raw, severity,
    total_activity,
    comment, analysis, evidence, username, log_details,
    sent_status, time_sent, passed,
    rep_status, rep_updated_at,
    dedupe_key
  )
  SELECT
    gen_random_uuid() AS id,
    now() AT TIME ZONE 'utc' AS created_at,
    now() AT TIME ZONE 'utc' AS updated_at,

    ts2.reported_at_ts                AS reported_at,
    NULLIF(ts2.reportdate,'')         AS report_date_raw,

    NULLIF(ts2.email_address,'')      AS reporter_name,
    NULLIF(ts2.client,'')             AS client,

    (COALESCE(ts2.category_enum,'other'))::report_category,
    NULLIF(ts2.category_raw,'')       AS category_raw,

    NULLIF(ts2.ip,'')                 AS ip,
    ts2.dest_ip_raw                   AS dest_ip_raw,
    NULLIF(ts2.url,'')                AS url,
    NULLIF(ts2.hash_file,'')          AS hash_file,
    NULLIF(ts2.file_name,'')          AS file_name,
    NULLIF(ts2.malware_name,'')       AS malware_name,

    NULLIF(ts2.target_host,'')        AS target_host,
    NULLIF(ts2.url_request,'')        AS url_request_raw,

    NULLIF(ts2.status,'')             AS status_raw,
    NULLIF(ts2.provider,'')           AS provider,
    NULLIF(ts2.country,'')            AS country,

    NULLIF(ts2.action,'')             AS action_raw,
    (COALESCE(ts2.action_enum,'other'))::action_kind     AS action_primary,
    CASE WHEN ts2.action_enum IS NOT NULL THEN ARRAY[(ts2.action_enum)::text] ELSE ARRAY[]::text[] END AS action_all,

    NULLIF(ts2.severity,'')           AS severity_raw,
    (COALESCE(ts2.severity_enum,'low'))::severity_level  AS severity,

    NULLIF(regexp_replace(ts2.total_aktivitas, '[^0-9]', '', 'g'),'')::int AS total_activity,

    NULLIF(ts2.comment,'')            AS comment,
    NULLIF(ts2.analisa,'')            AS analysis,
    NULLIF(ts2.evidance,'')           AS evidence,
    NULLIF(ts2.username,'')           AS username,
    NULLIF(ts2.log_details,'')        AS log_details,

    COALESCE(NULLIF(ts2.status_sent,''), NULLIF(ts2.sent_status,'')) AS sent_status,
    ts2.time_sent_ts                  AS time_sent,
    NULLIF(ts2.passed,'')             AS passed,

    'queued'::job_status              AS rep_status,
    NULL                              AS rep_updated_at,

    CONCAT_WS('|', NULLIF(ts2.client,''), COALESCE(ts2.category_enum,'other'), COALESCE(ts2.indicator_main,''), COALESCE(to_char(ts2.reported_at_ts, 'YYYY-MM-DD'),'')) AS dedupe_key
  FROM _ts2 ts2
  WHERE COALESCE(ts2.client,'') <> ''
    AND COALESCE(ts2.indicator_main,'') <> ''
  ON CONFLICT (dedupe_key) DO NOTHING
  RETURNING id, ip, dest_ip_raw, url, hash_file
)

-- =============== INSERT INDICATORS ===============
, ins_ind_ip AS (
  INSERT INTO public.report_indicator (report_id, kind, value)
  SELECT i.id, 'ip', i.ip
  FROM ins_report i
  WHERE i.ip IS NOT NULL AND i.ip <> ''
  ON CONFLICT DO NOTHING
  RETURNING report_id
)
, ins_ind_dest AS (
  INSERT INTO public.report_indicator (report_id, kind, value)
  SELECT i.id, 'dest_ip', val
  FROM ins_report i,
       LATERAL (
         SELECT DISTINCT unnest(regexp_split_to_array(COALESCE(i.dest_ip_raw,''), E'[\n,;\s]+')) AS val
       ) AS x
  WHERE x.val <> ''
  ON CONFLICT DO NOTHING
  RETURNING report_id
)
, ins_ind_url AS (
  INSERT INTO public.report_indicator (report_id, kind, value)
  SELECT i.id, 'url', i.url
  FROM ins_report i
  WHERE i.url IS NOT NULL AND i.url <> ''
  ON CONFLICT DO NOTHING
  RETURNING report_id
)
, ins_ind_hash AS (
  INSERT INTO public.report_indicator (report_id, kind, value)
  SELECT i.id, 'hash', i.hash_file
  FROM ins_report i
  WHERE i.hash_file IS NOT NULL AND i.hash_file <> ''
  ON CONFLICT DO NOTHING
  RETURNING report_id
)
SELECT
  (SELECT count(*) FROM ins_report)     AS inserted_reports,
  (SELECT count(*) FROM ins_ind_ip)     AS inserted_ip,
  (SELECT count(*) FROM ins_ind_dest)   AS inserted_dest_ip,
  (SELECT count(*) FROM ins_ind_url)    AS inserted_url,
  (SELECT count(*) FROM ins_ind_hash)   AS inserted_hash;
