"""
Create agent_commands table using direct psycopg2.
"""
import os
import psycopg2
from psycopg2 import sql

# Database connection from environment or default
DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://postgres:postgres@localhost/ctidb")

def create_table():
    conn = psycopg2.connect(DATABASE_URL)
    cur = conn.cursor()
    
    try:
        # Create table
        cur.execute("""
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
        
        # Create indexes
        cur.execute("""
            CREATE INDEX IF NOT EXISTS idx_agent_commands_agent_id 
            ON agent_commands(agent_id);
        """)
        
        cur.execute("""
            CREATE INDEX IF NOT EXISTS idx_agent_commands_status 
            ON agent_commands(status);
        """)
        
        conn.commit()
        print("✓ agent_commands table created successfully!")
        
    except Exception as e:
        conn.rollback()
        print(f"✗ Error: {e}")
    finally:
        cur.close()
        conn.close()

if __name__ == "__main__":
    create_table()
