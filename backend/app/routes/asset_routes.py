# backend/app/routes/asset_routes.py

import logging
import json
import hashlib
import uuid
from datetime import date, datetime
from typing import Optional, Any, Dict, List

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query,
    status,
    Response,
    Request,
)
from pydantic import BaseModel, Field, ConfigDict, RootModel
from sqlalchemy import select, func, text, and_, or_, literal, case, exists, cast, String
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import inspect as sa_inspect

from app.database import get_async_session
from app.deps.tenant import get_active_tenant
from app.deps.rbac import require_perms
from app.services_refresh import refresh_asset_vulns

# ✅ Rate limiting (SlowAPI)
from app.core.limiter import limiter

# -----------------------------------------------------------------------------
# Schema (toleran terhadap ketiadaan app.schemas.asset)
# -----------------------------------------------------------------------------
try:
    from app.schemas.asset import AssetCreateSchema  # type: ignore
except Exception:

    class IdentifierSchema(BaseModel):
        type: str
        value: str
        confidence: float = 1.0

    class AssetCreateSchema(BaseModel):
        model_config = ConfigDict(from_attributes=True)
        # basic
        name: str
        vendor: str | None = None
        product: str | None = None
        version: str | None = None
        description: str | None = None
        # opsional tambahan
        environment: str | None = None
        criticality: str | None = None
        internet_facing: bool | None = None
        owner: str | None = None
        os: str | None = None
        patch_status: str | None = None
        agent_status: str | None = None
        # kompat lama
        client: str | None = None
        category: str | None = None
        # identifiers
        identifiers: List[IdentifierSchema] | None = None

# -----------------------------------------------------------------------------
# Model imports (toleran)
# -----------------------------------------------------------------------------
Asset = None
AssetCVE = None
CVEData = None
try:
    from app.models.asset import Asset as _Asset  # type: ignore
    from app.models.asset_cve import AssetCVE as _AssetCVE  # type: ignore
    from app.models import CVEData as _CVEData  # type: ignore

    Asset, AssetCVE, CVEData = _Asset, _AssetCVE, _CVEData
except Exception:
    try:
        from app.models import Asset as _Asset, AssetCVE as _AssetCVE, CVEData as _CVEData  # type: ignore

        Asset, AssetCVE, CVEData = _Asset, _AssetCVE, _CVEData
    except Exception:
        pass

# Imports for Monitored Assets Logic
from app.models.agent import Agent, AgentInventory


log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/assets", tags=["assets"])
legacy_router = router


# Helpers untuk kolom opsional
def col(model, name: str):
    return getattr(model, name, None) if model is not None else None


def _safe_ts_coalesce():
    cols = []
    for name in ("updated_at", "created_at"):
        c = col(Asset, name)
        if c is not None:
            cols.append(c)
    if not cols:
        return None
    return func.coalesce(*cols)


def _slug(s: Any) -> str:
    return str(s or "").strip().lower()


def _make_etag_from_obj(obj: Any) -> str:
    payload = json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return '"' + hashlib.md5(payload.encode("utf-8")).hexdigest() + '"'


# =============================================================================
# STATIC ENDPOINTS untuk FE filter: vendor-products, product-versions & taxonomy (ETag)
# =============================================================================
class VendorProductSchema(BaseModel):
    vendor: str
    product: str
    vendor_display: str | None = None
    product_display: str | None = None
    part: str | None = None


class TaxonomyResponse(RootModel[Dict[str, Dict[str, List[str]]]]):
    pass


@router.get("/vendor-products", response_model=List[VendorProductSchema])
@limiter.limit("120/minute")
async def vendor_products(
    request: Request,
    scope: str = Query("global"),
    response: Response = None,
    session: AsyncSession = Depends(get_async_session),
):
    sql = text(
        """
        SELECT
            pi.part            AS part,
            pi.vendor_key      AS vendor_key,
            pi.product_key     AS product_key,
            pi.vendor_display  AS vendor_display,
            pi.product_display AS product_display
        FROM product_index pi
        """
    )
    rows = (await session.execute(sql)).mappings().all()
    out: List[VendorProductSchema] = []
    seen = set()
    for r in rows:
        v = _slug(r.get("vendor_key"))
        p = _slug(r.get("product_key"))
        if not v or not p:
            continue
        key = (v, p)
        if key in seen:
            continue
        seen.add(key)
        out.append(
            VendorProductSchema(
                vendor=v,
                product=p,
                vendor_display=(r.get("vendor_display") or None),
                product_display=(r.get("product_display") or None),
                part=(r.get("part") or None),
            )
        )

    data_for_etag = [i.model_dump() for i in out]
    etag = _make_etag_from_obj(data_for_etag)
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304)
    if response is not None:
        response.headers["ETag"] = etag
        response.headers.setdefault("Cache-Control", "public, max-age=300")
    return out


@router.get("/product-versions", response_model=List[str])
@limiter.limit("120/minute")
async def product_versions(
    request: Request,
    vendor: str = Query(..., description="vendor slug (lowercase)"),
    product: str = Query(..., description="product slug (lowercase)"),
    response: Response = None,
    session: AsyncSession = Depends(get_async_session),
):
    v = vendor.strip().lower()
    p = product.strip().lower()
    sql = text(
        """
        SELECT pv.version
        FROM product_versions pv
        JOIN product_index pi ON pv.product_id = pi.id
        WHERE lower(pi.vendor_key) = :v AND lower(pi.product_key) = :p
        ORDER BY pv.version
        """
    )
    versions = (await session.execute(sql, {"v": v, "p": p})).scalars().all()

    etag = _make_etag_from_obj(versions)
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304)
    if response is not None:
        response.headers["ETag"] = etag
        response.headers.setdefault("Cache-Control", "public, max-age=300")
    return versions


@router.get("/taxonomy", response_model=TaxonomyResponse)
@limiter.limit("120/minute")
async def taxonomy(
    request: Request,
    scope: str = Query("global"),
    response: Response = None,
    session: AsyncSession = Depends(get_async_session),
):
    sql = text(
        """
        SELECT
            pi.vendor_key AS vendor_key,
            pi.product_key AS product_key,
            pv.version AS version
        FROM product_index pi
        LEFT JOIN product_versions pv ON pv.product_id = pi.id
        ORDER BY 1, 2, 3 NULLS LAST
        """
    )
    rows = (await session.execute(sql)).mappings().all()
    tree: Dict[str, Dict[str, List[str]]] = {}
    for r in rows:
        v = _slug(r.get("vendor_key"))
        p = _slug(r.get("product_key"))
        if not v or not p:
            continue
        ver = (r.get("version") or "").strip()
        tree.setdefault(v, {}).setdefault(p, [])
        if ver and ver not in tree[v][p]:
            tree[v][p].append(ver)

    for v in list(tree.keys()):
        for p in list(tree[v].keys()):
            if not tree[v][p]:
                tree[v][p] = ["*"]

    etag = _make_etag_from_obj(tree)
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304)
    if response is not None:
        response.headers["ETag"] = etag
        response.headers.setdefault("Cache-Control", "public, max-age=300")

    # Pydantic v2 friendly
    try:
        return TaxonomyResponse.model_validate(tree)
    except Exception:
        return TaxonomyResponse.parse_obj(tree)  # type: ignore


# =============================================================================
# GET /assets/analytics → Server-side calculated stats
# =============================================================================
class AssetAnalyticsResponse(BaseModel):
    stats: Dict[str, int]
    vendors: List[Dict[str, Any]]
    top_risk_assets: List[Dict[str, Any]]


