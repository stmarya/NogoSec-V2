"""merge heads before mfa

Revision ID: 33608c379c1b
Revises: 6f20462ecf83, eb8bd73eb749
Create Date: 2025-10-08 11:10:14.583860

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '33608c379c1b'
down_revision: Union[str, None] = ('6f20462ecf83', 'eb8bd73eb749')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    pass


def downgrade() -> None:
    """Downgrade schema."""
    pass
