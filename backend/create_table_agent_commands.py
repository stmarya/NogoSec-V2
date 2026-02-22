"""
Create agent_commands table using synchronous database connection.
This script uses the same database settings as the main application.
"""
import os
import sys

# Try to import psycopg2
try:
    import psycopg2
    from psycopg2.extensions import ISOLATION_LEVEL_AUTOCOMMIT
except ImportError:
    print("ERROR: psycopg2 not installed!")
    print("Install it with: pip install psycopg2-binary")
    sys.exit(1)

# Database connection details (adjust if needed)
DB_CONFIG = {
    'host': 'localhost',
    'port': 5432,
    'database': 'ctidb',
    'user': 'postgres',
    'password': 'postgres'
}

def create_table():
    """Create the agent_commands table."""
    
    print("Connecting to database...")
    print(f"Host: {DB_CONFIG['host']}")
    print(f"Database: {DB_CONFIG['database']}")
    print(f"User: {DB_CONFIG['user']}")
    print("-" * 60)
    
    try:
        # Connect to database
        conn = psycopg2.connect(**DB_CONFIG)
        conn.set_isolation_level(ISOLATION_LEVEL_AUTOCOMMIT)
        cursor = conn.cursor()
        
        print("\n1. Creating agent_commands table...")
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
        print("   ✓ Table created successfully!")
        
        print("\n2. Creating indexes...")
        cursor.execute("""
            CREATE INDEX IF NOT EXISTS idx_agent_commands_agent_id 
            ON agent_commands(agent_id);
        """)
        print("   ✓ Index idx_agent_commands_agent_id created!")
        
        cursor.execute("""
            CREATE INDEX IF NOT EXISTS idx_agent_commands_status 
            ON agent_commands(status);
        """)
        print("   ✓ Index idx_agent_commands_status created!")
        
        # Verify table exists
        print("\n3. Verifying table...")
        cursor.execute("""
            SELECT column_name, data_type 
            FROM information_schema.columns 
            WHERE table_name = 'agent_commands'
            ORDER BY ordinal_position;
        """)
        columns = cursor.fetchall()
        
        if columns:
            print("\n   Table structure:")
            for col_name, col_type in columns:
                print(f"   - {col_name}: {col_type}")
            print(f"\n   Total columns: {len(columns)}")
        else:
            print("   ⚠ Warning: Could not verify table structure")
        
        cursor.close()
        conn.close()
        
        print("\n" + "=" * 60)
        print("✓ SUCCESS! agent_commands table is ready to use!")
        print("=" * 60)
        return True
        
    except psycopg2.OperationalError as e:
        print(f"\n✗ ERROR: Could not connect to database!")
        print(f"   {str(e)}")
        print("\nPlease check:")
        print("  1. PostgreSQL server is running")
        print("  2. Database 'ctidb' exists")
        print("  3. Username and password are correct")
        print(f"  4. Connection: postgresql://{DB_CONFIG['user']}@{DB_CONFIG['host']}:{DB_CONFIG['port']}/{DB_CONFIG['database']}")
        return False
        
    except psycopg2.Error as e:
        print(f"\n✗ ERROR: Database error!")
        print(f"   {str(e)}")
        return False
        
    except Exception as e:
        print(f"\n✗ ERROR: Unexpected error!")
        print(f"   {str(e)}")
        import traceback
        traceback.print_exc()
        return False

if __name__ == "__main__":
    print("=" * 60)
    print("  Creating agent_commands Table")
    print("=" * 60)
    
    success = create_table()
    
    if success:
        print("\nYou can now use the Agent Management features!")
        sys.exit(0)
    else:
        print("\nPlease fix the errors above and try again.")
        sys.exit(1)
