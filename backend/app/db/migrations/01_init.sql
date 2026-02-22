-- Core tables
CREATE TABLE IF NOT EXISTS assets (
  id              SERIAL PRIMARY KEY,
  name            VARCHAR(200) NOT NULL,
  vendor          VARCHAR(150),
  product         VARCHAR(150),
  version         VARCHAR(100),
  os              VARCHAR(120),
  environment     VARCHAR(20),
  internet_facing BOOLEAN DEFAULT FALSE,
  owner           VARCHAR(120),
  criticality     VARCHAR(20),
  agent_status    VARCHAR(20) DEFAULT 'Unknown',
  patch_status    VARCHAR(20) DEFAULT 'Unknown',
  eol_date        DATE,
  status          VARCHAR(20) DEFAULT 'Active',
  created_at      TIMESTAMP DEFAULT now(),
  updated_at      TIMESTAMP DEFAULT now()
);

CREATE TABLE IF NOT EXISTS asset_identifiers (
  id         SERIAL PRIMARY KEY,
  asset_id   INT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  cpe23      TEXT,
  purl       TEXT,
  swid       TEXT,
  confidence NUMERIC(4,2) DEFAULT 1.0
);
CREATE INDEX IF NOT EXISTS idx_asset_identifiers_asset ON asset_identifiers(asset_id);

CREATE TABLE IF NOT EXISTS cves (
  id            VARCHAR(20) PRIMARY KEY,
  severity      VARCHAR(10),
  cvss          NUMERIC(4,1),
  published     DATE,
  last_modified DATE,
  description   TEXT
);

CREATE TABLE IF NOT EXISTS kev (
  cve_id  VARCHAR(20) PRIMARY KEY REFERENCES cves(id) ON DELETE CASCADE,
  source  VARCHAR(50) DEFAULT 'CISA',
  added_at DATE
);

CREATE TABLE IF NOT EXISTS epss (
  cve_id     VARCHAR(20) PRIMARY KEY REFERENCES cves(id) ON DELETE CASCADE,
  score      NUMERIC(6,5),
  percentile NUMERIC(6,5),
  as_of      DATE
);

CREATE TABLE IF NOT EXISTS cve_cpes (
  id SERIAL PRIMARY KEY,
  cve_id VARCHAR(20) NOT NULL REFERENCES cves(id) ON DELETE CASCADE,
  cpe23  TEXT NOT NULL,
  version_start_including VARCHAR(100),
  version_start_excluding VARCHAR(100),
  version_end_including   VARCHAR(100),
  version_end_excluding   VARCHAR(100)
);
-- untuk upsert yang stabil
CREATE UNIQUE INDEX IF NOT EXISTS uq_cve_cpes ON cve_cpes
  (cve_id, cpe23, COALESCE(version_start_including,''), COALESCE(version_start_excluding,''),
   COALESCE(version_end_including,''), COALESCE(version_end_excluding,''));

CREATE TABLE IF NOT EXISTS cve_purls (
  id SERIAL PRIMARY KEY,
  cve_id VARCHAR(20) NOT NULL REFERENCES cves(id) ON DELETE CASCADE,
  purl   TEXT NOT NULL,
  range  TEXT
);

CREATE TABLE IF NOT EXISTS advisories (
  id SERIAL PRIMARY KEY,
  vendor        VARCHAR(150),
  product       VARCHAR(150),
  cve_id        VARCHAR(20) REFERENCES cves(id) ON DELETE CASCADE,
  fixed_version VARCHAR(100),
  kb            VARCHAR(60),
  url           TEXT,
  supersedes    VARCHAR(60),
  superseded_by VARCHAR(60)
);

CREATE TABLE IF NOT EXISTS asset_vulns (
  id           SERIAL PRIMARY KEY,
  asset_id     INT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  cve_id       VARCHAR(20) NOT NULL REFERENCES cves(id) ON DELETE CASCADE,
  status       VARCHAR(12) DEFAULT 'open',
  detected_at  TIMESTAMP DEFAULT now(),
  fixed_at     TIMESTAMP,
  exception_until DATE,
  reason       TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_asset_vuln ON asset_vulns(asset_id, cve_id);

CREATE TABLE IF NOT EXISTS patch_candidates (
  id SERIAL PRIMARY KEY,
  asset_id INT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  cve_id   VARCHAR(20) NOT NULL REFERENCES cves(id) ON DELETE CASCADE,
  fixed_version VARCHAR(100),
  kb       VARCHAR(60),
  available BOOLEAN DEFAULT FALSE
);
