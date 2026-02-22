"""
Migration: Add is_monitored column to assets table
Run once: python add_is_monitored_column.py
"""
import os
import psycopg2
from dotenv import load_dotenv

load_dotenv()

DB_URL = os.getenv("DATABASE_URL_SYNC") or os.getenv("DATABASE_URL", "")
if DB_URL.startswith("postgresql+asyncpg://"):
    DB_URL = DB_URL.replace("postgresql+asyncpg://", "postgresql://", 1)

SQL = """
ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS is_monitored BOOLEAN NOT NULL DEFAULT false;
"""


def run():
    conn = psycopg2.connect(DB_URL)
    conn.autocommit = True
    with conn.cursor() as cur:
        cur.execute(SQL)
        print("[migration] is_monitored column ensured on assets table.")
    conn.close()


if __name__ == "__main__":
    run()
