-- === Demo assets dengan data realistis ===
-- NOTE: jalankan dari folder backend:
--   psql "$DATABASE_URL" -f migrations/03_seed_demo_assets.sql

-- 1) Apache HTTP Server (Prod, Internet-Facing)
WITH ins AS (
  INSERT INTO assets
    (name, vendor, product, version, os, environment, internet_facing, owner, criticality, agent_status, patch_status, eol_date, status)
  VALUES
    ('web-frontend-01','Apache','http_server','2.4.54','Ubuntu 20.04','Prod', true,'WebOps','High','OK','Outdated', NULL,'Active')
  RETURNING id
)
INSERT INTO asset_identifiers (asset_id, cpe23, purl, confidence)
SELECT id, 'cpe:2.3:a:apache:http_server:2.4.54:*:*:*:*:*:*:*', NULL, 1.0 FROM ins;

-- 2) NGINX (Prod, Internet-Facing)
WITH ins AS (
  INSERT INTO assets
    (name, vendor, product, version, os, environment, internet_facing, owner, criticality, agent_status, patch_status, eol_date, status)
  VALUES
    ('api-gateway-01','nginx','nginx','1.18.0','Ubuntu 20.04','Prod', true,'NetOps','High','OK','Outdated', NULL,'Active')
  RETURNING id
)
INSERT INTO asset_identifiers (asset_id, cpe23, purl, confidence)
SELECT id, 'cpe:2.3:a:nginx:nginx:1.18.0:*:*:*:*:*:*:*', NULL, 1.0 FROM ins;

-- 3) Windows Server 2019 (Prod, Internal)
WITH ins AS (
  INSERT INTO assets
    (name, vendor, product, version, os, environment, internet_facing, owner, criticality, agent_status, patch_status, eol_date, status)
  VALUES
    ('win-ad-01','Microsoft','windows_server_2019','1809','Windows Server 2019','Prod', false,'ITSec','High','OK','Outdated','2029-01-09','Active')
  RETURNING id
)
INSERT INTO asset_identifiers (asset_id, cpe23, purl, confidence)
SELECT id, 'cpe:2.3:o:microsoft:windows_server_2019:*:*:*:*:*:*:*:*', NULL, 0.9 FROM ins;

-- 4) Windows Server 2012 R2 (Legacy, sudah EOL)
WITH ins AS (
  INSERT INTO assets
    (name, vendor, product, version, os, environment, internet_facing, owner, criticality, agent_status, patch_status, eol_date, status)
  VALUES
    ('win-legacy-2012','Microsoft','windows_server_2012','R2','Windows Server 2012 R2','Prod', false,'Infra','Medium','Offline','Outdated','2023-10-10','Active')
  RETURNING id
)
INSERT INTO asset_identifiers (asset_id, cpe23, purl, confidence)
SELECT id, 'cpe:2.3:o:microsoft:windows_server_2012:r2:*:*:*:*:*:*:*', NULL, 0.9 FROM ins;

-- 5) PostgreSQL DB (Prod, Internal)
WITH ins AS (
  INSERT INTO assets
    (name, vendor, product, version, os, environment, internet_facing, owner, criticality, agent_status, patch_status, eol_date, status)
  VALUES
    ('db-core-01','PostgreSQL','postgresql','13.9','Ubuntu 20.04','Prod', false,'DBA','High','OK','Outdated', NULL,'Active')
  RETURNING id
)
INSERT INTO asset_identifiers (asset_id, cpe23, purl, confidence)
SELECT id, 'cpe:2.3:a:postgresql:postgresql:13.9:*:*:*:*:*:*:*', NULL, 1.0 FROM ins;

-- 6) OpenSSL library (UAT)
WITH ins AS (
  INSERT INTO assets
    (name, vendor, product, version, os, environment, internet_facing, owner, criticality, agent_status, patch_status, eol_date, status)
  VALUES
    ('openssl-node-01','OpenSSL','openssl','1.1.1k','Ubuntu 20.04','UAT', false,'AppSec','Medium','OK','Outdated', NULL,'Active')
  RETURNING id
)
INSERT INTO asset_identifiers (asset_id, cpe23, purl, confidence)
SELECT id, 'cpe:2.3:a:openssl:openssl:1.1.1k:*:*:*:*:*:*:*', NULL, 1.0 FROM ins;

-- 7) FortiGate (Prod, Internet-Facing)
WITH ins AS (
  INSERT INTO assets
    (name, vendor, product, version, os, environment, internet_facing, owner, criticality, agent_status, patch_status, eol_date, status)
  VALUES
    ('fortigate-fw01','Fortinet','fortios','7.0.11','FortiOS','Prod', true,'NetSec','High','OK','Outdated', NULL,'Active')
  RETURNING id
)
INSERT INTO asset_identifiers (asset_id, cpe23, purl, confidence)
SELECT id, 'cpe:2.3:o:fortinet:fortios:7.0.11:*:*:*:*:*:*:*', NULL, 1.0 FROM ins;

-- 8) Google Chrome (Workstation, Prod)
WITH ins AS (
  INSERT INTO assets
    (name, vendor, product, version, os, environment, internet_facing, owner, criticality, agent_status, patch_status, eol_date, status)
  VALUES
    ('chrome-hr-01','Google','chrome','124.0.6358.61','Windows 10','Prod', false,'IT Helpdesk','Medium','OK','Outdated', NULL,'Active')
  RETURNING id
)
INSERT INTO asset_identifiers (asset_id, cpe23, purl, confidence)
SELECT id, 'cpe:2.3:a:google:chrome:124.0.6358.61:*:*:*:*:*:*:*', NULL, 0.95 FROM ins;

-- 9) Demo asset yang cocok dengan seed NVD dummy (Acme Foo 1.6.0)
--    Gunakan ini untuk test cepat sebelum ETL NVD jalan.
WITH ins AS (
  INSERT INTO assets
    (name, vendor, product, version, os, environment, internet_facing, owner, criticality, agent_status, patch_status, eol_date, status)
  VALUES
    ('acme-foo-01','Acme','Foo','1.6.0','Linux','Dev', false,'DevTeam','Low','Unknown','Unknown', NULL,'Active')
  RETURNING id
)
INSERT INTO asset_identifiers (asset_id, cpe23, purl, confidence)
SELECT id, 'cpe:2.3:a:acme:foo:*:*:*:*:*:*:*:*', NULL, 1.0 FROM ins;

-- 10) NGINX legacy versi lama (Dev, Internal)
WITH ins AS (
  INSERT INTO assets
    (name, vendor, product, version, os, environment, internet_facing, owner, criticality, agent_status, patch_status, eol_date, status)
  VALUES
    ('nginx-legacy-01','nginx','nginx','1.14.2','Debian 9','Dev', false,'DevOps','Low','Outdated','Outdated', '2022-06-30','Active')
  RETURNING id
)
INSERT INTO asset_identifiers (asset_id, cpe23, purl, confidence)
SELECT id, 'cpe:2.3:a:nginx:nginx:1.14.2:*:*:*:*:*:*:*', NULL, 1.0 FROM ins;
