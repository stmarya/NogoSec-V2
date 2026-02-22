# backend/alembic/versions/20251002_add_user_status_fields.py
from alembic import op
import sqlalchemy as sa

revision = "20251002_add_user_status_fields"
down_revision = "eb13bab1844b"  # sesuaikan dengan revisi terakhir yang menyentuh users
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("users") as batch:
        batch.add_column(sa.Column("failed_login_attempts", sa.Integer(), nullable=False, server_default="0"))
        batch.add_column(sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.sql.expression.true()))
        batch.add_column(sa.Column("is_superuser", sa.Boolean(), nullable=False, server_default=sa.sql.expression.false()))
        batch.add_column(sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()))
        batch.add_column(sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True))
        batch.add_column(sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index("ix_users_active_not_deleted", "users", ["is_active", "deleted_at"])


def downgrade():
    op.drop_index("ix_users_active_not_deleted", table_name="users")
    with op.batch_alter_table("users") as batch:
        batch.drop_column("deleted_at")
        batch.drop_column("last_login_at")
        batch.drop_column("updated_at")
        batch.drop_column("is_superuser")
        batch.drop_column("is_active")
        batch.drop_column("failed_login_attempts")
