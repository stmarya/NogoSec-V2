
import asyncio
import sys
import os

# Add parent dir to path so we can import app
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from app.database import AsyncSessionLocal
from app.models.agent import Agent
from sqlalchemy import select, text
import uuid

async def main():
    agent_id_str = "40176a27-9b3e-4380-9161-12fa96ba67eb"
    try:
        agent_uuid = uuid.UUID(agent_id_str)
    except ValueError:
        print(f"Invalid UUID: {agent_id_str}")
        return

    async with AsyncSessionLocal() as session:
        result = await session.execute(select(Agent).where(Agent.agent_id == agent_uuid))
        agent = result.scalar_one_or_none()
        
        if agent:
            print(f"Agent Found:")
            print(f"  ID: {agent.id}")
            print(f"  UUID: {agent.agent_id}")
            print(f"  Hostname: {agent.hostname}")
            print(f"  Tenant ID: {agent.tenant_id}")
            print(f"  Status: {agent.status}")
        else:
            print("Agent NOT found in database.")

if __name__ == "__main__":
    asyncio.run(main())
