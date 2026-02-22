import asyncio
import json
import uuid
import os
import sys
import argparse
import requests
from dataclasses import dataclass, asdict
from typing import List, Optional

from sqlalchemy import text

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.database import AsyncSessionLocal
from app.security import create_access_token, create_refresh_token, hash_password


BASE_URL = "http://127.0.0.1:8000"


@dataclass
class CheckResult:
    name: str
    ok: bool
    detail: str = ""


def _short(v: object, limit: int = 240) -> str:
    s = str(v)
    return s if len(s) <= limit else s[:limit] + "..."


class AuthSecurityRegression:
    def __init__(self, base_url: str = BASE_URL):
        self.base_url = base_url.rstrip("/")
        self.results: List[CheckResult] = []
        self._created_user_id: Optional[int] = None
        self._created_sid: Optional[str] = None

    def add(self, name: str, ok: bool, detail: object = "") -> None:
        self.results.append(CheckResult(name=name, ok=bool(ok), detail=_short(detail)))

    async def _seed_user_and_session(self):
        uname = f"qa_logout_{uuid.uuid4().hex[:8]}"
        email = f"{uname}@example.local"
        pwd = f"Qa{uuid.uuid4().hex[:10]}!"

        async with AsyncSessionLocal() as session:
            project_id = (
                await session.execute(
                    text("SELECT project_id FROM users WHERE project_id IS NOT NULL ORDER BY id LIMIT 1")
                )
            ).scalar()
            if project_id is None:
                project_id = "default"

            await session.execute(
                text(
                    """
                    INSERT INTO users (
                        username, email, name, password_hash,
                        is_active, is_superuser, project_id,
                        provider, mfa_enabled, failed_login_attempts,
                        is_deleted, login_history
                    ) VALUES (
                        :u, :e, :n, :p,
                        true, false, :pid,
                        'local', false, 0,
                        false, '[]'::json
                    )
                    """
                ),
                {
                    "u": uname,
                    "e": email,
                    "n": "QA Logout User",
                    "p": hash_password(pwd),
                    "pid": project_id,
                },
            )

            uid = (
                await session.execute(
                    text("SELECT id FROM users WHERE username=:u ORDER BY id DESC LIMIT 1"),
                    {"u": uname},
                )
            ).scalar()
            if uid is None:
                raise RuntimeError("Failed to resolve created QA user id")

            sid = str(uuid.uuid4())
            await session.execute(
                text(
                    """
                    INSERT INTO user_sessions (user_id, session_id, user_agent, ip, created_at, last_seen_at, revoked_at)
                    VALUES (:uid, :sid, :ua, :ip, now(), now(), NULL)
                    """
                ),
                {"uid": uid, "sid": sid, "ua": "qa-script", "ip": "127.0.0.1"},
            )
            await session.commit()

        self._created_user_id = int(uid)
        self._created_sid = sid

        access_token = create_access_token(sub=str(uid), sid=sid, email=email, name="QA Logout User")
        refresh_token = create_refresh_token(sub=str(uid), sid=sid, email=email, name="QA Logout User")
        return access_token, refresh_token

    async def _cleanup(self):
        if not self._created_user_id:
            return
        async with AsyncSessionLocal() as session:
            await session.execute(text("DELETE FROM user_sessions WHERE user_id = :uid"), {"uid": self._created_user_id})
            await session.execute(text("DELETE FROM users WHERE id = :uid"), {"uid": self._created_user_id})
            await session.commit()

    def run_captcha_suite(self):
        login_url = f"{self.base_url}/api/auth/login"

        r1 = requests.post(
            login_url,
            data={"username": "x", "password": "y", "captcha": "testing-bypass-token"},
            timeout=10,
        )
        self.add("captcha_bypass_token_rejected", r1.status_code == 400, f"status={r1.status_code}")

        r2 = requests.post(
            login_url,
            data={"username": "x", "password": "y"},
            headers={"X-Turnstile-Response": "testing-bypass-token"},
            timeout=10,
        )
        self.add("captcha_header_only_rejected", r2.status_code == 400, f"status={r2.status_code}")

        r3 = requests.post(
            login_url,
            data={"username": "x", "password": "y"},
            timeout=10,
        )
        self.add("captcha_missing_rejected", r3.status_code == 400, f"status={r3.status_code}")

    async def run_logout_session_suite(self):
        access_token, refresh_token = await self._seed_user_and_session()

        sess = requests.Session()
        sess.cookies.set("rt", refresh_token, domain="127.0.0.1", path="/")

        r_before = sess.post(f"{self.base_url}/api/auth/refresh", timeout=10)
        self.add("refresh_before_logout_ok", r_before.status_code == 200, f"status={r_before.status_code}")

        r_logout = sess.post(
            f"{self.base_url}/api/auth/logout",
            headers={"Authorization": "Bearer invalid.token.here"},
            timeout=10,
        )
        self.add("logout_idempotent_on_invalid_access", r_logout.status_code == 200, f"status={r_logout.status_code}")

        r_after = requests.post(
            f"{self.base_url}/api/auth/refresh",
            cookies={"rt": refresh_token},
            timeout=10,
        )
        self.add(
            "refresh_old_cookie_after_logout_rejected",
            r_after.status_code == 401,
            f"status={r_after.status_code}",
        )

        r_rbac = requests.get(
            f"{self.base_url}/api/auth/rbac-me",
            headers={"Authorization": f"Bearer {access_token}"},
            timeout=10,
        )
        self.add("rbac_after_logout_rejected", r_rbac.status_code == 401, f"status={r_rbac.status_code}")

    def summary(self):
        failed = [r for r in self.results if not r.ok]
        payload = {
            "results": [asdict(r) for r in self.results],
            "failed_count": len(failed),
        }
        print(json.dumps(payload, indent=2))
        return len(failed) == 0


async def _main(base_url: str, health_timeout: int):
    runner = AuthSecurityRegression(base_url=base_url)

    try:
        health = requests.get(f"{runner.base_url}/api/auth/public-key", timeout=health_timeout)
        runner.add("backend_reachable", health.status_code in (200, 204), f"status={health.status_code}")
    except Exception as exc:
        runner.add("backend_reachable", False, f"error={exc}")
        print(json.dumps({"results": [asdict(r) for r in runner.results], "failed_count": 1}, indent=2))
        raise SystemExit(1)

    runner.run_captcha_suite()
    await runner.run_logout_session_suite()
    await runner._cleanup()

    ok = runner.summary()
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Manual auth security regression runner")
    parser.add_argument("--base-url", default=os.getenv("BASE_URL", BASE_URL), help="API base URL, default http://127.0.0.1:8000")
    parser.add_argument("--health-timeout", type=int, default=8, help="Timeout (seconds) for backend reachability check")
    args = parser.parse_args()

    asyncio.run(_main(base_url=str(args.base_url), health_timeout=int(args.health_timeout)))
