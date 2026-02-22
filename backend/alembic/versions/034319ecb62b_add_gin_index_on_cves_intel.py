"""Add GIN index on cves.intel

Revision ID: 034319ecb62b
Revises: eb13bab1844b
Create Date: 2025-05-28 09:47:04.596446
"""
from alembic import op

# revision identifiers, used by Alembic.
revision = '034319ecb62b'
down_revision = 'eb13bab1844b'
branch_labels = None
depends_on = None


def upgrade():
    # 1) Ubah kolom intel dari JSON ke JSONB
    op.execute(
        "ALTER TABLE cves "
        "ALTER COLUMN intel "
        "SET DATA TYPE JSONB "
        "USING intel::JSONB"
    )
    # 2) Buat GIN index di JSONB
    op.create_index(
        "ix_cves_intel",
        "cves",
        ["intel"],
        postgresql_using="gin"
    )


def downgrade():
    # 1) Hapus index
    op.drop_index("ix_cves_intel", table_name="cves")
    # 2) Kembalikan kolom ke JSON (opsional)
    op.execute(
        "ALTER TABLE cves "
        "ALTER COLUMN intel "
        "SET DATA TYPE JSON "
        "USING intel::TEXT::JSON"
    )
