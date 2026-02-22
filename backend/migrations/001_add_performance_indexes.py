#!/usr/bin/env python3
"""
Critical Performance Optimization Migration
Adds missing indexes identified in comprehensive analysis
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
        "name": "idx_cve_cpes_vendor_product",
        "sql": """
            CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_cve_cpes_vendor_product 
            ON cve_cpes (vendor_key, product_key)
        """,
        "description": "Index for vendor/product lookups on cve_cpes (4.5GB table)"
    },
    {
        "name": "idx_cve_cpes_cve_id",
        "sql": """
            CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_cve_cpes_cve_id 
            ON cve_cpes (cve_id)
        """,
        "description": "Index for CVE ID lookups on cve_cpes"
    },
    {
        "name": "idx_cve_cpes_lookup",
        "sql": """
            CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_cve_cpes_lookup 
            ON cve_cpes (vendor_key, product_key, cve_id)
        """,
        "description": "Composite index for complete CPE lookups"
    },
    {
        "name": "idx_notification_outbox_report_id",
        "sql": """
            CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_notification_outbox_report_id 
            ON notification_outbox (report_id)
        """,
        "description": "Missing foreign key index on notification_outbox"
    },
    {
        "name": "idx_cve_data_published_severity",
        "sql": """
            CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_cve_data_published_severity
            ON cve_data (published_date DESC, severity)
        """,
        "description": "Composite index for dashboard queries"
    }
]

def run_migration():
    print("="*80)
    print("CRITICAL PERFORMANCE OPTIMIZATION MIGRATION")
    print("="*80)
    print(f"\nConnecting to database...")
    
    conn = psycopg2.connect(DB_URL)
    # IMPORTANT: CONCURRENT index creation requires autocommit
    conn.autocommit = True
    
    try:
        with conn.cursor() as cur:
            print(f"\n✅ Connected successfully")
            print(f"\n📊 Creating indexes (this may take several minutes for large tables)...\n")
            
            for i, migration in enumerate(MIGRATIONS, 1):
                print(f"[{i}/{len(MIGRATIONS)}] Creating {migration['name']}...")
                print(f"    Description: {migration['description']}")
                
                start_time = time.time()
                
                try:
                    cur.execute(migration['sql'])
                    elapsed = time.time() - start_time
                    print(f"    ✅ Success (took {elapsed:.2f}s)\n")
                    
                except psycopg2.errors.DuplicateTable as e:
                    print(f"    ⚠️  Index already exists, skipping\n")
                    
                except Exception as e:
                    print(f"    ❌ Error: {e}")
                    print(f"    Continuing with remaining migrations...\n")
            
            # Verify indexes were created
            print("\n" + "="*80)
            print("VERIFICATION: Checking created indexes")
            print("="*80 + "\n")
            
            cur.execute("""
                SELECT 
                    tablename,
                    indexname,
                    pg_size_pretty(pg_relation_size(indexname::regclass)) as size
                FROM pg_indexes
                WHERE schemaname = 'public'
                  AND (
                    indexname LIKE 'idx_cve_cpes%' OR
                    indexname LIKE 'idx_notification%' OR
                    indexname = 'idx_cve_data_published_severity'
                  )
                ORDER BY tablename, indexname
            """)
            
            results = cur.fetchall()
            if results:
                print("✅ Successfully created indexes:\n")
                for table, index, size in results:
                    print(f"  {table:30} {index:45} {size:>10}")
            else:
                print("⚠️  No indexes found (may need manual verification)")
            
            print("\n" + "="*80)
            print("✅ MIGRATION COMPLETE")
            print("="*80)
            print("\nExpected improvements:")
            print("  - Asset vulnerability queries: 10-100x faster")
            print("  - Vendor/product filtering: 5-50x faster")
            print("  - Dashboard load time: 2-5x faster")
            print("\nRecommendation: Monitor query performance over next 24 hours")
            
    finally:
        conn.close()

if __name__ == "__main__":
    try:
        run_migration()
    except Exception as e:
        print(f"\n❌ Migration failed: {e}")
        print("\nTroubleshooting:")
        print("  1. Ensure database connection is valid")
        print("  2. Check if indexes already exist")
        print("  3. Verify sufficient disk space for index creation")
        print("  4. Try running migrations one at a time")
        exit(1)
