# backend/app/routes/notifications_test.py


from typing import Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_async_session as get_db
from app.deps.rbac import get_current_user
from app.deps.tenant import get_active_tenant
from app.services.audit import log_event

# Try to import notify helper(s); fallback to stub.
try:
    from app.services.notify import send_test as notify_send_test  # type: ignore
except Exception:
    async def notify_send_test(*args, **kwargs) -> Dict[str, Any]:
        return {"email": False, "telegram": False, "whatsapp": False, "note": "notify.send_test unavailable"}

router = APIRouter(prefix="/users/me/notifications", tags=["Notifications"])


class TestSendIn(BaseModel):
    message: Optional[str] = None
    email: Optional[bool] = None
    telegram: Optional[bool] = None
    whatsapp: Optional[bool] = None


@router.post("/test")
async def notifications_test_send(
    payload: TestSendIn,
    request: Request,
    session: AsyncSession = Depends(get_db),
    user = Depends(get_current_user),
    tenant = Depends(get_active_tenant),
):
    # Determine channels to test
    channels = {
        "email": bool(payload.email) if payload.email is not None else True,
        "telegram": bool(payload.telegram) if payload.telegram is not None else False,
        "whatsapp": bool(payload.whatsapp) if payload.whatsapp is not None else False,
    }
    message = payload.message or "This is a test notification."

    # Dispatch test (best-effort)
    try:
        result = await notify_send_test(session=session, user=user, tenant=tenant, channels=channels, message=message)
    except Exception as e:
        result = {"error": str(e)}

    await log_event(session, "notifications.test", int(user.id), int(tenant["id"]), request, {"channels": channels, "result": result})
    return {"ok": True, "result": result}
