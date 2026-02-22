-- Auto-update updated_at on row changes
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_set_updated_at ON leak_records;
CREATE TRIGGER trg_set_updated_at
BEFORE UPDATE ON leak_records
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();
