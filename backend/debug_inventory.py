
import asyncio
from sqlalchemy import select
from app.database import AsyncSessionLocal
from app.models.agent import Agent, AgentInventory
import uuid

async def check_inventory():
    agent_id_str = "4d07f050-1a78-4491-b84b-df11c1326c26"
    agent_uuid = uuid.UUID(agent_id_str)
    
    async with AsyncSessionLocal() as session:
        # Check Agent
        stmt = select(Agent).where(Agent.agent_id == agent_uuid)
        result = await session.execute(stmt)
        agent = result.scalar_one_or_none()
        
        if not agent:
            print(f"Agent {agent_id_str} NOT FOUND found in DB.")
            return
            
        print(f"Agent found: {agent.hostname} (ID: {agent.id})")
        print(f"Tenant ID: {agent.tenant_id}")
        
        # Check Inventory
        stmt_inv = select(AgentInventory).where(AgentInventory.agent_id == agent_uuid)
        result_inv = await session.execute(stmt_inv)
        inventory = result_inv.scalars().all()
        
        print(f"Inventory Count: {len(inventory)}")
        
        # Simulate retrieval logic
        sorted_inv = sorted(inventory, key=lambda x: x.collected_at, reverse=True)[:5]
        print(f"Sorted Count: {len(sorted_inv)}")

        for i in sorted_inv:
            print(f"  - ID: {i.id}, Type: {i.inventory_type}, Date: {i.collected_at}")
            print(f"    Data Type: {type(i.data)}")
            # print(f"    Data: {i.data}") # verbose

            
if __name__ == "__main__":
    asyncio.run(check_inventory())