@router.get("/analytics", response_model=AssetAnalyticsResponse)
@limiter.limit("30/minute")
async def get_assets_analytics(
    request: Request,
    search: Optional[str] = Query(None),
    environment: Optional[str] = Query(None),
    internet_facing: Optional[str] = Query(None),
    has_kev: Optional[str] = Query(None),
    eol: Optional[str] = Query(None),
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
    _: None = Depends(require_perms("asset.read")),
):
    """
    Returns pre-calculated analytics RESEPCTING FILTERS.
    """
    if Asset is None:
        return {"stats": {}, "vendors": [], "top_risk_assets": []}

    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        return {"stats": {}, "vendors": [], "top_risk_assets": []}

    prod_col = col(Asset, "product")
    env_col = col(Asset, "environment")

    # --- Build Filter Clauses (Shared) ---
    where_clauses = [col(Asset, "tenant_id") == tenant_id]

    if search:
        like = f"%{search.lower()}%"
        base = func.lower(col(Asset, "name")).like(like) | func.lower(col(Asset, "vendor")).like(like)
        if prod_col is not None:
            base = base | func.lower(prod_col).like(like)
        where_clauses.append(base)

    if environment and env_col is not None:
        where_clauses.append(env_col == environment)

    if internet_facing is not None and col(Asset, "internet_facing") is not None:
        s = str(internet_facing).lower()
        if s in ("1", "true", "yes"):
            where_clauses.append(col(Asset, "internet_facing") == True)  # noqa: E712
        elif s in ("0", "false", "no"):
            where_clauses.append(col(Asset, "internet_facing") == False)  # noqa: E712

    if eol is not None:
        eo_flag = str(eol).lower() in ("1", "true", "yes")
        is_eol_col = col(Asset, "is_eol") or col(Asset, "is_eos")
        eol_date_col = col(Asset, "eol_date")
        if eo_flag:
            conds = []
            if is_eol_col is not None:
                conds.append(is_eol_col == True)  # noqa: E712
            if eol_date_col is not None:
                conds.append(eol_date_col < func.now())
            if conds:
                where_clauses.append(or_(*conds))

    # --- 1) Stats ---
    is_eol_col = col(Asset, "is_eol")
    is_eos_col = col(Asset, "is_eos")
    eol_date_col = col(Asset, "eol_date")

    eol_cond_expr = literal(False)
    if is_eol_col is not None:
        eol_cond_expr = eol_cond_expr | (is_eol_col == True)
    if is_eos_col is not None:
        eol_cond_expr = eol_cond_expr | (is_eos_col == True)
    if eol_date_col is not None:
        eol_cond_expr = eol_cond_expr | (eol_date_col < func.now())

    base_where = and_(*where_clauses)

    stats_stmt = (
        select(
            func.count().label("total"),
            func.sum(case((col(Asset, "internet_facing") == True, 1), else_=0)).label("internet_facing"),
            func.sum(case((eol_cond_expr, 1), else_=0)).label("eol"),
        )
        .where(base_where)
    )

    # has_kev filter -> EXISTS subquery (agar tidak meledak group by)
    if has_kev is not None:
        s = str(has_kev).lower()
        if s in ("1", "true", "yes") and AssetCVE is not None and CVEData is not None:
            sub_kev = (
                select(1)
                .select_from(AssetCVE)
                .join(CVEData, col(AssetCVE, "cve_id") == col(CVEData, "id"))
                .where(
                    and_(
                        col(AssetCVE, "asset_id") == col(Asset, "id"),
                        col(CVEData, "known_exploited") == True,  # noqa: E712
                    )
                )
            )
            base_where = and_(base_where, exists(sub_kev))
            stats_stmt = (
                select(
                    func.count().label("total"),
                    func.sum(case((col(Asset, "internet_facing") == True, 1), else_=0)).label("internet_facing"),
                    func.sum(case((eol_cond_expr, 1), else_=0)).label("eol"),
                )
                .where(base_where)
            )

    stats_row = (await session.execute(stats_stmt)).mappings().first() or {}

    stats = {
        "total": int(stats_row.get("total") or 0),
        "internet_facing": int(stats_row.get("internet_facing") or 0),
        "eol": int(stats_row.get("eol") or 0),
        "with_cves": 0,
    }

    if AssetCVE is not None:
        cve_count_stmt = (
            select(func.count(func.distinct(col(AssetCVE, "asset_id"))))
            .join(Asset, col(Asset, "id") == col(AssetCVE, "asset_id"))
            .where(base_where)
        )
        stats["with_cves"] = (await session.execute(cve_count_stmt)).scalar() or 0

    # --- 2) Top Vendors ---
    vendor_stmt = (
        select(col(Asset, "vendor"), func.count().label("count"))
        .where(base_where)
        .group_by(col(Asset, "vendor"))
        .order_by(func.count().desc())
        .limit(10)
    )
    vendor_rows = (await session.execute(vendor_stmt)).all()
    vendors = [{"name": r[0] or "Unknown", "value": r[1]} for r in vendor_rows]

    # --- 3) Top Risk Assets ---
    stmt = (
        select(
            col(Asset, "id").label("id"),
            col(Asset, "uuid").label("uuid"),
            col(Asset, "name").label("name"),
            col(Asset, "vendor").label("vendor"),
            (col(Asset, "product") if col(Asset, "product") is not None else literal(None)).label("product"),
            col(Asset, "version").label("version"),
            (col(Asset, "criticality") if col(Asset, "criticality") is not None else literal(None)).label(
                "criticality"
            ),
            (col(Asset, "internet_facing") if col(Asset, "internet_facing") is not None else literal(None)).label(
                "internet_facing"
            ),
        )
        .where(base_where)
    )

    critical_expr = literal(0)
    high_expr = literal(0)
    kev_expr = literal(0)

    if AssetCVE is not None and CVEData is not None:
        stmt = stmt.outerjoin(AssetCVE, col(AssetCVE, "asset_id") == col(Asset, "id"))
        stmt = stmt.outerjoin(CVEData, col(AssetCVE, "cve_id") == col(CVEData, "id"))

        sev_up = func.upper(func.coalesce(col(CVEData, "severity"), literal("UNKNOWN")))
        critical_expr = func.sum(case((sev_up == "CRITICAL", 1), else_=0))
        high_expr = func.sum(case((sev_up == "HIGH", 1), else_=0))
        kev_flag = col(CVEData, "known_exploited")
        if kev_flag is not None:
            kev_expr = func.sum(case((kev_flag == True, 1), else_=0))  # noqa: E712

    stmt = stmt.add_columns(
        critical_expr.label("cve_critical"),
        high_expr.label("cve_high"),
        kev_expr.label("cve_kev"),
    )

    risk_group_cols = [col(Asset, "id"), col(Asset, "name"), col(Asset, "vendor"), col(Asset, "version")]
    if col(Asset, "product") is not None:
        risk_group_cols.append(col(Asset, "product"))
    if col(Asset, "criticality") is not None:
        risk_group_cols.append(col(Asset, "criticality"))
    if col(Asset, "internet_facing") is not None:
        risk_group_cols.append(col(Asset, "internet_facing"))

    stmt = stmt.group_by(*risk_group_cols)

    crit_case = case(
        (func.upper(col(Asset, "criticality")) == "HIGH", 30),
        (func.upper(col(Asset, "criticality")) == "MEDIUM", 15),
        (func.upper(col(Asset, "criticality")) == "LOW", 5),
        else_=0,
    )
    if_case = case((col(Asset, "internet_facing") == True, 20), else_=0)  # noqa: E712

    risk_score_expr = (critical_expr * 40) + (high_expr * 10) + (kev_expr * 100) + if_case + crit_case
    stmt = stmt.order_by(risk_score_expr.desc()).limit(5)

    risk_rows = (await session.execute(stmt)).mappings().all()

    top_risk_assets = []
    for r in risk_rows:
        c_crit = int(r["cve_critical"] or 0)
        c_high = int(r["cve_high"] or 0)
        c_kev = int(r["cve_kev"] or 0)

        score = (c_crit * 10) + (c_high * 2) + (c_kev * 20)
        if r["internet_facing"]:
            score += 10
        crit_str = str(r["criticality"] or "").upper()
        if crit_str == "HIGH":
            score += 15
        elif crit_str == "MEDIUM":
            score += 5

        top_risk_assets.append(
            {
                "id": r["id"],
                "uuid": r.get("uuid"),
                "name": r["name"],
                "vendor": r["vendor"],
                "product": r.get("product"),
                "version": r["version"],
                "cnt_critical": c_crit,
                "cnt_high": c_high,
                "cnt_kev": c_kev,
                "risk_score": min(score, 100),
            }
        )

    return {"stats": stats, "vendors": vendors, "top_risk_assets": top_risk_assets}


