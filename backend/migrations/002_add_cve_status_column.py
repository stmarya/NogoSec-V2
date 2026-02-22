#!/usr/bin/env python3
"""
CVE Status Column Migration
Replaces text-based rejection filtering with dedicated status column
"""
import os
import psycopg2
from dotenv import load_dotenv

load_dotenv()

DB_URL = os.getenv("DATABASE_URL_SYNC") or os.getenv("DATABASE_URL")
if DB_URL and DB_URL.startswith("postgresql+asyncpg://"):
    DB_URL = DB_URL.replace("postgresql+asyncpg://", "postgresql://", 1)

def migrate():
    print("="*80)
    print("CVE STATUS COLUMN MIGRATION")
    print("="*80)
    
    conn = psycopg2.connect(DB_URL)
    conn.autocommit = False
    
    try:
        with conn.cursor() as cur:
            print("\n[1] Adding status column to cve_data...")
            
            # Check if column already exists
            cur.execute("""
                SELECT EXISTS (
                    SELECT 1 FROM information_schema.columns 
                    WHERE table_name = 'cve_data' AND column_name = 'status'
                )
            """)
            
            if cur.fetchone()[0]:
                print("    ⚠️  Column 'status' already exists, skipping creation")
            else:
                cur.execute("""
                    ALTER TABLE cve_data 
                    ADD COLUMN status VARCHAR(20) DEFAULT 'active'
                """)
                print("    ✅ Column added")
            
            # Create index
            print("\n[2] Creating index on status column...")
            cur.execute("""
                CREATE INDEX IF NOT EXISTS idx_cve_data_status 
                ON cve_data(status)
            """)
            print("    ✅ Index created")
            
            # Mark rejected CVEs
            print("\n[3] Marking rejected/withdrawn CVEs...")
            cur.execute("""
                UPDATE cve_data 
                SET status = 'rejected'
                WHERE status = 'active'
                  AND (
                    LOWER(description) LIKE '%** reject **%' OR
                    LOWER(description) LIKE '%rejected reason%' OR
                    LOWER(description) LIKE '%withdrawn by%' OR
                    LOWER(description) LIKE '%do not use%'
                  )
            """)
            updated = cur.rowcount
            print(f"    ✅ Marked {updated} CVEs as rejected")
            
            # Verify counts
            print("\n[4] Verification:")
            cur.execute("SELECT status, COUNT(*) FROM cve_data GROUP BY status")
            for status, count in cur.fetchall():
                print(f"    {status:15} {count:>8} CVEs")
            
            conn.commit()
            print("\n" + "="*80)
            print("✅ MIGRATION COMPLETE")
            print("="*80)
            print("\nNext step: Update cve_routes.py to use status column filter")
            print("Change:  WHERE description NOT LIKE '%rejected%'")
            print("To:      WHERE status = 'active'")
            
    except Exception as e:
        conn.rollback()
        print(f"\n❌ Migration failed: {e}")
        raise
    finally:
        conn.close()

if __name__ == "__main__":
    migrate()
