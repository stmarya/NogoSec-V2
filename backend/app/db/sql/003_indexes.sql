-- Query performance indexes
CREATE INDEX IF NOT EXISTS idx_leak_records_domain     ON leak_records (domain);
CREATE INDEX IF NOT EXISTS idx_leak_records_platform   ON leak_records (platform);
CREATE INDEX IF NOT EXISTS idx_leak_records_status     ON leak_records (status);
CREATE INDEX IF NOT EXISTS idx_leak_records_severity   ON leak_records (severity);
CREATE INDEX IF NOT EXISTS idx_leak_records_found_at   ON leak_records (found_at DESC);
CREATE INDEX IF NOT EXISTS idx_leak_records_attributes ON leak_records USING GIN (attributes);
