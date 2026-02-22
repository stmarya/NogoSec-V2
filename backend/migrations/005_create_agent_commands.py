"""
Migration: Create agent_commands table
Based on existing migration pattern from migrations folder
"""
import os
import sys
from pathlib import Path

# Add parent directory to path
sys.path.insert(0, str(Path(__file__).parent))

try:
    import psycopg2
    from psycopg2.extensions import ISOLATION_LEVEL_AUTOCOMMIT
except ImportError:
    print("ERROR: psycopg2 not installed!")
    print("Installing psycopg2-binary...")
    import subprocess
    subprocess.check_call([sys.executable, "-m", "pip", "install", "psycopg2-binary"])
    import psycopg2
    from psycopg2.extensions import ISOLATION_LEVEL_AUTOCOMMIT

# Load environment variables
from dotenv import load_dotenv
load_dotenv()

# Get database URL (same pattern as other migrations)
DB_URL = os.getenv("DATABASE_URL_SYNC") or os.getenv("DATABASE_URL")

if not DB_URL:
    print("ERROR: DATABASE_URL or DATABASE_URL_SYNC not set in .env")
    sys.exit(1)

# Convert asyncpg to psycopg2 if needed
if "+asyncpg" in DB_URL:
    DB_URL = DB_URL.replace("+asyncpg", "")

print("=" * 70)
print("  MIGRATION: Create agent_commands table")
print("=" * 70)
print(f"Database: {DB_URL.split('@')[1] if '@' in DB_URL else 'hidden'}")
print("-" * 70)

try:
    # Connect to database
    print("\n[1] Connecting to database...")
    conn = psycopg2.connect(DB_URL)
    conn.set_isolation_level(ISOLATION_LEVEL_AUTOCOMMIT)
    cursor = conn.cursor()
    print("    ✓ Connected successfully")
    
    # Create table
    print("\n[2] Creating agent_commands table...")
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS agent_commands (
            id SERIAL PRIMARY KEY,
            agent_id UUID NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
            command_type VARCHAR(50) NOT NULL,
            parameters JSONB,
            status VARCHAR(20) DEFAULT 'pending' NOT NULL,
            created_at TIMESTAMP DEFAULT NOW() NOT NULL,
            sent_at TIMESTAMP,
            completed_at TIMESTAMP,
            error_message TEXT
        );
    """)
    print("    ✓ Table created")
    
    # Create indexes
    print("\n[3] Creating indexes...")
    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_agent_commands_agent_id 
        ON agent_commands(agent_id);
    """)
    print("    ✓ Index: idx_agent_commands_agent_id")
    
    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_agent_commands_status 
        ON agent_commands(status);
    """)
    print("    ✓ Index: idx_agent_commands_status")
    
    # Verify table structure
    print("\n[4] Verifying table structure...")
    cursor.execute("""
        SELECT column_name, data_type, is_nullable
        FROM information_schema.columns 
        WHERE table_name = 'agent_commands'
        ORDER BY ordinal_position;
    """)
    columns = cursor.fetchall()
    
    if columns:
        print("\n    Table: agent_commands")
        print("    " + "-" * 60)
        for col_name, col_type, nullable in columns:
            null_str = "NULL" if nullable == "YES" else "NOT NULL"
            print(f"    - {col_name:<20} {col_type:<20} {null_str}")
        print("    " + "-" * 60)
        print(f"    Total columns: {len(columns)}")
    
    # Check indexes
    print("\n[5] Checking indexes...")
    cursor.execute("""
        SELECT indexname 
        FROM pg_indexes 
        WHERE tablename = 'agent_commands';
    """)
    indexes = cursor.fetchall()
    for idx in indexes:
        print(f"    ✓ {idx[0]}")
    
    cursor.close()
    conn.close()
    
    print("\n" + "=" * 70)
    print("  ✓ SUCCESS! Migration completed successfully!")
    print("=" * 70)
    print("\nThe agent_commands table is now ready to use.")
    print("You can now use Agent Management features (refresh, restart, delete).")
    
except psycopg2.OperationalError as e:
    print(f"\n✗ ERROR: Could not connect to database!")
    print(f"   {str(e)}")
    print("\nPlease check:")
    print("  1. PostgreSQL server is running")
    print("  2. .env file has correct DATABASE_URL")
    print("  3. Database exists and is accessible")
    sys.exit(1)
    
except psycopg2.Error as e:
    print(f"\n✗ ERROR: Database error!")
    print(f"   {str(e)}")
    sys.exit(1)
    
except Exception as e:
    print(f"\n✗ ERROR: Unexpected error!")
    print(f"   {str(e)}")
    import traceback
    traceback.print_exc()
    sys.exit(1)
