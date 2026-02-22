from logging.config import fileConfig

from sqlalchemy import engine_from_config
from sqlalchemy import pool
import os, sys
from alembic import context

import os
import sys

# 1) Make sure "app" is on Python path
sys.path.insert(
    0,
    os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
)

from logging.config import fileConfig
from sqlalchemy import engine_from_config, pool
from alembic import context

# 2) Import your Base metadata
from app.models import Base
target_metadata = Base.metadata


# 3) Alembic config object
config = context.config


def _get_migration_database_url() -> str:
    db_url = (
        os.getenv("DATABASE_URL_SYNC")
        or os.getenv("DATABASE_URL")
        or config.get_main_option("sqlalchemy.url")
    )
    db_url = (db_url or "").strip()
    if db_url.startswith("postgresql+asyncpg://"):
        db_url = db_url.replace("postgresql+asyncpg://", "postgresql+psycopg2://", 1)
    return db_url


config.set_main_option("sqlalchemy.url", _get_migration_database_url())

# 4) Logging setup
if config.config_file_name is not None:
    fileConfig(config.config_file_name)


def run_migrations_offline():
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online():
    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata
        )
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
