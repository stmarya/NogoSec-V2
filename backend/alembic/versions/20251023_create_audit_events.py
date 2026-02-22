from alembic import op

# UBAH ini ke revision HEAD saat ini
revision = "20251023_create_audit_events"
down_revision = "20251008_add_mfa_columns_to_users"
branch_labels = None
depends_on = None

def upgrade():
    op.execute("""
    CREATE TABLE IF NOT EXISTS public.audit_events (
      id bigserial PRIMARY KEY,
      event_type text NOT NULL,
      actor_user_id int REFERENCES public.users(id) ON DELETE SET NULL,
      tenant_id int REFERENCES public.tenants(id) ON DELETE SET NULL,
      ip text,
      user_agent text,
      details jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    """)
    op.execute("CREATE INDEX IF NOT EXISTS idx_audit_actor_time ON public.audit_events(actor_user_id, created_at DESC);")
    op.execute("CREATE INDEX IF NOT EXISTS idx_audit_tenant_time ON public.audit_events(tenant_id, created_at DESC);")

def downgrade():
    op.execute("DROP TABLE IF EXISTS public.audit_events;")
