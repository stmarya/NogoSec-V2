"""Placeholder for lost revision: enrich CVE data

This revision intentionally performs no schema changes.
It only restores the revision node that later migrations depend on.
"""

from alembic import op
import sqlalchemy as sa  # noqa

# --- Alembic identifiers ---
revision: str = "20250829_enrich_cvedata"
down_revision: str | None = "eb13bab1844b"  # <- initial schema revision id
branch_labels = None
depends_on = None


def upgrade() -> None:
    # No-op on purpose: cve_data and related objects already exist.
    # (We previously applied DDL manually.)
    pass


def downgrade() -> None:
    # Also no-op. We do not drop any objects here to avoid data loss.
    pass
