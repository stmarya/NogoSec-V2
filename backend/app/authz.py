# app/authz.py

from fastapi import Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_session
from app.auth import dep_current_user  # fungsi yang mengembalikan User (sudah valid token)
from app.services.rbac import get_user_role_and_permissions

def require_perm(perm: str):
    async def _dep(
        user = Depends(dep_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        # admin bypass
        if getattr(user, "is_superuser", False):
            return user
        r = await get_user_role_and_permissions(session, user.id, is_superuser=False)
        if perm not in set(r.permissions):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permission")
        return user
    return _dep
