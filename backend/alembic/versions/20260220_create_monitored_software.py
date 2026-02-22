from alembic import op

revision = "20260220_monitored_sw"
down_revision = "95f7b2ea2ab4"
branch_labels = None
depends_on = None


def upgrade():
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS public.monitored_software (
          id serial PRIMARY KEY,
          vendor text NOT NULL,
          product text NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          created_by int NULL REFERENCES public.users(id) ON DELETE SET NULL
        );
        """
    )
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS ux_monitored_software_vendor_product ON public.monitored_software(vendor, product);"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_monitored_software_created_at ON public.monitored_software(created_at DESC);"
    )


def downgrade():
    op.execute("DROP TABLE IF EXISTS public.monitored_software;")