# =============================================================================
# GET /assets  → list + cve_stats
# =============================================================================
@router.get("")
@limiter.limit("60/minute")
async def get_assets(
    request: Request,
    page: int = Query(1, ge=1),
    size: int = Query(10, ge=1, le=200),
    search: Optional[str] = Query(None),
    sort_by: str = Query("updated_at"),
    sort_dir: str = Query("desc"),
    environment: Optional[str] = Query(None),
    internet_facing: Optional[str] = Query(None),
    has_kev: Optional[str] = Query(None),
    eol: Optional[str] = Query(None),
    monitored_only: Optional[str] = Query(None),
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
    _: None = Depends(require_perms("asset.read")),
):
    if Asset is None:
        return {"items": [], "total": 0}

    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        return {"items": [], "total": 0}

    prod_col = col(Asset, "product")
    env_col = col(Asset, "environment")
    crit_col = col(Asset, "criticality")

    where_clauses = [col(Asset, "tenant_id") == tenant_id]

    if search:
        like = f"%{search.lower()}%"
        base = func.lower(col(Asset, "name")).like(like) | func.lower(col(Asset, "vendor")).like(like)
        if prod_col is not None:
            base = base | func.lower(prod_col).like(like)
        where_clauses.append(base)

    if environment and env_col is not None:
        where_clauses.append(env_col == environment)

    if internet_facing is not None and col(Asset, "internet_facing") is not None:
        s = str(internet_facing).lower()
        if s in ("1", "true", "yes"):
            where_clauses.append(col(Asset, "internet_facing") == True)  # noqa: E712
        elif s in ("0", "false", "no"):
            where_clauses.append(col(Asset, "internet_facing") == False)  # noqa: E712

    if eol is not None:
        eo_flag = str(eol).lower() in ("1", "true", "yes")
        is_eol_col = col(Asset, "is_eol") or col(Asset, "is_eos")
        eol_date_col = col(Asset, "eol_date")
        if eo_flag:
            conds = []
            if is_eol_col is not None:
                conds.append(is_eol_col == True)  # noqa: E712
            if eol_date_col is not None:
                conds.append(eol_date_col < func.now())
            if conds:
                where_clauses.append(or_(*conds))

    use_heavy_count = False
    if has_kev is not None:
        s = str(has_kev).lower()
        if s in ("1", "true", "yes"):
            use_heavy_count = True

    base_where = and_(*where_clauses)

    if not use_heavy_count:
        count_stmt = select(func.count()).select_from(Asset).where(base_where)
        total = (await session.execute(count_stmt)).scalar_one() or 0
    else:
        heavy_stmt = select(col(Asset, "id")).select_from(Asset)
        if AssetCVE is not None:
            heavy_stmt = heavy_stmt.outerjoin(AssetCVE, col(AssetCVE, "asset_id") == col(Asset, "id"))
            if CVEData is not None:
                heavy_stmt = heavy_stmt.outerjoin(CVEData, col(AssetCVE, "cve_id") == col(CVEData, "id"))
        heavy_stmt = heavy_stmt.where(base_where).group_by(col(Asset, "id"))
        if CVEData is not None:
            heavy_stmt = heavy_stmt.having(
                func.sum(case((col(CVEData, "known_exploited") == True, 1), else_=0)) > 0  # noqa: E712
            )
        total = (await session.execute(select(func.count()).select_from(heavy_stmt.subquery()))).scalar_one() or 0

    ts_col = _safe_ts_coalesce()
    total_cve_expr = literal(0)
    critical_expr = literal(0)
    high_expr = literal(0)
    medium_expr = literal(0)
    low_expr = literal(0)
    kev_expr = literal(0)

    stmt = (
        select(
            col(Asset, "id").label("id"),
            col(Asset, "name").label("name"),
            col(Asset, "vendor").label("vendor"),
            (prod_col if prod_col is not None else literal(None)).label("product"),
            col(Asset, "version").label("version"),
            (env_col if env_col is not None else literal(None)).label("environment"),
            (crit_col if crit_col is not None else literal(None)).label("criticality"),
            (ts_col if ts_col is not None else literal(None)).label("updated_at"),
            col(Asset, "eol_status").label("eol_status"),
            col(Asset, "eol_date").label("eol_date"),
            col(Asset, "eol_manual").label("eol_manual"),
            col(Asset, "is_monitored").label("is_monitored"),
            (col(Asset, "linked_agent_id") if hasattr(Asset, "linked_agent_id") else literal(None)).label("linked_agent_id"),
        )
        .select_from(Asset)
    )

    if AssetCVE is not None:
        stmt = stmt.outerjoin(AssetCVE, col(AssetCVE, "asset_id") == col(Asset, "id"))
        total_cve_expr = func.count(col(AssetCVE, "cve_id"))
        if CVEData is not None:
            stmt = stmt.outerjoin(CVEData, col(AssetCVE, "cve_id") == col(CVEData, "id"))
            sev_up = func.upper(func.coalesce(col(CVEData, "severity"), literal("UNKNOWN")))
            critical_expr = func.sum(case((sev_up == "CRITICAL", 1), else_=0))
            high_expr = func.sum(case((sev_up == "HIGH", 1), else_=0))
            medium_expr = func.sum(case((sev_up == "MEDIUM", 1), else_=0))
            low_expr = func.sum(case((sev_up == "LOW", 1), else_=0))
            kev_flag = col(CVEData, "known_exploited")
            if kev_flag is not None:
                kev_expr = func.sum(case((kev_flag == True, 1), else_=0))  # noqa: E712

    stmt = stmt.add_columns(
        total_cve_expr.label("cve_total"),
        critical_expr.label("cve_critical"),
        high_expr.label("cve_high"),
        medium_expr.label("cve_medium"),
        low_expr.label("cve_low"),
        kev_expr.label("cve_kev"),
    )

    stmt = stmt.where(base_where)

    group_cols = [col(Asset, "id"), col(Asset, "name"), col(Asset, "vendor"), col(Asset, "version")]
    if prod_col is not None:
        group_cols.append(prod_col)
    if env_col is not None:
        group_cols.append(env_col)
    if crit_col is not None:
        group_cols.append(crit_col)
    is_mon_col = col(Asset, "is_monitored")
    if is_mon_col is not None:
        group_cols.append(is_mon_col)
    linked_agent_col = col(Asset, "linked_agent_id")
    if linked_agent_col is not None:
        group_cols.append(linked_agent_col)
    ts2_col = _safe_ts_coalesce()
    if ts2_col is not None:
        group_cols.append(ts2_col)
    stmt = stmt.group_by(*group_cols)

    if use_heavy_count and CVEData is not None:
        stmt = stmt.having(func.sum(case((col(CVEData, "known_exploited") == True, 1), else_=0)) > 0)  # noqa: E712

    sort_dir_is_desc = str(sort_dir).lower() == "desc"
    if sort_by == "updated_at":
        ts3_col = _safe_ts_coalesce()
        if ts3_col is not None:
            stmt = stmt.order_by(
                (ts3_col.desc() if sort_dir_is_desc else ts3_col.asc()).nullslast(),
                ((col(Asset, "id")).desc() if sort_dir_is_desc else (col(Asset, "id")).asc()),
            )
        else:
            stmt = stmt.order_by((col(Asset, "id")).desc() if sort_dir_is_desc else (col(Asset, "id")).asc())
    else:
        sort_map = {
            "name": col(Asset, "name"),
            "vendor": col(Asset, "vendor"),
            "product": (col(Asset, "product") or col(Asset, "name")),
            "version": col(Asset, "version"),
            "environment": (col(Asset, "environment") or col(Asset, "name")),
            "criticality": (col(Asset, "criticality") or col(Asset, "name")),
            "cve_count": total_cve_expr,
            "cve_high": high_expr,
            "cve_critical": critical_expr,
        }
        sc = sort_map.get(sort_by, col(Asset, "id"))
        stmt = stmt.order_by(sc.desc() if sort_dir_is_desc else sc.asc())

    stmt = stmt.limit(size).offset((page - 1) * size)

    # --- Pre-fetch Monitored Assets ---
    monitored_hostnames = set()
    monitored_agent_ids = set()
    need_monitored = monitored_only and str(monitored_only).lower() in ("1", "true", "yes")

    try:
        # 1. Get monitored definitions from Virtual Assets (category='Monitored Application')
        mon_defs = (
            await session.execute(
                select(Asset).where(
                    and_(
                        Asset.category == "Monitored Application",
                        Asset.tenant_id == tenant_id,
                        Asset.is_monitored == True
                    )
                )
            )
        ).scalars().all()

        if mon_defs:
            # Build query to find agents having these software
            inv_stmt = (
                select(Agent.agent_id, Agent.hostname, AgentInventory.data)
                .join(AgentInventory, Agent.agent_id == AgentInventory.agent_id)
                .where(AgentInventory.inventory_type.in_(["software", "full_scan"]))
                .where(Agent.tenant_id == tenant_id)
            )
            inv_rows = (await session.execute(inv_stmt)).all()

            from app.utils_version import normalize_vendor_product

            target_pairs = {(m.vendor, m.product) for m in mon_defs}

            for aid, hname, data in inv_rows:
                if not data:
                    continue

                if isinstance(data, dict):
                    software_items = ((data.get("software") or {}).get("items") or [])
                elif isinstance(data, list):
                    software_items = data
                else:
                    software_items = []

                found = False
                for item in software_items:
                    if not isinstance(item, dict):
                        continue
                    v, p = await normalize_vendor_product(
                        item.get("vendor", ""),
                        item.get("name", ""),
                        session,
                    )
                    if (v, p) in target_pairs:
                        found = True
                        break
                if found:
                    if hname:
                        monitored_hostnames.add(hname)
                    if aid:
                        monitored_agent_ids.add(str(aid))
    except Exception as exc:
        log.warning(f"Skipping monitored_software enrichment for /api/assets: {exc}")

    # --- Apply monitored_only filter (uses the is_monitored DB flag directly) ---
    need_monitored = monitored_only and str(monitored_only).lower() in ("1", "true", "yes")
    if need_monitored:
        is_mon_col = col(Asset, "is_monitored")
        if is_mon_col is not None:
            stmt = stmt.where(is_mon_col == True)  # noqa: E712
            count_stmt = select(func.count()).select_from(Asset).where(
                and_(and_(*where_clauses), is_mon_col == True)  # noqa: E712
            )
            total = (await session.execute(count_stmt)).scalar_one() or 0
        else:
            return {"items": [], "total": 0}

    rows = (await session.execute(stmt)).mappings().all()
    items = []
    for r in rows:
        c_crit = int(r.get("cve_critical") or 0)
        c_high = int(r.get("cve_high") or 0)
        c_med = int(r.get("cve_medium") or 0)
        c_low = int(r.get("cve_low") or 0)
        c_tot = int(r.get("cve_total") or 0)
        c_kev = int(r.get("cve_kev") or 0)

        # Check monitored
        linked_id = str(r.get("linked_agent_id")) if r.get("linked_agent_id") else None
        has_mon = False
        if linked_id and linked_id in monitored_agent_ids:
            has_mon = True
        elif str(r["name"]) in monitored_hostnames:
            has_mon = True

        items.append(
            {
                "id": r["id"],
                "name": r["name"],
                "vendor": r["vendor"],
                "product": r.get("product"),
                "version": r["version"],
                "environment": r.get("environment"),
                "criticality": r.get("criticality"),
                "updated_at": r.get("updated_at"),
                "eol_status": r.get("eol_status"),
                "eol_date": r.get("eol_date"),
                "eol_manual": r.get("eol_manual"),
                "is_monitored": bool(r.get("is_monitored") or False),
                "cve_count": c_tot,
                "cve_stats": {
                    "total": c_tot,
                    "critical": c_crit,
                    "high": c_high,
                    "medium": c_med,
                    "low": c_low,
                    "kev": c_kev,
                },
                "has_kev": c_kev > 0,
                "has_monitored_software": has_mon,
            }
        )
    return {"items": items, "total": int(total)}


# =============================================================================
# GET /assets/summary → Quick count dashboard badges
# =============================================================================
@router.get("/summary", response_model=Dict[str, Any])
@limiter.limit("60/minute")
async def get_assets_summary(
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
    _: None = Depends(require_perms("asset.read")),
):
    """Returns fast dashboard counts: total, monitored, with_agent, kev."""
    if Asset is None:
        return {"total": 0, "monitored": 0, "with_agent": 0, "kev": 0}

    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        return {"total": 0, "monitored": 0, "with_agent": 0, "kev": 0}

    base_w = col(Asset, "tenant_id") == tenant_id
    is_mon_col = col(Asset, "is_monitored")
    linked_col = col(Asset, "linked_agent_id")

    # Total
    total_count = (await session.execute(
        select(func.count()).select_from(Asset).where(base_w)
    )).scalar_one() or 0

    # Monitored (is_monitored = true)
    monitored_count = 0
    if is_mon_col is not None:
        monitored_count = (await session.execute(
            select(func.count()).select_from(Asset).where(
                and_(base_w, is_mon_col == True)  # noqa: E712
            )
        )).scalar_one() or 0

    # With agent (has linked_agent_id OR hostname matches an agent)
    with_agent_count = 0
    if linked_col is not None:
        with_agent_count = (await session.execute(
            select(func.count()).select_from(Asset).where(
                and_(base_w, linked_col.isnot(None))
            )
        )).scalar_one() or 0

    # KEV count (assets with at least 1 KEV CVE)
    kev_count = 0
    if AssetCVE is not None and CVEData is not None:
        try:
            kev_sub = (
                select(1)
                .select_from(AssetCVE)
                .join(CVEData, col(AssetCVE, "cve_id") == col(CVEData, "id"))
                .where(
                    and_(
                        col(AssetCVE, "asset_id") == col(Asset, "id"),
                        col(CVEData, "known_exploited") == True,  # noqa: E712
                    )
                )
            )
            kev_count = (await session.execute(
                select(func.count()).select_from(Asset).where(
                    and_(base_w, exists(kev_sub))
                )
            )).scalar_one() or 0
        except Exception as exc:
            log.warning("kev count in summary failed: %r", exc)

    return {
        "total": int(total_count),
        "monitored": int(monitored_count),
        "with_agent": int(with_agent_count),
        "kev": int(kev_count),
    }


