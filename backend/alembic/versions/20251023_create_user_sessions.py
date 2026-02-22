from alembic import op

revision = "20251023_create_user_sessions"
down_revision = "20251008_add_mfa_columns_to_users"
branch_labels = None
depends_on = None

def upgrade():
    op.execute("""
    CREATE TABLE IF NOT EXISTS public.user_sessions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id int NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      session_id text NOT NULL UNIQUE,
      user_agent text,
      ip text,
      created_at timestamptz NOT NULL DEFAULT now(),
      last_seen_at timestamptz NOT NULL DEFAULT now(),
      revoked_at timestamptz
    );
    """)
    op.execute("CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON public.user_sessions(user_id, last_seen_at DESC);")

def downgrade():
    op.execute("DROP TABLE IF EXISTS public.user_sessions;")
