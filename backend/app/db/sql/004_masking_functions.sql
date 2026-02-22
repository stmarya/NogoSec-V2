-- Simple masking helpers (dipakai di VIEW publik)
CREATE OR REPLACE FUNCTION mask_email(email TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN email IS NULL OR email = '' THEN ''
    ELSE regexp_replace(email, '^(.).+(@.+)$', '\1***\2')
  END
$$;

CREATE OR REPLACE FUNCTION mask_phone(phone TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN phone IS NULL OR phone = '' THEN ''
    ELSE regexp_replace(phone, '^(\+?\d{2}).*(\d{2})$', '\1***\2')
  END
$$;

CREATE OR REPLACE FUNCTION mask_username(u TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN u IS NULL OR u = '' THEN ''
    WHEN length(u) <= 2 THEN substr(u,1,1) || '*'
    ELSE substr(u,1,1) || '****'
  END
$$;