# =============================================================================
# PATCH /assets/{id}/toggle-monitor → Toggle is_monitored flag
# =============================================================================
@router.post("/{asset_id}/toggle-monitor", response_model=Dict[str, Any])
@router.patch("/{asset_id}/toggle-monitor", response_model=Dict[str, Any])
@limiter.limit("60/minute")
async def toggle_asset_monitor(
    request: Request,
    asset_id: int,
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
    _: None = Depends(require_perms("asset.write")),
):
    """Toggle the is_monitored flag on an asset. Returns { id, is_monitored }."""
    if Asset is None:
        raise HTTPException(status_code=503, detail="Asset model unavailable")

    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        raise HTTPException(status_code=403, detail="Tenant not found")

    result = await session.execute(
        select(Asset).where(
            and_(col(Asset, "id") == asset_id, col(Asset, "tenant_id") == tenant_id)
        )
    )
    asset_obj = result.scalar_one_or_none()
    if asset_obj is None:
        raise HTTPException(status_code=404, detail="Asset not found")

    current = bool(getattr(asset_obj, "is_monitored", False) or False)
    asset_obj.is_monitored = not current
    session.add(asset_obj)
    await session.commit()
    await session.refresh(asset_obj)

    return {"id": asset_id, "is_monitored": bool(asset_obj.is_monitored)}



# =============================================================================
async def _upsert_asset_health_from_refresh(
    session: AsyncSession,
    asset_obj,
    refresh_result: Dict[str, Any],
):
    total = int(refresh_result.get("cve_total") or refresh_result.get("total") or 0)
    sev = refresh_result.get("sev") or refresh_result.get("severity") or {}
    c_crit = int(sev.get("critical") or 0)
    c_high = int(sev.get("high") or 0)
    c_med = int(sev.get("medium") or 0)
    c_low = int(sev.get("low") or 0)
    kev = bool(
        refresh_result.get("kev")
        or refresh_result.get("has_kev")
        or refresh_result.get("known_exploited")
        or False
    )

    current_version = getattr(asset_obj, "version", None)
    latest_version = refresh_result.get("latest_version") or refresh_result.get("latest") or None
    update_available = bool(
        refresh_result.get("update_available")
        or (latest_version and current_version and str(latest_version) != str(current_version))
    )
    patch_available = bool(refresh_result.get("patch_available") or False)

    priority = (1000 if kev else 0) + 100 * c_crit + 10 * c_high + max(total, 0)
    notes_json = json.dumps(refresh_result, ensure_ascii=False)

    await session.execute(
        text(
            """
            INSERT INTO asset_health
                (asset_id, last_checked, cve_total, sev_critical, sev_high, sev_medium, sev_low,
                 has_kev, current_version, latest_version, update_available, patch_available,
                 priority, notes)
            VALUES
                (:aid, now(), :tot, :c_crit, :c_high, :c_med, :c_low,
                 :kev, :curr, :latest, :upd, :patch, :prio, CAST(:notes AS jsonb))
            ON CONFLICT (asset_id) DO UPDATE SET
                last_checked = now(),
                cve_total = EXCLUDED.cve_total,
                sev_critical = EXCLUDED.sev_critical,
                sev_high = EXCLUDED.sev_high,
                sev_medium = EXCLUDED.sev_medium,
                sev_low = EXCLUDED.sev_low,
                has_kev = EXCLUDED.has_kev,
                current_version = EXCLUDED.current_version,
                latest_version = EXCLUDED.latest_version,
                update_available = EXCLUDED.update_available,
                patch_available = EXCLUDED.patch_available,
                priority = EXCLUDED.priority,
                notes = EXCLUDED.notes
            """
        ),
        {
            "aid": getattr(asset_obj, "id"),
            "tot": total,
            "c_crit": c_crit,
            "c_high": c_high,
            "c_med": c_med,
            "c_low": c_low,
            "kev": kev,
            "curr": current_version,
            "latest": latest_version,
            "upd": update_available,
            "patch": patch_available,
            "prio": priority,
            "notes": notes_json,
        },
    )


# =============================================================================
# Util mapping kolom saat CREATE
# =============================================================================
_ASSET_FIELD_ALIASES: dict[str, tuple[str, ...]] = {
    "vendor": ("vendor", "vendor_key", "vendor_name"),
    "product": ("product", "product_key", "product_name"),
    "version": ("version", "version_str"),
    "environment": ("environment", "env"),
    "criticality": ("criticality", "critical_level", "critical"),
    "internet_facing": ("internet_facing", "is_internet_facing", "internetFacing"),
    "owner": ("owner", "owner_name"),
    "description": ("description", "desc"),
    "os": ("os", "operating_system"),
    "patch_status": ("patch_status",),
    "agent_status": ("agent_status",),
    "client": ("client",),
    "category": ("category",),
    "tenant_id": ("tenant_id", "tenantId"),
}


def _asset_column_keys() -> set[str]:
    try:
        mapper = sa_inspect(Asset)
        keys = set()
        for attr in mapper.attrs:
            k = getattr(attr, "key", None)
            if k:
                keys.add(k)
        return keys
    except Exception:
        return set(name for name in dir(Asset or object()) if not name.startswith("_"))


def _pick_key(keys: set[str], candidates: tuple[str, ...]) -> str | None:
    for c in candidates:
        if c in keys:
            return c
    return None


def _coerce_bool(x) -> bool | None:
    if x is None:
        return None
    if isinstance(x, bool):
        return x
    if isinstance(x, (int, float)):
        return bool(x)
    s = str(x).strip().lower()
    if s in {"1", "true", "yes", "on"}:
        return True
    if s in {"0", "false", "no", "off"}:
        return False
    return None


# =============================================================================
# POST /assets  → create + identifiers + auto-refresh (+ optional notify)
# =============================================================================
@router.post("", response_model=AssetCreateSchema)
@limiter.limit("10/minute")
async def create_asset(
    request: Request,
    payload: AssetCreateSchema,
    refresh: bool = Query(True, description="auto-refresh vulns setelah create"),
    notify: bool = Query(False, description="kirim notifikasi jika ada temuan"),
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
    _: None = Depends(require_perms("asset.write")),
):
    if Asset is None:
        raise HTTPException(status_code=501, detail="Asset model not available yet.")

    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        raise HTTPException(status_code=400, detail="Tenant not resolved")

    keys = _asset_column_keys()
    if "name" not in keys:
        raise HTTPException(status_code=500, detail="Model Asset tidak memiliki kolom 'name'")

    data = payload.model_dump()
    kwargs: Dict[str, Any] = {"name": (data.get("name") or "").strip()}

    for field in (
        "vendor",
        "product",
        "version",
        "environment",
        "criticality",
        "owner",
        "description",
        "os",
        "patch_status",
        "agent_status",
        "client",
        "category",
    ):
        colname = _pick_key(keys, _ASSET_FIELD_ALIASES.get(field, (field,)))
        if colname and data.get(field) is not None:
            kwargs[colname] = data[field]

    col_if = _pick_key(keys, _ASSET_FIELD_ALIASES["internet_facing"])
    if col_if:
        b = _coerce_bool(data.get("internet_facing"))
        if b is not None:
            kwargs[col_if] = b

    col_tenant = _pick_key(keys, _ASSET_FIELD_ALIASES["tenant_id"])
    if col_tenant:
        kwargs[col_tenant] = tenant_id

    new = Asset(**kwargs)
    session.add(new)
    await session.flush()

    if data.get("identifiers"):
        for ide in data["identifiers"]:
            t = (ide or {}).get("type")
            v = (ide or {}).get("value")
            if not (t and v):
                continue
            conf = (ide or {}).get("confidence", 1.0)

            if str(t).lower().startswith("cpe"):
                await session.execute(
                    text(
                        "INSERT INTO asset_identifiers (asset_id, cpe23, confidence) "
                        "VALUES (:aid, :val, :conf)"
                    ),
                    {"aid": new.id, "val": v, "conf": float(conf)},
                )
            elif str(t).lower() == "purl":
                await session.execute(
                    text(
                        "INSERT INTO asset_identifiers (asset_id, purl, confidence) "
                        "VALUES (:aid, :val, :conf)"
                    ),
                    {"aid": new.id, "val": v, "conf": float(conf)},
                )

    await session.commit()
    await session.refresh(new)

    if refresh:
        try:
            result = await refresh_asset_vulns(new, session)
            await _upsert_asset_health_from_refresh(session, new, result)

            if notify:
                asset_row = (
                    await session.execute(text("SELECT * FROM assets WHERE id=:id"), {"id": new.id})
                ).mappings().first()
                if asset_row:
                    from app.notifications import emit_summary_notification  # avoid import cycle

                    await emit_summary_notification(session, asset_row, result)

            await session.commit()
        except Exception:
            log.exception("auto-refresh after create failed for asset_id=%s", new.id)

    return new


