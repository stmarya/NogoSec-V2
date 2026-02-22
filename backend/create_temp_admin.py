import asyncio
import sys
import os

# Add parent dir to path so we can import app
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from sqlalchemy import select, text
from app.database import AsyncSessionLocal
from app.models.user import User
from app.tenant import Tenant, TenantMembership
from app.security import hash_password

async def main():
    async with AsyncSessionLocal() as session:
        print("[*] Checking Tenant...")
        # 1. Create/Get Tenant
        tenant = (await session.execute(select(Tenant).where(Tenant.slug == "temp-verification-tenant"))).scalar_one_or_none()
        if not tenant:
            tenant = Tenant(name="Temp Verification Tenant", slug="temp-verification-tenant")
            session.add(tenant)
            await session.commit()
            await session.refresh(tenant)
            print(f"[+] Created tenant: {tenant.slug} (ID: {tenant.id})")
        else:
            print(f"[*] Using tenant: {tenant.slug} (ID: {tenant.id})")

        print("[*] Checking User...")
        # 2. Create/Get User
        user = (await session.execute(select(User).where(User.username == "temp_admin"))).scalar_one_or_none()
        if not user:
            try:
                print("[*] Creating user via ORM...")
                new_user = User(
                    username="temp_admin",
                    email="temp_admin@nogo.id",
                    name="Temp Admin",
                    password_hash=hash_password("temp_admin"),
                    is_active=True,
                    is_superuser=True
                )
                session.add(new_user)
                await session.flush() # flush to get ID and catch DB errors
                await session.refresh(new_user)
                user = new_user
                print(f"[+] Created user: {user.username} (ID: {user.id})")
            except Exception as e:
                print(f"[-] ORM Insert failed: {e}")
                raise e
        else:
            # Update password and superuser status
            user.password_hash = hash_password("temp_admin")
            user.is_superuser = True
            await session.commit()
            print(f"[*] Updated user: {user.username}")

        print("[*] Checking Membership...")
        # 3. Add Key Membership
        mem = (await session.execute(select(TenantMembership).where(
            TenantMembership.user_id == user.id,
            TenantMembership.tenant_id == tenant.id
        ))).scalar_one_or_none()
        
        if not mem:
            mem = TenantMembership(user_id=user.id, tenant_id=tenant.id, role="owner")
            session.add(mem)
            await session.commit()
            print("[+] Added tenant membership")
        else:
            print("[*] Membership already exists")

import traceback

if __name__ == "__main__":
    try:
        if sys.platform == 'win32':
             asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
        asyncio.run(main())
    except Exception as e:
        print(f"[-] Error: {e}")
        traceback.print_exc()
        sys.exit(1)
