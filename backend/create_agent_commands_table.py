"""
Create agent_commands table for queueing agent management commands.
"""
import asyncio
from app.database import get_async_session, engine
from sqlalchemy import text

async def create_agent_commands_table():
    """Create agent_commands table if it doesn't exist."""
    
    create_table_sql = """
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
    
    CREATE INDEX IF NOT EXISTS idx_agent_commands_agent_id ON agent_commands(agent_id);
    CREATE INDEX IF NOT EXISTS idx_agent_commands_status ON agent_commands(status);
    """
    
    async with engine.begin() as conn:
        await conn.execute(text(create_table_sql))
    
    print("✓ agent_commands table created successfully!")

if __name__ == "__main__":
    asyncio.run(create_agent_commands_table())