# =============================================================================
# Summary ringan (AMAN jika kolom client tidak ada)
# =============================================================================
@router.get("/summary/detail")
@limiter.limit("30/minute")
async def assets_summary_detail(
    request: Request,
    start: Optional[str] = Query(None),
    end: Optional[str] = Query(None),
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
):
    if Asset is None:
        return {"clientDetails": [], "items": []}

    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        return {"clientDetails": [], "items": []}

    total = (
        await session.execute(
            select(func.count()).select_from(Asset).where(col(Asset, "tenant_id") == tenant_id)
        )
    ).scalar_one()

    client_col = col(Asset, "client")
    if client_col is None:
        return {
            "total": int(total or 0),
            "clientDetails": [],
            "items": [],
            "summary": {"online": 0, "offline": 0, "unmanaged": 0},
            "byType": [],
            "bySeverity": [],
            "byStatus": [],
        }

    top_clients = (
        await session.execute(
            select(client_col, func.count().label("cnt"))
            .where(col(Asset, "tenant_id") == tenant_id)
            .group_by(client_col)
            .order_by(func.count().desc())
            .limit(3)
        )
    ).all()

    client_details = []
    for client, _ in top_clients:
        rows = (
            await session.execute(
                select(col(Asset, "name"), col(Asset, "version")).where(
                    client_col == client, col(Asset, "tenant_id") == tenant_id
                )
            )
        ).all()
        assets_list = [{"name": n or "-", "version": v or "-", "cves": []} for (n, v) in rows]
        client_details.append({"client": client, "assets": assets_list})

    return {
        "total": int(total or 0),
        "clientDetails": client_details,
        "items": client_details,
        "summary": {"online": 0, "offline": 0, "unmanaged": 0},
        "byType": [],
        "bySeverity": [],
        "byStatus": [],
    }


# =============================================================================
# Update/Delete
# =============================================================================
class AssetUpdateSchema(BaseModel):
    name: Optional[str] = None
    vendor: Optional[str] = None
    product: Optional[str] = None
    version: Optional[str] = None
    description: Optional[str] = None
    environment: Optional[str] = None
    criticality: Optional[str] = None
    internet_facing: Optional[bool] = None
    owner: Optional[str] = None
    os: Optional[str] = None
    patch_status: Optional[str] = None
    agent_status: Optional[str] = None
    is_outdated: Optional[bool] = None
    isOutOfDate: Optional[bool] = None
    risk_score: Optional[int] = Field(default=None, ge=0, le=100)
    riskScore: Optional[int] = Field(default=None, ge=0, le=100)
    
    # EOL Fields (Manual Override)
    eol_status: Optional[str] = None
    eol_date: Optional[str] = None
    eol_manual: Optional[bool] = None


def _norm(d: Dict[str, Any]) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    for k, v in d.items():
        if v is None:
            continue
        if k == "isOutOfDate":
            out["is_outdated"] = v
        elif k == "riskScore":
            out["risk_score"] = v
        else:
            out[k] = v
    return out


def _obj_to_dict(obj, cve_count: int = 0) -> Dict[str, Any]:
    get = lambda k, default=None: getattr(obj, k, default)
    payload = {
        "id": get("id"),
        "uuid": get("uuid"),
        "name": get("name"),
        "vendor": get("vendor"),
        "product": get("product"),
        "version": get("version"),
        "environment": get("environment"),
        "criticality": get("criticality"),
        "description": get("description"),
        "risk_score": int(get("risk_score", 0) or 0),
        "is_outdated": bool(get("is_outdated", False)),
        "cve_count": int(cve_count or 0),
        "eol_status": get("eol_status"),
        "eol_date": get("eol_date"),
        "eol_manual": get("eol_manual"),
    }
    payload["riskScore"] = payload["risk_score"]
    payload["isOutOfDate"] = payload["is_outdated"]
    return payload


async def _resolve_asset_id_by_uuid(
    session: AsyncSession,
    tenant_id: int,
    asset_uuid: str,
) -> int:
    if Asset is None:
        raise HTTPException(status_code=501, detail="Asset model not available yet.")

    try:
        normalized = str(uuid.UUID(str(asset_uuid)))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid asset UUID")

    row = (
        await session.execute(
            select(col(Asset, "id")).where(
                col(Asset, "uuid") == normalized,
                col(Asset, "tenant_id") == tenant_id,
            )
        )
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail=f"Asset {asset_uuid} not found")
    return int(row[0])


@router.get("/by-uuid/{asset_uuid}")
@limiter.limit("120/minute")
async def get_asset_by_uuid(
    request: Request,
    asset_uuid: str,
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
):
    if Asset is None:
        raise HTTPException(status_code=501, detail="Asset model not available yet.")

    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        raise HTTPException(status_code=400, detail="Tenant not resolved")

    obj = await session.execute(
        select(Asset).where(Asset.uuid == asset_uuid, col(Asset, "tenant_id") == tenant_id)
    )
    obj = obj.scalar_one_or_none()
    if not obj:
        raise HTTPException(status_code=404, detail=f"Asset {asset_uuid} not found")

    cve_cnt = 0
    if AssetCVE is not None:
        cve_cnt = (
            await session.execute(
                select(func.count()).select_from(AssetCVE).where(col(AssetCVE, "asset_id") == obj.id)
            )
        ).scalar_one()

    return _obj_to_dict(obj, cve_cnt)


@router.patch("/by-uuid/{asset_uuid}")
@limiter.limit("20/minute")
async def patch_asset_by_uuid(
    request: Request,
    asset_uuid: str,
    body: AssetUpdateSchema,
    refresh: bool = Query(False, description="re-scan setelah update"),
    notify: bool = Query(False, description="kirim notifikasi bila ada temuan"),
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
    _: None = Depends(require_perms("asset.write")),
):
    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        raise HTTPException(status_code=400, detail="Tenant not resolved")

    asset_id = await _resolve_asset_id_by_uuid(session, int(tenant_id), asset_uuid)
    return await patch_asset(request, asset_id, body, refresh, notify, session, tenant, _)


@router.put("/by-uuid/{asset_uuid}")
@limiter.limit("20/minute")
async def put_asset_by_uuid(
    request: Request,
    asset_uuid: str,
    body: AssetUpdateSchema,
    refresh: bool = Query(False, description="re-scan setelah update"),
    notify: bool = Query(False, description="kirim notifikasi bila ada temuan"),
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
    _: None = Depends(require_perms("asset.write")),
):
    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        raise HTTPException(status_code=400, detail="Tenant not resolved")

    asset_id = await _resolve_asset_id_by_uuid(session, int(tenant_id), asset_uuid)
    return await put_asset(request, asset_id, body, refresh, notify, session, tenant, _)


@router.get("/{asset_id}")
@limiter.limit("120/minute")
async def get_asset_by_id(
    request: Request,
    asset_id: int,
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
):
    if Asset is None:
        raise HTTPException(status_code=501, detail="Asset model not available yet.")

    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        raise HTTPException(status_code=400, detail="Tenant not resolved")

    obj = await session.execute(
        select(Asset).where(Asset.id == asset_id, col(Asset, "tenant_id") == tenant_id)
    )
    obj = obj.scalar_one_or_none()
    if not obj:
        raise HTTPException(status_code=404, detail=f"Asset {asset_id} not found")

    cve_cnt = 0
    if AssetCVE is not None:
        cve_cnt = (
            await session.execute(
                select(func.count()).select_from(AssetCVE).where(col(AssetCVE, "asset_id") == asset_id)
            )
        ).scalar_one()

    return _obj_to_dict(obj, cve_cnt)


@router.patch("/{asset_id}")
@limiter.limit("20/minute")
async def patch_asset(
    request: Request,
    asset_id: int,
    body: AssetUpdateSchema,
    refresh: bool = Query(False, description="re-scan setelah update"),
    notify: bool = Query(False, description="kirim notifikasi bila ada temuan"),
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
    _: None = Depends(require_perms("asset.write")),
):
    if Asset is None:
        raise HTTPException(status_code=501, detail="Asset model not available yet.")

    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        raise HTTPException(status_code=400, detail="Tenant not resolved")

    obj = await session.execute(
        select(Asset).where(Asset.id == asset_id, col(Asset, "tenant_id") == tenant_id)
    )
    obj = obj.scalar_one_or_none()
    if not obj:
        raise HTTPException(status_code=404, detail=f"Asset {asset_id} not found")

    data = _norm(body.model_dump(exclude_unset=True))
    if data:
        for k, v in data.items():
            if hasattr(obj, k):
                setattr(obj, k, v)
        
        # Handle identifiers update if present
        if "identifiers" in data and data["identifiers"] is not None:
            # Delete existing identifiers
            await session.execute(
                text("DELETE FROM asset_identifiers WHERE asset_id=:aid"),
                {"aid": obj.id}
            )
            # Insert new ones
            for ide in data["identifiers"]:
                t = (ide or {}).get("type")
                v = (ide or {}).get("value")
                if not (t and v):
                    continue
                conf = (ide or {}).get("confidence", 1.0)
                
                if str(t).lower().startswith("cpe"):
                    await session.execute(
                        text("INSERT INTO asset_identifiers (asset_id, cpe23, confidence) VALUES (:aid, :val, :conf)"),
                        {"aid": obj.id, "val": v, "conf": float(conf)}
                    )
                elif str(t).lower() == "purl":
                    await session.execute(
                        text("INSERT INTO asset_identifiers (asset_id, purl, confidence) VALUES (:aid, :val, :conf)"),
                        {"aid": obj.id, "val": v, "conf": float(conf)}
                    )

        await session.commit()
        await session.refresh(obj)

    if refresh:
        try:
            result = await refresh_asset_vulns(obj, session)
            await _upsert_asset_health_from_refresh(session, obj, result)

            if notify:
                asset_row = (
                    await session.execute(text("SELECT * FROM assets WHERE id=:id"), {"id": obj.id})
                ).mappings().first()
                if asset_row:
                    from app.notifications import emit_summary_notification  # avoid import cycle

                    await emit_summary_notification(session, asset_row, result)

            await session.commit()
        except Exception:
            log.exception("auto-refresh after patch failed for asset_id=%s", obj.id)

    cve_cnt = 0
    if AssetCVE is not None:
        cve_cnt = (
            await session.execute(
                select(func.count()).select_from(AssetCVE).where(col(AssetCVE, "asset_id") == asset_id)
            )
        ).scalar_one()

    return _obj_to_dict(obj, cve_cnt)


