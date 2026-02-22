"""merge all heads

Revision ID: 4c83e67a3d57
Revises: 20251023_create_audit_events, 20251023_create_user_mfa_backup_codes, 20251023_create_user_sessions, 33608c379c1b
Create Date: 2025-10-26 16:48:50.700126

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '4c83e67a3d57'
down_revision: Union[str, None] = ('20251023_create_audit_events', '20251023_create_user_mfa_backup_codes', '20251023_create_user_sessions', '33608c379c1b')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    pass


def downgrade() -> None:
    """Downgrade schema."""
    pass
