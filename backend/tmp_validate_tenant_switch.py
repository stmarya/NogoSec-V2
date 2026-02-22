import json
import os
import requests
import psycopg2
from uuid import uuid4

from app.security import create_access_token

BASE = os.getenv("VALIDATE_BASE_URL", "http://127.0.0.1:8000")
DB_DSN = "postgresql://ctI_user:secret@localhost:5433/cti_db"
USER_ID = 5


def db_expected_counts():
    conn = psycopg2.connect(DB_DSN)
    try:
        cur = conn.cursor()
        cur.execute("SELECT tenant_id, COUNT(*) FROM assets GROUP BY tenant_id ORDER BY tenant_id")
        return {int(t): int(c) for t, c in cur.fetchall()}
    finally:
        conn.close()


def ensure_session_and_issue_token(user_id: int) -> str:
    sid = str(uuid4())
    conn = psycopg2.connect(DB_DSN)
    try:
        cur = conn.cursor()
        cur.execute(
            """
            INSERT INTO user_sessions (user_id, session_id, user_agent, ip)
            VALUES (%s, %s, %s, %s)
            """,
            (int(user_id), sid, "tenant-switch-validator", "127.0.0.1"),
        )
        conn.commit()
    finally:
        conn.close()

    return create_access_token(sub=str(user_id), sid=sid)


def read_effective_default_tenant_id(user_id: int):
    conn = psycopg2.connect(DB_DSN)
    try:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT default_tenant_id
            FROM user_settings
            WHERE user_id=%s
            ORDER BY
              CASE WHEN default_tenant_id IS NULL THEN 1 ELSE 0 END ASC,
              updated_at DESC NULLS LAST,
              created_at DESC NULLS LAST
            LIMIT 1
            """,
            (int(user_id),),
        )
        row = cur.fetchone()
        return row[0] if row else None
    finally:
        conn.close()


def memberships_for_user(user_id: int):
    conn = psycopg2.connect(DB_DSN)
    try:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT t.id, t.slug
            FROM tenant_memberships tm
            JOIN tenants t ON t.id = tm.tenant_id
            WHERE tm.user_id=%s
            ORDER BY t.id
            """,
            (int(user_id),),
        )
        return [{"id": int(tid), "slug": slug} for tid, slug in cur.fetchall()]
    finally:
        conn.close()


def main():
    expected = db_expected_counts()

    s = requests.Session()
    token = ensure_session_and_issue_token(USER_ID)
    headers = {"Authorization": f"Bearer {token}", "accept": "application/json"}

    memberships = memberships_for_user(USER_ID)
    if not memberships:
        raise RuntimeError("No memberships found in DB for validation user")

    results = []
    for m in memberships:
        tid = int(m.get("id") or m.get("tenant_id"))
        slug = str(m.get("slug") or m.get("tenant_slug") or "")

        sw = s.post(f"{BASE}/api/tenants/{tid}/set-default/{USER_ID}", headers=headers, timeout=25)

        active_tid = read_effective_default_tenant_id(USER_ID)

        ar = s.get(
            f"{BASE}/api/assets",
            headers=headers,
            params={"page": 1, "size": 200, "sort_by": "updated_at", "sort_dir": "desc"},
            timeout=25,
        )
        ar.raise_for_status()
        data = ar.json() or {}
        total = int(data.get("total") or len(data.get("items") or []))

        exp = int(expected.get(tid, 0))

        ok = (sw.status_code in (200, 204)) and (int(active_tid or 0) == tid) and (total == exp)

        results.append(
            {
                "tenant_id": tid,
                "tenant_slug": slug,
                "switch_status": sw.status_code,
                "settings_default_tenant_id": active_tid,
                "assets_total_api": total,
                "assets_expected_db": exp,
                "match": ok,
            }
        )

    print(json.dumps(results, indent=2))
    print("ALL_MATCH=", all(r["match"] for r in results))


if __name__ == "__main__":
    main()