@router.put("/{asset_id}")
@limiter.limit("20/minute")
async def put_asset(
    request: Request,
    asset_id: int,
    body: AssetUpdateSchema,
    refresh: bool = Query(False, description="re-scan setelah update"),
    notify: bool = Query(False, description="kirim notifikasi bila ada temuan"),
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
    _: None = Depends(require_perms("asset.write")),
):
    return await patch_asset(request, asset_id, body, refresh, notify, session, tenant)


@router.post("/{asset_id}/refresh-vulns")
@limiter.limit("10/minute")
async def refresh_asset_vulns_endpoint(
    request: Request,
    asset_id: int,
    notify: bool = Query(False, description="kirim notifikasi bila ada temuan"),
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
    _: None = Depends(require_perms("asset.write")),
):
    """
    Endpoint to manually refresh vulnerabilities for a specific asset.
    """
    if Asset is None:
        raise HTTPException(status_code=501, detail="Asset model not available yet.")

    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        raise HTTPException(status_code=400, detail="Tenant not resolved")

    obj = await session.execute(
        select(Asset).where(Asset.id == asset_id, col(Asset, "tenant_id") == tenant_id)
    )
    obj = obj.scalar_one_or_none()
    if not obj:
        raise HTTPException(status_code=404, detail=f"Asset {asset_id} not found")

    try:
        result = await refresh_asset_vulns(obj, session)
        await _upsert_asset_health_from_refresh(session, obj, result)

        if notify:
            asset_row = (
                await session.execute(text("SELECT * FROM assets WHERE id=:id"), {"id": obj.id})
            ).mappings().first()
            if asset_row:
                from app.notifications import emit_summary_notification

                await emit_summary_notification(session, asset_row, result)

        await session.commit()
        log.info(f"Successfully refreshed vulnerabilities for asset {asset_id}")
        return {"status": "success", "message": f"Vulnerabilities refreshed for asset {asset_id}"}
    except Exception as e:
        log.exception("Refresh failed for asset_id=%s", asset_id)
        raise HTTPException(status_code=500, detail=f"Failed to refresh vulnerabilities: {str(e)}")



