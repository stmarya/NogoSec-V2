INSERT INTO cves (id, severity, cvss, published, last_modified, description) VALUES
('CVE-2024-0001','CRITICAL',9.8,'2024-01-10','2024-02-01','Sample critical vulnerability'),
('CVE-2024-0002','HIGH',8.1,'2024-02-15','2024-03-01','Sample high vulnerability')
ON CONFLICT (id) DO NOTHING;

-- Contoh CPE baris-datar: vendor "acme", product "foo"
INSERT INTO cve_cpes (cve_id, cpe23, version_start_including, version_end_excluding) VALUES
('CVE-2024-0001','cpe:2.3:a:acme:foo:*:*:*:*:*:*:*:*','1.0.0','2.0.0'),
('CVE-2024-0002','cpe:2.3:a:acme:foo:*:*:*:*:*:*:*:*','1.5.0','1.7.0')
ON CONFLICT ON CONSTRAINT uq_cve_cpes DO NOTHING;

-- Asset contoh + identifier
INSERT INTO assets (name, vendor, product, version, environment, internet_facing, criticality)
VALUES ('app-foo-01','Acme','Foo','1.6.0','Prod', true, 'High')
RETURNING id;

-- Sesuaikan asset_id hasil RETURNING di atas jika DB tidak support script multi-statement;
-- atau jalankan manual:
-- INSERT INTO asset_identifiers(asset_id, cpe23, confidence) VALUES (1,'cpe:2.3:a:acme:foo:*:*:*:*:*:*:*:*',1.0);
