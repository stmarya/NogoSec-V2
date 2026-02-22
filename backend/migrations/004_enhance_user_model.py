#backend/migrations/004_enhance_user_model.py
"""
Migration: Add last_login_ip to users table
"""
import os
import time
import psycopg2
from urllib.parse import urlparse
from dotenv import load_dotenv

# Load .env file
load_dotenv()

# Get DB URL from env (prefer SYNC version)
DB_URL = os.getenv("DATABASE_URL_SYNC") or os.getenv("DATABASE_URL")
if not DB_URL:
    raise RuntimeError("DATABASE_URL or DATABASE_URL_SYNC not set")

# Remove +asyncpg if present
if "+asyncpg" in DB_URL:
    DB_URL = DB_URL.replace("+asyncpg", "")

SQL_MIGRATION = """
-- Add last_login_ip column if not exists
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_name = 'users' AND column_name = 'last_login_ip'
    ) THEN
        ALTER TABLE users ADD COLUMN last_login_ip VARCHAR(45);
        RAISE NOTICE 'Added last_login_ip column';
    ELSE
        RAISE NOTICE 'last_login_ip column already exists';
    END IF;
END $$;

-- Rename is_totp_enabled to mfa_enabled for consistency (if needed)
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_name = 'users' AND column_name = 'is_totp_enabled'
    ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_name = 'users' AND column_name = 'mfa_enabled'
    ) THEN
        ALTER TABLE users RENAME COLUMN is_totp_enabled TO mfa_enabled;
        RAISE NOTICE 'Renamed is_totp_enabled to mfa_enabled';
    ELSE
        RAISE NOTICE 'mfa_enabled column already exists or is_totp_enabled not found';
    END IF;
END $$;

-- Ensure default values
UPDATE users SET mfa_enabled = false WHERE mfa_enabled IS NULL;
"""

def run_migration():
    print("="*60)
    print("USER MODEL ENHANCEMENT MIGRATION")
    print("="*60)
    print(f"\nConnecting to database...")
    
    conn = psycopg2.connect(DB_URL)
    conn.autocommit = True
    
    try:
        with conn.cursor() as cur:
            print(f"\n[OK] Connected successfully")
            print(f"\n[INFO] Running migration...\n")
            
            start_time = time.time()
            
            try:
                cur.execute(SQL_MIGRATION)
                elapsed = time.time() - start_time
                print(f"[OK] Migration completed (took {elapsed:.2f}s)\n")
                
            except Exception as e:
                print(f"[ERROR] Migration error: {e}")
                raise
            
            # Verify changes
            print("\n" + "="*60)
            print("VERIFICATION")
            print("="*60 + "\n")
            
            # Check last_login_ip column
            cur.execute("""
                SELECT column_name, data_type 
                FROM information_schema.columns 
                WHERE table_name = 'users' AND column_name = 'last_login_ip'
            """)
            if cur.fetchone():
                print("[OK] users.last_login_ip column exists")
            else:
                print("[ERROR] users.last_login_ip column NOT found")
            
            # Check mfa_enabled column
            cur.execute("""
                SELECT column_name, data_type 
                FROM information_schema.columns 
                WHERE table_name = 'users' AND column_name = 'mfa_enabled'
            """)
            if cur.fetchone():
                print("[OK] users.mfa_enabled column exists")
            else:
                print("[WARN] users.mfa_enabled column NOT found (may still be is_totp_enabled)")
            
            print("\n" + "="*60)
            print("[OK] MIGRATION COMPLETE")
            print("="*60)
            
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
