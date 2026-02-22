# utils_priority.py
from datetime import date

def priority_score(sev_counts, kev: bool, epss: float, internet_facing: bool, criticality: str, oldest_days: int, patch_status: str) -> int:
    sev_score = 3*sev_counts.get("CRITICAL",0) + 2*sev_counts.get("HIGH",0) + 1*sev_counts.get("MEDIUM",0)
    exposure = 1 if internet_facing else 0
    business = 1 if (criticality or "").lower()=="high" else (0.5 if (criticality or "").lower()=="medium" else 0.2)
    age_norm = min(1, (oldest_days or 0)/90)
    mitigation = 0.5 if (patch_status or "").lower()=="up-to-date" else 0
    raw = 0.4*min(1, sev_score/6) + 0.2*(1 if kev else 0) + 0.15*(epss or 0) + 0.15*exposure + 0.1*age_norm + 0.15*business - 0.1*mitigation
    return max(0, min(100, round(raw*100)))

def sla_days(env: str, top_sev: str):
    env = (env or "").lower()
    sev = (top_sev or "LOW").upper()
    if env=="prod":
        return {"CRITICAL":7, "HIGH":14, "MEDIUM":30, "LOW":60}.get(sev, 60)
    return {"CRITICAL":14, "HIGH":30, "MEDIUM":45, "LOW":90}.get(sev, 90)
