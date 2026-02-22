from alembic import op

revision = "20251023_create_user_mfa_backup_codes"
down_revision = "20251008_add_mfa_columns_to_users"
branch_labels = None
depends_on = None

def upgrade():
    op.execute("""
    CREATE TABLE IF NOT EXISTS public.user_mfa_backup_codes (
      id serial PRIMARY KEY,
      user_id int NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      code_hash text NOT NULL,
      used_at timestamptz,
      last_used_ip text,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (user_id, code_hash)
    );
    """)
    op.execute("CREATE INDEX IF NOT EXISTS idx_mfa_codes_user_used ON public.user_mfa_backup_codes(user_id, used_at);")

def downgrade():
    op.execute("DROP TABLE IF EXISTS public.user_mfa_backup_codes;")
