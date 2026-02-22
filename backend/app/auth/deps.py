# backend/app/auth/deps.py
from typing import List, Callable
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import jwt
from app.config import SECRET_KEY, ALGORITHM

oauth2 = OAuth2PasswordBearer(tokenUrl="/auth/login")

def get_claims(token: str = Depends(oauth2)) -> dict:
    try:
        return jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")

def require_role(roles: List[str]) -> Callable[[dict], dict]:
    def dep(claims: dict = Depends(get_claims)):
        role = claims.get("role")
        if role not in roles:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"Access denied for role: {role}")
        return claims
    return dep

def require_perm(perm: str) -> Callable[[dict], dict]:
    def dep(claims: dict = Depends(get_claims)):
        perms = claims.get("permissions") or []
        if perm not in perms:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"Missing permission: {perm}")
        return claims
    return dep

def require_any_perm(perms_needed: List[str]) -> Callable[[dict], dict]:
    def dep(claims: dict = Depends(get_claims)):
        perms = set(claims.get("permissions") or [])
        if not any(p in perms for p in perms_needed):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing any of: {', '.join(perms_needed)}",
            )
        return claims
    return dep

def require_all_perms(perms_needed: List[str]) -> Callable[[dict], dict]:
    def dep(claims: dict = Depends(get_claims)):
        perms = set(claims.get("permissions") or [])
        missing = [p for p in perms_needed if p not in perms]
        if missing:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing permissions: {', '.join(missing)}",
            )
        return claims
    return dep
