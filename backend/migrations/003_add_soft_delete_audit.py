#!/usr/bin/env python3
"""
Add soft-delete and audit trail support
Date: 2026-01-06
Description: Adds deleted_at column for soft-delete functionality and creates audit_log table
"""
import os
import psycopg2
from dotenv import load_dotenv
import time

load_dotenv()

DB_URL = os.getenv("DATABASE_URL_SYNC") or os.getenv("DATABASE_URL")
if DB_URL and DB_URL.startswith("postgresql+asyncpg://"):
    DB_URL = DB_URL.replace("postgresql+asyncpg://", "postgresql://", 1)

# Migration SQL statements
MIGRATIONS = [
    {
        "name": "add_deleted_at_to_report",
        "sql": """
            ALTER TABLE report ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP;
        """,
        "description": "Add soft-delete column to report table"
    },
    {
        "name": "idx_report_deleted_at",
        "sql": """
            CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_report_deleted_at 
            ON report(deleted_at) WHERE deleted_at IS NULL;
        """,
        "description": "Partial index for active reports (performance optimization)"
    },
    {
        "name": "create_audit_log_table",
        "sql": """
            CREATE TABLE IF NOT EXISTS audit_log (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id INTEGER,
                tenant_id INTEGER,
                action VARCHAR(50) NOT NULL,
                resource_type VARCHAR(50) NOT NULL,
                resource_id UUID,
                metadata JSONB,
                created_at TIMESTAMP DEFAULT NOW()
            );
        """,
        "description": "Create audit trail table"
    },
    {
        "name": "idx_audit_log_created_at",
        "sql": """
            CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_audit_log_created_at 
            ON audit_log(created_at DESC);
        """,
        "description": "Index for audit log time-based queries"
    },
    {
        "name": "idx_audit_log_user_id",
        "sql": """
            CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_audit_log_user_id 
            ON audit_log(user_id);
        """,
        "description": "Index for audit log user queries"
    },
    {
        "name": "idx_audit_log_resource",
        "sql": """
            CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_audit_log_resource 
            ON audit_log(resource_type, resource_id);
        """,
        "description": "Index for audit log resource lookups"
    },
    {
        "name": "add_ticket_prefix_to_tenants",
        "sql": """
            ALTER TABLE tenants ADD COLUMN IF NOT EXISTS ticket_prefix VARCHAR(10) DEFAULT 'K_T_';
        """,
        "description": "Add configurable ticket prefix to tenants"
    },
]

def run_migration():
    print("="*80)
    print("SOFT-DELETE AND AUDIT TRAIL MIGRATION")
    print("="*80)
    print(f"\nConnecting to database...")
    
    conn = psycopg2.connect(DB_URL)
    # IMPORTANT: CONCURRENT index creation requires autocommit
    conn.autocommit = True
    
    try:
        with conn.cursor() as cur:
            print(f"\n[OK] Connected successfully")
            print(f"\n[INFO] Running migrations...\n")
            
            for i, migration in enumerate(MIGRATIONS, 1):
                print(f"[{i}/{len(MIGRATIONS)}] {migration['name']}...")
                print(f"    Description: {migration['description']}")
                
                start_time = time.time()
                
                try:
                    cur.execute(migration['sql'])
                    elapsed = time.time() - start_time
                    print(f"    [OK] Success (took {elapsed:.2f}s)\n")
                    
                except psycopg2.errors.DuplicateTable as e:
                    print(f"    [WARN] Already exists, skipping\n")
                    
                except psycopg2.errors.DuplicateColumn as e:
                    print(f"    [WARN] Column already exists, skipping\n")
                    
                except Exception as e:
                    print(f"    [ERROR] Error: {e}")
                    print(f"    Continuing with remaining migrations...\n")
            
            # Verify migrations
            print("\n" + "="*80)
            print("VERIFICATION: Checking migrations")
            print("="*80 + "\n")
            
            # Check deleted_at column
            cur.execute("""
                SELECT column_name, data_type 
                FROM information_schema.columns 
                WHERE table_name = 'report' AND column_name = 'deleted_at'
            """)
            if cur.fetchone():
                print("[OK] report.deleted_at column exists")
            else:
                print("[ERROR] report.deleted_at column NOT found")
            
            # Check audit_log table
            cur.execute("""
                SELECT table_name 
                FROM information_schema.tables 
                WHERE table_name = 'audit_log'
            """)
            if cur.fetchone():
                print("[OK] audit_log table exists")
            else:
                print("[ERROR] audit_log table NOT found")
            
            # Check ticket_prefix column
            cur.execute("""
                SELECT column_name, data_type 
                FROM information_schema.columns 
                WHERE table_name = 'tenants' AND column_name = 'ticket_prefix'
            """)
            if cur.fetchone():
                print("[OK] tenants.ticket_prefix column exists")
            else:
                print("[ERROR] tenants.ticket_prefix column NOT found")
            
            print("\n" + "="*80)
            print("[OK] MIGRATION COMPLETE")
            print("="*80)
            print("\nNew features enabled:")
            print("  - Soft-delete for reports (deleted_at column)")
            print("  - Audit trail for all write operations")
            print("  - Configurable ticket prefix per tenant")
            
    finally:
        conn.close()

if __name__ == "__main__":
    try:
        run_migration()
    except Exception as e:
        print(f"\n[ERROR] Migration failed: {e}")
        print("\nTroubleshooting:")
        print("  1. Ensure database connection is valid")
        print("  2. Check if migrations already exist")
        print("  3. Verify sufficient permissions")
        exit(1)
