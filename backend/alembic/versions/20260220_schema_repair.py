from alembic import op


revision = "20260220_schema_repair"
down_revision = "20260220_monitored_sw"
branch_labels = None
depends_on = None


def upgrade():
    op.execute(
        """
        ALTER TABLE IF EXISTS public.alembic_version
        ALTER COLUMN version_num TYPE varchar(128);
        """
    )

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
        """
        ALTER TABLE public.monitored_software
          ALTER COLUMN vendor TYPE text USING vendor::text,
          ALTER COLUMN product TYPE text USING product::text;
        """
    )

    op.execute(
        """
        UPDATE public.monitored_software
        SET created_at = now()
        WHERE created_at IS NULL;
        """
    )

    op.execute(
        """
        ALTER TABLE public.monitored_software
          ALTER COLUMN created_at TYPE timestamptz
            USING (created_at AT TIME ZONE 'UTC'),
          ALTER COLUMN created_at SET DEFAULT now(),
          ALTER COLUMN created_at SET NOT NULL;
        """
    )

    op.execute(
        """
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1
            FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = 'users'
          )
          AND EXISTS (
            SELECT 1
            FROM pg_index i
            JOIN pg_class t ON t.oid = i.indrelid
            JOIN pg_namespace n ON n.oid = t.relnamespace
            JOIN pg_attribute a ON a.attrelid = t.oid
              AND a.attnum = ANY(i.indkey)
            WHERE n.nspname = 'public'
              AND t.relname = 'users'
              AND a.attname = 'id'
              AND i.indisunique = true
              AND i.indnatts = 1
          )
          AND NOT EXISTS (
            SELECT 1
            FROM pg_constraint
            WHERE conname = 'fk_monitored_software_created_by_users'
          ) THEN
            ALTER TABLE public.monitored_software
            ADD CONSTRAINT fk_monitored_software_created_by_users
              FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;
          END IF;
        END
        $$;
        """
    )

    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS ux_monitored_software_vendor_product ON public.monitored_software(vendor, product);"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_monitored_software_created_at ON public.monitored_software(created_at DESC);"
    )


def downgrade():
    pass
