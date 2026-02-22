"""Add user country column

Revision ID: 8f06a7b066ea
Revises: ff8f5d35fd1f
Create Date: 2025-12-26 10:45:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = '8f06a7b066ea'
down_revision = 'ff8f5d35fd1f'
branch_labels = None
depends_on = None


def upgrade():
    # Add country column to users table
    op.add_column('users', sa.Column('country', sa.String(length=4), nullable=True))


def downgrade():
    # Remove country column from users table
    op.drop_column('users', 'country')
