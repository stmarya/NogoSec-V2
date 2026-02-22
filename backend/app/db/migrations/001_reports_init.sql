-- Ekstensi UUID
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Enums
DO $$ BEGIN CREATE TYPE report_category AS ENUM ('web_attack','malware','malicious_url','remoting','other'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE severity_level AS ENUM ('low','medium','high','critical'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE action_kind   AS ENUM ('alert','block','drop','allow','quarantine','erase','other'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE channel_kind  AS ENUM ('whatsapp','telegram','email'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE job_status    AS ENUM ('queued','running','done','error'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Tabel utama report
CREATE TABLE IF NOT EXISTS report (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),

  reported_at     TIMESTAMPTZ,
  report_date_raw TEXT,

  reporter_name   TEXT,
  client          TEXT NOT NULL,

  category        report_category NOT NULL DEFAULT 'other',
  category_raw    TEXT,

  ip              TEXT,
  dest_ip_raw     TEXT,
  url             TEXT,
  hash_file       TEXT,
  file_name       TEXT,
  malware_name    TEXT,
  target_host     TEXT,
  url_request_raw TEXT,

  status_raw      TEXT,
  provider        TEXT,
  country         TEXT,

  action_raw      TEXT,
  action_primary  action_kind DEFAULT 'other',
  action_all      TEXT[],

  severity_raw    TEXT,
  severity        severity_level,
  total_activity  INTEGER,
  comment         TEXT,
  analysis        TEXT,
  evidence        TEXT,
  username        TEXT,
  log_details     TEXT,

  sent_status     TEXT,
  time_sent       TIMESTAMPTZ,
  passed          TEXT,

  rep_status      job_status DEFAULT 'queued',
  rep_updated_at  TIMESTAMPTZ,

  dedupe_key      TEXT UNIQUE
);

CREATE INDEX IF NOT EXISTS idx_report_reported_at      ON report (reported_at);
CREATE INDEX IF NOT EXISTS idx_report_category         ON report (category);
CREATE INDEX IF NOT EXISTS idx_report_client           ON report (client);
CREATE INDEX IF NOT EXISTS idx_report_severity         ON report (severity);
CREATE INDEX IF NOT EXISTS idx_report_action_primary   ON report (action_primary);

-- Indikator multi (IP/URL/hash/dest_ip)
CREATE TABLE IF NOT EXISTS report_indicator (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id  UUID NOT NULL REFERENCES report(id) ON DELETE CASCADE,
  kind       TEXT CHECK (kind IN ('ip','dest_ip','url','hash')),
  value      TEXT NOT NULL,
  role       TEXT,
  UNIQUE (report_id, kind, value)
);

-- Reputasi indikator
CREATE TABLE IF NOT EXISTS indicator_reputation (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  indicator_id UUID NOT NULL REFERENCES report_indicator(id) ON DELETE CASCADE,
  source       TEXT NOT NULL,
  label        TEXT,
  score        NUMERIC,
  data         JSONB,
  checked_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (indicator_id, source)
);

-- Outbox notifikasi
CREATE TABLE IF NOT EXISTS notification_outbox (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id    UUID NOT NULL REFERENCES report(id) ON DELETE CASCADE,
  channel      channel_kind NOT NULL,
  status       job_status NOT NULL DEFAULT 'queued',
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at      TIMESTAMPTZ,
  response     JSONB
);

-- Trigger updated_at
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END; $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_report_updated ON report;
CREATE TRIGGER trg_report_updated BEFORE UPDATE ON report
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
