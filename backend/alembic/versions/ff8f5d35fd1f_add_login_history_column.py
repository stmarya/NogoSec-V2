"""Add login_history column

Revision ID: ff8f5d35fd1f
Revises: 55a2e0519817
Create Date: 2025-12-26 10:22:13.754321

"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision = 'ff8f5d35fd1f'
down_revision = '55a2e0519817'
branch_labels = None
depends_on = None


def upgrade():
    # Add login_history column to users table
    op.add_column('users', sa.Column('login_history', postgresql.JSON(astext_type=sa.Text()), server_default='[]', nullable=True))


def downgrade():
    # Remove login_history column from users table
    op.drop_column('users', 'login_history')
