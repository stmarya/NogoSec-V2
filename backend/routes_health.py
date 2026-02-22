# backend/routes_health.py

from typing import Any, Dict, List, Tuple

from fastapi import APIRouter, Request
from fastapi.routing import APIRoute

# Router ini akan muncul sebagai:
#   GET /api/system/routes-health
router = APIRouter(prefix="/api/system", tags=["system-routes"])

# Daftar "kontrak" route yang WAJIB ada.
# Field "required": jika False → optional (tidak bikin ok=False kalau hilang).
EXPECTED_ROUTES: List[Dict[str, Any]] = [
    # --- CORE ---
    {"id": "health", "module": "core", "method": "GET", "path": "/health"},
    {"id": "metrics", "module": "core", "method": "GET", "path": "/metrics"},
    {
        "id": "openapi",
        "module": "core",
        "method": "GET",
        "path": "/openapi.json",
        "required": False,  # optional
    },

    # --- AUTH ---
    {"id": "auth_login", "module": "auth", "method": "POST", "path": "/api/auth/login"},
    {"id": "auth_google", "module": "auth", "method": "POST", "path": "/api/auth/google"},
    {"id": "auth_me", "module": "auth", "method": "GET", "path": "/api/auth/me"},
    {"id": "auth_rbac_me", "module": "auth", "method": "GET", "path": "/api/auth/rbac-me"},
    {"id": "auth_me_tenants", "module": "auth", "method": "GET", "path": "/api/auth/me-tenants"},

    # --- TENANTS ---
    {"id": "tenants_list", "module": "tenants", "method": "GET", "path": "/api/tenants"},
    {"id": "tenants_memberships", "module": "tenants", "method": "GET", "path": "/api/tenants/memberships"},

    # --- NOTIFICATIONS ---
    {"id": "notifications_list", "module": "notifications", "method": "GET", "path": "/api/notifications"},
    {"id": "notifications_counts", "module": "notifications", "method": "GET", "path": "/api/notifications/counts"},
    {"id": "notifications_recent", "module": "notifications", "method": "GET", "path": "/api/notifications/recent"},

    # --- CVE ---
    {"id": "cves_count", "module": "cves", "method": "GET", "path": "/api/cves/count"},
    {"id": "cves_severity_stats", "module": "cves", "method": "GET", "path": "/api/cves/severity-stats"},
    {"id": "cves_trend", "module": "cves", "method": "GET", "path": "/api/cves/trend"},
    {"id": "cves_recent", "module": "cves", "method": "GET", "path": "/api/cves/recent"},
    {"id": "cves_updates", "module": "cves", "method": "GET", "path": "/api/cves/updates"},
    {
        "id": "cves_analytics_severity",
        "module": "cves",
        "method": "GET",
        "path": "/api/cves/analytics/severity-distribution",
    },
    {
        "id": "cves_analytics_assets_severity",
        "module": "cves",
        "method": "GET",
        "path": "/api/cves/analytics/assets/severity",
    },
    {"id": "cves_enrich_api", "module": "cves", "method": "GET", "path": "/api/cves/enrich/{cve_id}"},
    {"id": "cves_enrich_compat", "module": "cves", "method": "GET", "path": "/api/cve/enrich/{cve_id}"},

    # --- RANSOMWARE ---
    {"id": "ransomware_stats_latest", "module": "ransomware", "method": "GET", "path": "/api/ransomware/stats/latest"},
    {"id": "ransomware_victims", "module": "ransomware", "method": "GET", "path": "/api/ransomware/victims"},

    # --- LEAKS ---
    {"id": "leaks_list", "module": "leaks", "method": "GET", "path": "/leaks"},
    {"id": "leaks_stats_summary", "module": "leaks", "method": "GET", "path": "/stats/leaks/summary"},
    {"id": "leaks_stats_trend", "module": "leaks", "method": "GET", "path": "/stats/leaks/trend"},
    {"id": "leaks_stats_breakdown", "module": "leaks", "method": "GET", "path": "/stats/leaks/breakdown"},
    {"id": "leaks_health", "module": "leaks", "method": "GET", "path": "/health-leaks"},

    # --- ASSETS ---
    {"id": "assets_list", "module": "assets", "method": "GET", "path": "/api/assets"},
    {"id": "assets_summary_detail", "module": "assets", "method": "GET", "path": "/api/assets/summary/detail"},
    {"id": "assets_health", "module": "assets", "method": "GET", "path": "/api/assets/health"},

    # --- REPORTS ---
    {"id": "reports_kpis", "module": "reports", "method": "GET", "path": "/reports/kpis"},
    {"id": "reports_trend", "module": "reports", "method": "GET", "path": "/reports/trend"},
    {"id": "reports_severity_dist", "module": "reports", "method": "GET", "path": "/reports/severity-dist"},
    {"id": "reports_summary", "module": "reports", "method": "GET", "path": "/reports/summary"},
    {"id": "reports_asset_health", "module": "reports", "method": "GET", "path": "/reports/asset-health"},

    # --- OSINT ---
    {"id": "osint_drafts_list", "module": "osint", "method": "GET", "path": "/api/osint/drafts"},
    {"id": "osint_drafts_create", "module": "osint", "method": "POST", "path": "/api/osint/drafts"},
    {"id": "osint_scrape_get", "module": "osint", "method": "GET", "path": "/api/osint/scrape"},
    {"id": "osint_scrape_run_now", "module": "osint", "method": "POST", "path": "/api/osint/scrape/run-now-to-drafts"},
    {"id": "osint_generate_article", "module": "osint", "method": "POST", "path": "/api/osint/generate-article"},
    {
        "id": "osint_generate_article_structured",
        "module": "osint",
        "method": "POST",
        "path": "/api/osint/generate-article-structured",
    },
    {
        "id": "osint_generate_article_hybrid",
        "module": "osint",
        "method": "POST",
        "path": "/api/osint/generate-article-hybrid",
    },
    {"id": "osint_articles_list", "module": "osint", "method": "GET", "path": "/api/osint/articles"},

    # --- INTEL & SUGGEST ---
    {"id": "intel_diagnostics", "module": "intel", "method": "GET", "path": "/intel/diagnostics"},
    {"id": "intel_history", "module": "intel", "method": "GET", "path": "/intel/history"},
    {"id": "suggest_vendors", "module": "suggest", "method": "GET", "path": "/suggest/vendors"},
    {"id": "suggest_products", "module": "suggest", "method": "GET", "path": "/suggest/products"},
    {"id": "suggest_versions", "module": "suggest", "method": "GET", "path": "/suggest/versions"},
]


