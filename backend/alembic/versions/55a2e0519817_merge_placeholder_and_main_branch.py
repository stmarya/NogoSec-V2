"""merge placeholder and main branch

Revision ID: 55a2e0519817
Revises: 20250829_enrich_cvedata, 4c83e67a3d57
Create Date: 2025-10-26 17:07:57.644663

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '55a2e0519817'
down_revision: Union[str, None] = ('20250829_enrich_cvedata', '4c83e67a3d57')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    pass


def downgrade() -> None:
    """Downgrade schema."""
    pass
