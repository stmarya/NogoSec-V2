# app/routes/fetch_nvd.py
import os
import httpx
from datetime import datetime, timedelta, timezone
from dateutil.parser import isoparse
from sqlalchemy.ext.asyncio import AsyncSession
from app.models import CVEData

NVD_URL = "https://services.nvd.nist.gov/rest/json/cves/2.0"
API_KEY = os.getenv("NVD_API_KEY")  # ✅ ambil dari environment

async def fetch_nvd_data(session: AsyncSession, days: int = 90):
    """Ambil dan simpan data CVE dari NVD."""
    # ✅ hindari datetime.utcnow() (lebih aman pakai timezone-aware)
    now = datetime.now(timezone.utc)
    start = now - timedelta(days=days)

    params = {
        "pubStartDate": start.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "pubEndDate": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "resultsPerPage": 50,
    }

    headers = {"apiKey": API_KEY} if API_KEY else {}

    async with httpx.AsyncClient(timeout=30) as client:
        res = await client.get(NVD_URL, headers=headers, params=params)

    if res.status_code != 200:
        return {"status": "error", "details": res.status_code}

    data = res.json()
    vulnerabilities = data.get("vulnerabilities", [])

    changed = False

    for item in vulnerabilities:
        cve = item["cve"]
        cve_id = cve["id"]
        desc = cve["descriptions"][0]["value"] if cve.get("descriptions") else ""
        published = isoparse(cve["published"])
        modified = isoparse(cve["lastModified"])

        score = 0.0
        severity = "UNKNOWN"
        metrics = cve.get("metrics", {}).get("cvssMetricV31", [])
        if metrics:
            score = metrics[0]["cvssData"]["baseScore"]
            severity = metrics[0]["cvssData"]["baseSeverity"]

        existing = await session.get(CVEData, cve_id)
        if not existing:
            session.add(CVEData(
                id=cve_id,
                published_date=published,
                last_modified=modified,
                description=desc,
                severity=severity,
                cvss_score=score,
                source="NVD"
            ))
            changed = True
        else:
            existing.last_modified = modified
            existing.description = desc
            existing.severity = severity
            existing.cvss_score = score
            existing.source = "NVD"
            changed = True

    if changed:
        await session.commit()

    return {"status": "done", "days": days}