def _build_registered_map(request: Request) -> Dict[Tuple[str, str], APIRoute]:
    """
    Bangun map (method, path) -> APIRoute dari app.routes.
    """
    app = request.app
    registered: Dict[Tuple[str, str], APIRoute] = {}

    for route in app.routes:
        if isinstance(route, APIRoute):
            for method in route.methods:
                if method == "HEAD":
                    continue
                key = (method.upper(), route.path)
                registered[key] = route

    return registered


def _list_extra_routes(
    request: Request,
    expected_keys: set[Tuple[str, str]],
) -> List[Dict[str, Any]]:
    """
    Temukan route yang TERDAFTAR di FastAPI tapi tidak ada di EXPECTED_ROUTES.
    Hanya untuk info (tidak mempengaruhi field "ok").
    """
    extras: List[Dict[str, Any]] = []
    app = request.app

    skip_prefixes = (
        "/docs",
        "/redoc",
        "/openapi",
        "/static",
        "/public",
    )

    for route in app.routes:
        if not isinstance(route, APIRoute):
            continue

        for method in route.methods:
            if method == "HEAD":
                continue

            path = route.path
            key = (method.upper(), path)

            # skip yang memang sengaja tidak dipantau
            if path.startswith(skip_prefixes):
                continue

            # kalau sudah ada di kontrak, bukan "extra"
            if key in expected_keys:
                continue

            extras.append(
                {
                    "method": method.upper(),
                    "path": path,
                    "route_name": route.name,
                    "tags": route.tags,
                }
            )

    # sort biar stabil
    extras.sort(key=lambda x: (x["path"], x["method"]))
    return extras


@router.get("/routes-health")
async def get_routes_health(request: Request) -> Dict[str, Any]:
    """
    Mengembalikan status:
    - apakah route-route penting masih terdaftar di FastAPI (results + missing)
    - apakah ada route ekstra yang tidak ada dalam kontrak (extras)
    Ini TIDAK memanggil endpoint, hanya cek registrasi route.
    """
    registered = _build_registered_map(request)

    results: List[Dict[str, Any]] = []
    missing: List[Dict[str, Any]] = []

    expected_keys = set()

    for spec in EXPECTED_ROUTES:
        method = spec["method"].upper()
        path = spec["path"]
        required = bool(spec.get("required", True))

        key = (method, path)
        expected_keys.add(key)

        route_obj = registered.get(key)
        exists = route_obj is not None

        item = {
            "id": spec["id"],
            "module": spec.get("module"),
            "method": method,
            "path": path,
            "required": required,
            "exists": exists,
            "route_name": route_obj.name if route_obj else None,
        }
        results.append(item)

        if required and not exists:
            missing.append(item)

    extras = _list_extra_routes(request, expected_keys)

    return {
        "ok": len(missing) == 0,
        "missing_count": len(missing),
        "extra_count": len(extras),
        "results": results,
        "missing": missing,
        "extras": extras,
    }