@router.delete("/{asset_id}", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("20/minute")
async def delete_asset(
    request: Request,
    asset_id: int,
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
    _: None = Depends(require_perms("asset.write")),
):
    if Asset is None:
        raise HTTPException(status_code=501, detail="Asset model not available yet.")

    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        raise HTTPException(status_code=400, detail="Tenant not resolved")

    obj = await session.execute(
        select(Asset).where(Asset.id == asset_id, col(Asset, "tenant_id") == tenant_id)
    )
    obj = obj.scalar_one_or_none()
    if obj:
        await session.delete(obj)
        await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/by-uuid/{asset_uuid}", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("20/minute")
async def delete_asset_by_uuid(
    request: Request,
    asset_uuid: str,
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
    _: None = Depends(require_perms("asset.write")),
):
    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        raise HTTPException(status_code=400, detail="Tenant not resolved")

    asset_id = await _resolve_asset_id_by_uuid(session, int(tenant_id), asset_uuid)
    return await delete_asset(request, asset_id, session, tenant, _)


# =============================================================================
# GET /assets/{asset_id}/cves
# =============================================================================
@router.get("/{asset_id}/cves")
@limiter.limit("60/minute")
async def get_asset_cves(
    request: Request,
    asset_id: int,
    page: int = Query(1, ge=1),
    size: int = Query(10, ge=1, le=200),
    severity: Optional[str] = Query(None),
    start: Optional[str] = Query(None, description="YYYY-MM-DD"),
    end: Optional[str] = Query(None, description="YYYY-MM-DD"),
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
):
    if Asset is None or AssetCVE is None:
        raise HTTPException(status_code=501, detail="Asset or AssetCVE model not available yet.")

    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        raise HTTPException(status_code=400, detail="Tenant not resolved")

    asset = await session.execute(
        select(Asset).where(col(Asset, "id") == asset_id, col(Asset, "tenant_id") == tenant_id)
    )
    asset = asset.scalar_one_or_none()
    if not asset:
        raise HTTPException(status_code=404, detail=f"Asset {asset_id} not found")

    CVEModel = None
    try:
        from app.models import CVE as _CVE  # type: ignore

        CVEModel = _CVE
    except Exception:
        CVEModel = CVEData

    if CVEModel is None:
        return []

    stmt = (
        select(CVEModel)
        .join(AssetCVE, col(CVEModel, "id") == col(AssetCVE, "cve_id"))
        .where(col(AssetCVE, "asset_id") == asset_id)
    )
    cves = (await session.execute(stmt)).scalars().all()

    def _parse_ymd(v: Optional[str]) -> Optional[date]:
        if not v:
            return None
        s = str(v).strip()
        if not s:
            return None
        try:
            return datetime.fromisoformat(s).date()
        except Exception:
            try:
                return date.fromisoformat(s)
            except Exception:
                return None

    sev_filter = str(severity or "").strip().upper()
    start_date = _parse_ymd(start)
    end_date = _parse_ymd(end)

    rows = [
        {
            "id": getattr(c, "id", None),
            "description": getattr(c, "description", None),
            "severity": getattr(c, "severity", None),
            "published_date": getattr(c, "published_date", None) or getattr(c, "published", None),
            "last_modified_date": getattr(c, "last_modified", None),
            "source": getattr(c, "source", None),
            "cvss_score": getattr(c, "cvss_score", None),
            "cvss_vector": getattr(c, "cvss_vector", None),
            "exploitability_score": getattr(c, "exploitability_score", None),
            "impact_score": getattr(c, "impact_score", None),
            "cwe": getattr(c, "cwe_ids", []),  # This might be a list or single value depending on model
            "references": getattr(c, "references", []),
            "known_exploited": getattr(c, "known_exploited", False),
            "intel": getattr(c, "intel", None),
            # Keep backward compatibility if needed, or mapped keys for frontend
            "vector_string": getattr(c, "cvss_vector", None),
            "exploitability": getattr(c, "exploitability_score", None),
            "impact": getattr(c, "impact_score", None),
        }
        for c in cves
    ]

    if sev_filter:
        rows = [
            r
            for r in rows
            if str(r.get("severity") or "").strip().upper() == sev_filter
        ]

    if start_date or end_date:
        filtered_rows = []
        for r in rows:
            pd = r.get("published_date")
            if not pd:
                continue
            if isinstance(pd, datetime):
                pd_date = pd.date()
            elif isinstance(pd, date):
                pd_date = pd
            else:
                try:
                    pd_date = datetime.fromisoformat(str(pd)).date()
                except Exception:
                    try:
                        pd_date = date.fromisoformat(str(pd)[:10])
                    except Exception:
                        continue

            if start_date and pd_date < start_date:
                continue
            if end_date and pd_date > end_date:
                continue
            filtered_rows.append(r)
        rows = filtered_rows

    sev_rank = {
        "CRITICAL": 5,
        "HIGH": 4,
        "MEDIUM": 3,
        "LOW": 2,
        "UNKNOWN": 1,
    }

    def _pub_key(v):
        if not v:
            return datetime.min
        if isinstance(v, datetime):
            return v
        if isinstance(v, date):
            return datetime.combine(v, datetime.min.time())
        try:
            return datetime.fromisoformat(str(v))
        except Exception:
            return datetime.min

    rows.sort(
        key=lambda x: (
            sev_rank.get(str(x.get("severity") or "UNKNOWN").upper(), 0),
            _pub_key(x.get("published_date")),
        ),
        reverse=True,
    )

    total = len(rows)
    start_idx = (page - 1) * size
    end_idx = start_idx + size
    page_items = rows[start_idx:end_idx]

    return {
        "items": page_items,
        "total": int(total),
        "page": int(page),
        "size": int(size),
    }


@router.get("/by-uuid/{asset_uuid}/cves")
@limiter.limit("60/minute")
async def get_asset_cves_by_uuid(
    request: Request,
    asset_uuid: str,
    page: int = Query(1, ge=1),
    size: int = Query(10, ge=1, le=200),
    severity: Optional[str] = Query(None),
    start: Optional[str] = Query(None, description="YYYY-MM-DD"),
    end: Optional[str] = Query(None, description="YYYY-MM-DD"),
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
):
    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        raise HTTPException(status_code=400, detail="Tenant not resolved")

    asset_id = await _resolve_asset_id_by_uuid(session, int(tenant_id), asset_uuid)
    return await get_asset_cves(
        request,
        asset_id,
        page=page,
        size=size,
        severity=severity,
        start=start,
        end=end,
        session=session,
        tenant=tenant,
    )


# =============================================================================
# POST /assets/{asset_id}/refresh-vulns  (TENANT SAFE)
# =============================================================================
@router.post("/{asset_id}/refresh-vulns")
@limiter.limit("5/minute;60/hour")
async def refresh_asset_vulns_endpoint(
    request: Request,
    asset_id: int,
    notify: bool = Query(False),
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
    _: None = Depends(require_perms("asset.write")),
):
    if Asset is None:
        raise HTTPException(status_code=501, detail="Asset model not available yet.")

    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        raise HTTPException(status_code=400, detail="Tenant not resolved")

    asset = await session.execute(
        select(Asset).where(col(Asset, "id") == asset_id, col(Asset, "tenant_id") == tenant_id)
    )
    asset = asset.scalar_one_or_none()
    if not asset:
        raise HTTPException(status_code=404, detail=f"Asset {asset_id} not found")

    try:
        result = await refresh_asset_vulns(asset, session)
        await _upsert_asset_health_from_refresh(session, asset, result)

        if notify:
            asset_row = (
                await session.execute(text("SELECT * FROM assets WHERE id=:id"), {"id": asset_id})
            ).mappings().first()
            if asset_row:
                from app.notifications import emit_summary_notification  # avoid import cycle

                await emit_summary_notification(session, asset_row, result)

        await session.commit()
    except Exception as e:
        log.exception("refresh-vulns failed for asset_id=%s", asset_id)
        raise HTTPException(status_code=500, detail=f"Refresh failed: {e}")

    return result


@router.post("/by-uuid/{asset_uuid}/refresh-vulns")
@limiter.limit("5/minute;60/hour")
async def refresh_asset_vulns_endpoint_by_uuid(
    request: Request,
    asset_uuid: str,
    notify: bool = Query(False),
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
    _: None = Depends(require_perms("asset.write")),
):
    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        raise HTTPException(status_code=400, detail="Tenant not resolved")

    asset_id = await _resolve_asset_id_by_uuid(session, int(tenant_id), asset_uuid)
    return await refresh_asset_vulns_endpoint(request, asset_id, notify, session, tenant, _)


# =============================================================================
# POST /assets/refresh-all
# =============================================================================
@router.post("/refresh-all")
@limiter.limit("1/minute;5/hour")
async def refresh_all_assets(
    request: Request,
    vendor: Optional[str] = Query(None, description="slug vendor (lowercase)"),
    product: Optional[str] = Query(None, description="slug product (lowercase)"),
    only_at_risk: bool = Query(False, description="true: hanya aset dengan CVE CRITICAL/HIGH atau KEV"),
    limit: int = Query(1000, ge=1, le=10000),
    dry_run: bool = Query(False, description="true: hanya lihat target, tidak eksekusi refresh"),
    notify: bool = Query(False, description="true: kirim notifikasi per-asset (jika disupport)"),
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
    _: None = Depends(require_perms("asset.write")),
):
    if Asset is None:
        raise HTTPException(status_code=501, detail="Asset model not available yet.")

    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        raise HTTPException(status_code=400, detail="Tenant not resolved")

    stmt = select(Asset).where(col(Asset, "tenant_id") == tenant_id)

    if vendor and col(Asset, "vendor") is not None:
        stmt = stmt.where(func.lower(col(Asset, "vendor")) == vendor.strip().lower())
    if product and col(Asset, "product") is not None:
        stmt = stmt.where(func.lower(col(Asset, "product")) == product.strip().lower())

    if only_at_risk and AssetCVE is not None:
        subq = select(col(AssetCVE, "id")).where(col(AssetCVE, "asset_id") == col(Asset, "id"))
        if CVEData is not None:
            subq = subq.join(CVEData, col(AssetCVE, "cve_id") == col(CVEData, "id"))
            sev_up = func.upper(func.coalesce(col(CVEData, "severity"), literal("UNKNOWN")))
            cond = sev_up.in_(("CRITICAL", "HIGH"))
            kev_flag = col(CVEData, "known_exploited")
            if kev_flag is not None:
                cond = cond | (kev_flag == True)  # noqa: E712
            subq = subq.where(cond)
        stmt = stmt.where(exists(subq))

    stmt = stmt.limit(limit)

    assets = (await session.execute(stmt)).scalars().all()
    total_selected = len(assets)
    if dry_run:
        return {"selected": total_selected, "processed": 0, "updated": 0, "errors": []}

    processed = 0
    updated = 0
    errors: List[Dict[str, Any]] = []

    for a in assets:
        try:
            res = await refresh_asset_vulns(a, session)
            await _upsert_asset_health_from_refresh(session, a, res)

            if notify:
                asset_row = (
                    await session.execute(text("SELECT * FROM assets WHERE id=:id"), {"id": a.id})
                ).mappings().first()
                if asset_row:
                    from app.notifications import emit_summary_notification  # avoid import cycle

                    await emit_summary_notification(session, asset_row, res)

            processed += 1
            updated += 1
        except Exception as e:
            log.exception("refresh-all error asset_id=%s", getattr(a, "id"))
            errors.append({"asset_id": getattr(a, "id"), "error": str(e)})

    await session.commit()
    return {"selected": total_selected, "processed": processed, "updated": updated, "errors": errors}


# =============================================================================
# GET /assets/health
# =============================================================================
def _parse_bool(s: Optional[str]) -> Optional[bool]:
    if s is None:
        return None
    v = str(s).strip().lower()
    if v in ("1", "true", "yes", "y", "t"):
        return True
    if v in ("0", "false", "no", "n", "f"):
        return False
    return None


@router.get("/health")
@limiter.limit("60/minute")
async def get_assets_health(
    request: Request,
    page: int = Query(1, ge=1),
    size: int = Query(10, ge=1, le=200),
    search: Optional[str] = Query(None, description="cari di name/vendor/product"),
    vendor: Optional[str] = Query(None),
    product: Optional[str] = Query(None),
    has_update: Optional[str] = Query(None, description="true/false"),
    has_patch: Optional[str] = Query(None, description="true/false"),
    has_kev: Optional[str] = Query(None, description="true/false"),
    only_at_risk: bool = Query(False, description="filter prioritas / update / patch / KEV"),
    min_priority: Optional[int] = Query(None, ge=0),
    sort_by: str = Query("priority", description="priority|last_checked|cve_total|sev_critical|sev_high|name|vendor"),
    sort_dir: str = Query("desc"),
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
):
    if Asset is None:
        return {"items": [], "total": 0}

    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        return {"items": [], "total": 0}

    base = """
        FROM asset_health ah
        JOIN assets a ON a.id = ah.asset_id
        WHERE a.tenant_id = :tenant_id
    """
    params: Dict[str, Any] = {"tenant_id": tenant_id}
    conds: List[str] = []

    if search:
        params["like"] = f"%{search.lower()}%"
        if hasattr(Asset, "product"):
            conds.append(
                "(lower(a.name) LIKE :like OR lower(a.vendor) LIKE :like OR lower(coalesce(a.product,'')) LIKE :like)"
            )
        else:
            conds.append("(lower(a.name) LIKE :like OR lower(a.vendor) LIKE :like)")

    if vendor:
        params["vendor"] = vendor.strip().lower()
        conds.append("lower(a.vendor) = :vendor")

    if product and hasattr(Asset, "product"):
        params["product"] = product.strip().lower()
        conds.append("lower(a.product) = :product")

    hu = _parse_bool(has_update)
    if hu is True:
        conds.append("ah.update_available = true")
    elif hu is False:
        conds.append("ah.update_available = false")

    hp = _parse_bool(has_patch)
    if hp is True:
        conds.append("ah.patch_available = true")
    elif hp is False:
        conds.append("ah.patch_available = false")

    hk = _parse_bool(has_kev)
    if hk is True:
        conds.append("ah.has_kev = true")
    elif hk is False:
        conds.append("ah.has_kev = false")

    if only_at_risk:
        conds.append(
            "(ah.priority > 0 OR ah.update_available = true OR ah.patch_available = true OR ah.has_kev = true)"
        )

    if min_priority is not None:
        params["minp"] = int(min_priority)
        conds.append("ah.priority >= :minp")

    where_sql = (" AND " + " AND ".join(conds)) if conds else ""

    count_sql = text(f"SELECT COUNT(*) {base}{where_sql}")
    total = (await session.execute(count_sql, params)).scalar_one() or 0

    sort_map = {
        "priority": "ah.priority",
        "last_checked": "ah.last_checked",
        "cve_total": "ah.cve_total",
        "sev_critical": "ah.sev_critical",
        "sev_high": "ah.sev_high",
        "name": "a.name",
        "vendor": "a.vendor",
    }
    sort_col = sort_map.get(sort_by, "ah.priority")
    sort_dir_sql = "DESC" if str(sort_dir).lower() == "desc" else "ASC"

    params["limit"] = size
    params["offset"] = (page - 1) * size

    sel_product = "a.product" if hasattr(Asset, "product") else "NULL as product"
    sel_env = "a.environment" if hasattr(Asset, "environment") else "NULL as environment"
    sel_crit = "a.criticality" if hasattr(Asset, "criticality") else "NULL as criticality"

    data_sql = text(
        f"""
      SELECT
        ah.asset_id,
        a.name, a.vendor, {sel_product}, a.version, {sel_env}, {sel_crit},
        ah.last_checked,
        ah.cve_total, ah.sev_critical, ah.sev_high, ah.sev_medium, ah.sev_low,
        ah.has_kev,
        ah.current_version, ah.latest_version,
        ah.update_available, ah.patch_available,
        ah.priority
      {base}{where_sql}
      ORDER BY {sort_col} {sort_dir_sql}, ah.asset_id ASC
      LIMIT :limit OFFSET :offset
    """
    )
    rows = (await session.execute(data_sql, params)).mappings().all()

    items = []
    for r in rows:
        items.append(
            {
                "asset_id": r["asset_id"],
                "name": r["name"],
                "vendor": r["vendor"],
                "product": r["product"],
                "version": r["version"],
                "environment": r["environment"],
                "criticality": r["criticality"],
                "last_checked": r["last_checked"],
                "cve_total": int(r["cve_total"] or 0),
                "sev": {
                    "critical": int(r["sev_critical"] or 0),
                    "high": int(r["sev_high"] or 0),
                    "medium": int(r["sev_medium"] or 0),
                    "low": int(r["sev_low"] or 0),
                },
                "has_kev": bool(r["has_kev"]),
                "current_version": r["current_version"],
                "latest_version": r["latest_version"],
                "update_available": bool(r["update_available"]),
                "patch_available": bool(r["patch_available"]),
                "priority": int(r["priority"] or 0),
            }
        )

    return {"items": items, "total": int(total)}


# =============================================================================
# GET /assets/health/{asset_id}
# =============================================================================
@router.get("/health/{asset_id}")
@limiter.limit("120/minute")
async def get_asset_health_one(
    request: Request,
    asset_id: int,
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
):
    if Asset is None:
        raise HTTPException(status_code=501, detail="Asset model not available yet.")

    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        raise HTTPException(status_code=400, detail="Tenant not resolved")

    sel_product = "a.product" if hasattr(Asset, "product") else "NULL as product"
    sel_env = "a.environment" if hasattr(Asset, "environment") else "NULL as environment"
    sel_crit = "a.criticality" if hasattr(Asset, "criticality") else "NULL as criticality"

    where_sql = "a.tenant_id = :tenant_id AND ah.asset_id = :aid"

    sql = text(
        f"""
      SELECT
        ah.asset_id,
        a.name, a.vendor, {sel_product}, a.version, {sel_env}, {sel_crit},
        ah.last_checked,
        ah.cve_total, ah.sev_critical, ah.sev_high, ah.sev_medium, ah.sev_low,
        ah.has_kev,
        ah.current_version, ah.latest_version,
        ah.update_available, ah.patch_available,
        ah.priority
      FROM asset_health ah
      JOIN assets a ON a.id = ah.asset_id
            WHERE {where_sql}
      LIMIT 1
    """
    )
    sql_params = {"tenant_id": tenant_id, "aid": asset_id}
    row = (await session.execute(sql, sql_params)).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Health not found")

    return {
        "asset_id": row["asset_id"],
        "name": row["name"],
        "vendor": row["vendor"],
        "product": row["product"],
        "version": row["version"],
        "environment": row["environment"],
        "criticality": row["criticality"],
        "last_checked": row["last_checked"],
        "cve_total": int(row["cve_total"] or 0),
        "sev": {
            "critical": int(row["sev_critical"] or 0),
            "high": int(row["sev_high"] or 0),
            "medium": int(row["sev_medium"] or 0),
            "low": int(row["sev_low"] or 0),
        },
        "has_kev": bool(row["has_kev"]),
        "current_version": row["current_version"],
        "latest_version": row["latest_version"],
        "update_available": bool(row["update_available"]),
        "patch_available": bool(row["patch_available"]),
        "priority": int(row["priority"] or 0),
    }


# =============================================================================
# AGENT DATA ENRICHMENT ENDPOINTS
# =============================================================================

class LinkAgentPayload(BaseModel):
    agent_id: str | None = Field(None, description="UUID of agent to link, or null to unlink")


@router.get("/{asset_id}/agent-data", response_model=Dict[str, Any])
@limiter.limit("60/minute")
async def get_asset_agent_data(
    request: Request,
    asset_id: int,
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
    _: None = Depends(require_perms("asset.read")),
):
    """
    Return agent info + installed software + network interfaces for an asset.
    Tries explicit linked_agent_id first, then falls back to hostname auto-match.
    """
    from app.db_models import Asset as _AssetDB
    from app.models.agent import Agent as _Agent, AgentInventory as _AgentInv

    tenant_id = tenant.get("id")

    # --- 1. Load the asset ---
    asset_row = (
        await session.execute(
            select(_AssetDB).where(
                _AssetDB.id == asset_id,
                _AssetDB.tenant_id == tenant_id,
            )
        )
    ).scalar_one_or_none()

    if not asset_row:
        raise HTTPException(status_code=404, detail="Asset not found")

    # --- 2. Resolve agent ---
    agent_row = None

    # Try explicit link first
    if asset_row.linked_agent_id:
        agent_row = (
            await session.execute(
                select(_Agent).where(
                    _Agent.agent_id == asset_row.linked_agent_id,
                    _Agent.tenant_id == tenant_id,
                )
            )
        ).scalar_one_or_none()

    # Fallback: auto-match by hostname == asset.name (case-insensitive)
    if agent_row is None:
        agent_row = (
            await session.execute(
                select(_Agent).where(
                    func.lower(_Agent.hostname) == func.lower(asset_row.name),
                    _Agent.tenant_id == tenant_id,
                )
            )
        ).scalar_one_or_none()

    # Fallback: match by asset ip -> agent ip
    if agent_row is None:
        asset_ip = getattr(asset_row, "ip_address", None)
        if asset_ip:
            agent_row = (
                await session.execute(
                    select(_Agent).where(
                        func.lower(cast(_Agent.ip_address, String)) == func.lower(str(asset_ip)),
                        _Agent.tenant_id == tenant_id,
                    )
                )
            ).scalar_one_or_none()

    # Fallback: relaxed hostname matching from normalized asset-name candidates
    if agent_row is None and asset_row.name:
        raw_name = str(asset_row.name).strip()
        if raw_name:
            candidates: list[str] = [raw_name]
            for sep in ("::", "|", "/", "\\"):
                if sep in raw_name:
                    base = raw_name.split(sep, 1)[0].strip()
                    if base:
                        candidates.append(base)

            # De-duplicate while preserving order
            seen = set()
            normalized_candidates = []
            for c in candidates:
                cl = c.lower()
                if cl in seen:
                    continue
                seen.add(cl)
                normalized_candidates.append(c)

            for nm in normalized_candidates:
                agent_row = (
                    await session.execute(
                        select(_Agent).where(
                            _Agent.tenant_id == tenant_id,
                            or_(
                                func.lower(_Agent.hostname) == func.lower(nm),
                                func.lower(_Agent.hostname).like(func.lower(f"{nm}%")),
                                func.lower(_Agent.hostname).like(func.lower(f"%{nm}%")),
                            ),
                        )
                    )
                ).scalar_one_or_none()
                if agent_row is not None:
                    break

    if agent_row is None:
        return {"agent": None, "software": [], "network": [], "auto_matched": False}

    auto_matched = asset_row.linked_agent_id is None

    # Persist auto-link so next open does not require manual link step
    if auto_matched and agent_row is not None:
        try:
            asset_row.linked_agent_id = agent_row.agent_id
            await session.commit()
        except Exception:
            await session.rollback()

    # --- 3. Fetch latest inventory ---
    inv_stmt = (
        select(_AgentInv)
        .where(
            _AgentInv.agent_id == agent_row.agent_id,
            _AgentInv.inventory_type == "full_scan",
        )
        .order_by(_AgentInv.collected_at.desc())
        .limit(1)
    )
    inv_row = (await session.execute(inv_stmt)).scalar_one_or_none()

    software_list = []
    network_list = []

    if inv_row and inv_row.data:
        data = inv_row.data
        # Software
        raw_sw = (data.get("software") or {}).get("items") or []
        if isinstance(raw_sw, list):
            for item in raw_sw:
                if not isinstance(item, dict):
                    continue
                name = (item.get("name") or "").strip()
                if not name:
                    continue
                software_list.append({
                    "name": name,
                    "version": item.get("version") or "",
                    "vendor": item.get("vendor") or item.get("publisher") or "",
                    "install_date": item.get("install_date") or "",
                })

        # Network interfaces
        raw_net = data.get("network") or {}
        if isinstance(raw_net, dict):
            for iface_name, addrs in raw_net.items():
                if not isinstance(addrs, list):
                    continue
                ips = []
                macs = []
                for addr in addrs:
                    if not isinstance(addr, dict):
                        continue
                    fam = str(addr.get("family") or "")
                    a = addr.get("address") or ""
                    if fam in ("2", "23", "10", "AF_INET", "AF_INET6") and a:
                        ips.append(a)
                    elif fam in ("17", "AF_LINK", "-1") and a:
                        macs.append(a)
                network_list.append({
                    "name": iface_name,
                    "ip_addresses": ips,
                    "mac_addresses": macs,
                })

    # --- 4. Determine agent status ---
    agent_status = agent_row.status or "unknown"
    last_seen = agent_row.last_seen.isoformat() if agent_row.last_seen else None

    return {
        "agent": {
            "agent_id": str(agent_row.agent_id),
            "hostname": agent_row.hostname,
            "ip_address": str(agent_row.ip_address) if agent_row.ip_address else None,
            "os_type": agent_row.os_type,
            "os_version": agent_row.os_version,
            "platform": agent_row.platform,
            "agent_version": agent_row.agent_version,
            "status": agent_status,
            "last_seen": last_seen,
            "group_name": agent_row.group_name,
        },
        "software": software_list,
        "network": network_list,
        "auto_matched": auto_matched,
    }


@router.patch("/{asset_id}/link-agent", response_model=Dict[str, Any])
@router.post("/{asset_id}/link-agent", response_model=Dict[str, Any])
@limiter.limit("30/minute")
async def link_asset_agent(
    request: Request,
    asset_id: int,
    payload: LinkAgentPayload,
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
    _: None = Depends(require_perms("asset.write")),
):
    """
    Manually link (or unlink) an Agent to an Asset.
    Pass agent_id=null to unlink.
    """
    from app.db_models import Asset as _AssetDB
    from app.models.agent import Agent as _Agent

    tenant_id = tenant.get("id")

    asset_row = (
        await session.execute(
            select(_AssetDB).where(
                _AssetDB.id == asset_id,
                _AssetDB.tenant_id == tenant_id,
            )
        )
    ).scalar_one_or_none()

    if not asset_row:
        raise HTTPException(status_code=404, detail="Asset not found")

    if payload.agent_id is None:
        asset_row.linked_agent_id = None
        await session.commit()
        return {"asset_id": asset_id, "linked_agent_id": None, "message": "Agent unlinked"}

    # Validate the agent belongs to same tenant
    import uuid as _uuid
    try:
        agent_uuid = _uuid.UUID(str(payload.agent_id))
    except ValueError:
        raise HTTPException(status_code=422, detail="Invalid agent_id format")

    agent_row = (
        await session.execute(
            select(_Agent).where(
                _Agent.agent_id == agent_uuid,
                _Agent.tenant_id == tenant_id,
            )
        )
    ).scalar_one_or_none()

    if not agent_row:
        raise HTTPException(status_code=404, detail="Agent not found")

    asset_row.linked_agent_id = agent_uuid
    await session.commit()

    return {
        "asset_id": asset_id,
        "linked_agent_id": str(agent_uuid),
        "hostname": agent_row.hostname,
        "message": "Agent linked successfully",
    }
