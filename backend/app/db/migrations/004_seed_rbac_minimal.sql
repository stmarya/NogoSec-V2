-- Roles (idempotent)
INSERT INTO roles (name, description) VALUES
  ('admin',   'Full administrative access'),
  ('analyst', 'Can view and manage security data'),
  ('viewer',  'Read-only access')
ON CONFLICT (name) DO NOTHING;

-- Permissions (idempotent)
INSERT INTO permissions (code, description) VALUES
  ('user.read',        'List & view users'),
  ('user.write',       'Create/update/delete users'),
  ('role.read',        'List roles & permissions'),
  ('role.write',       'Create roles & assign permissions'),
  ('cve.read',         'Read CVE data'),
  ('asset.read',       'Read assets'),
  ('asset.write',      'Create/update/delete assets'),
  ('report.read',      'Read reports & dashboards')
ON CONFLICT (code) DO NOTHING;

-- Map admin → semua permission
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r CROSS JOIN permissions p
WHERE r.name = 'admin'
ON CONFLICT DO NOTHING;

-- Map analyst
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.code IN ('cve.read','asset.read','asset.write','report.read')
WHERE r.name = 'analyst'
ON CONFLICT DO NOTHING;

-- Map viewer
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.code IN ('cve.read','asset.read','report.read')
WHERE r.name = 'viewer'
ON CONFLICT DO NOTHING;

-- Assign role admin ke admin@example.com (ubah email jika perlu)
DO $$
DECLARE
  admin_user_id INTEGER;
  admin_role_id INTEGER;
BEGIN
  SELECT id INTO admin_user_id FROM users WHERE email = 'admin@example.com' LIMIT 1;
  SELECT id INTO admin_role_id FROM roles WHERE name = 'admin' LIMIT 1;

  IF admin_user_id IS NOT NULL AND admin_role_id IS NOT NULL THEN
    INSERT INTO user_roles (user_id, role_id)
    VALUES (admin_user_id, admin_role_id)
    ON CONFLICT DO NOTHING;
  END IF;
END $$;
