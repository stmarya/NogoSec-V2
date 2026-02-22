"""add mfa columns to users

Revision ID: 20251008_add_mfa_columns_to_users
Revises: 20251002_add_user_status_fields
Create Date: 2025-10-08

"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = '20251008_add_mfa_columns_to_users'
down_revision = '20251002_add_user_status_fields'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('users', sa.Column('is_totp_enabled', sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column('users', sa.Column('totp_secret_enc', sa.String(length=255), nullable=True))
    op.add_column('users', sa.Column('totp_confirmed_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('users', sa.Column('totp_backup_codes_hash', sa.JSON(), nullable=True))


def downgrade():
    op.drop_column('users', 'totp_backup_codes_hash')
    op.drop_column('users', 'totp_confirmed_at')
    op.drop_column('users', 'totp_secret_enc')
    op.drop_column('users', 'is_totp_enabled')
