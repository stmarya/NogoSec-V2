# backend/app/services_refresh.py


from typing import Dict, Any, List, Set
from datetime import datetime
from sqlalchemy import text
from app.utils_version import in_range, cmp_semver
from app.utils_priority import priority_score

DEFAULT_EMPTY_RESULT: Dict[str, Any] = {
    "open": 0,
    "critical": 0,
    "high": 0,
    "has_kev": False,
    "patch_available": False,
    "priority": 0,
    "matched_ids": [],
    "kev_ids": [],
    "patchable_ids": [],
}

def _vp_from_cpe(cpe: str) -> tuple[str | None, str | None]:
    """
    CPE 2.3 format: cpe:2.3:<part>:<vendor>:<product>:<version>:...
    Return vendor_key, product_key lowercase
    """
    if not cpe:
        return None, None
    parts = cpe.split(":")
    v = parts[4].lower() if len(parts) > 4 else None
    p = parts[5].lower() if len(parts) > 5 else None
    return v, p

async def refresh_vulns(
    asset_id: int,
    session,
    *,
    lenient_if_no_version: bool = False,
    auto_commit: bool = False,
) -> Dict[str, Any]:
    """
    Refresh deteksi CVE untuk satu asset.
    - Match by vendor+product (lebih robust daripada equality CPE)
    - Filter by version range (NVD) dan/atau OSV range (bila ada purl)
    - Upsert asset_vulns & patch_candidates
    - Kembalikan ringkasan + id-id penting untuk aksi lanjut

    Args:
      asset_id: id asset
      session: SQLAlchemy async session
      lenient_if_no_version: jika True, saat versi asset kosong, produk yang punya CVE dianggap "mungkin match"
      auto_commit: jika True, commit di akhir fungsi

    Returns:
      dict berisi ringkasan (open, critical, high, has_kev, patch_available, priority)
      plus matched_ids, kev_ids, patchable_ids (untuk follow-up)
    """
    # 1) Ambil asset (as mapping)
    asset_row = (
        await session.execute(
            text("SELECT * FROM assets WHERE id=:aid"),
            {"aid": asset_id},
        )
    ).mappings().first()
    if not asset_row:
        # tidak ditemukan
        return {"asset_id": asset_id, **DEFAULT_EMPTY_RESULT}

    # 2) Ambil identifiers (cpe/purl)
    ident_rows = (
        await session.execute(
            text("SELECT cpe23, purl FROM asset_identifiers WHERE asset_id=:aid"),
            {"aid": asset_id},
        )
    ).mappings().all()
    cpes: List[str] = [r["cpe23"] for r in ident_rows if r["cpe23"]]
    purls: List[str] = [r["purl"] for r in ident_rows if r["purl"]]

    # 3) Tentukan vendor_key & product_key
    vendor_key = (asset_row.get("vendor") or "").lower()
    product_key = (asset_row.get("product") or "").lower()
    if not vendor_key or not product_key:
        for c in cpes:
            vk, pk = _vp_from_cpe(c)
            if vk and pk:
                vendor_key, product_key = vk, pk
                break

    if not vendor_key or not product_key:
        # tidak bisa matching tanpa vendor+product
        return {"asset_id": asset_id, **DEFAULT_EMPTY_RESULT}

    # 4) Ambil kandidat CVE dari NVD mapping (cve_cpes)
    # Gunakan generated columns vendor_key/product_key bila ada; fallback split_part
    cve_rows = (
        await session.execute(
            text(
                """
            SELECT c.id, c.severity, c.cvss, c.published, c.description,
                   cc.cpe23,
                   cc.version_start_including, cc.version_start_excluding,
                   cc.version_end_including,   cc.version_end_excluding
            FROM cves c
            JOIN cve_cpes cc ON cc.cve_id = c.id
            WHERE COALESCE(cc.vendor_key, lower(split_part(cc.cpe23, ':', 4))) = :vk
              AND COALESCE(cc.product_key, lower(split_part(cc.cpe23, ':', 5))) = :pk
            """
            ),
            {"vk": vendor_key, "pk": product_key},
        )
    ).mappings().all()

    # 5) (Opsional) Kandidat lewat OSV/purl (jika tabel cve_purls ada)
    if purls:
        try:
            # Gunakan nested transaction (SAVEPOINT) agar jika gagal tidak membatalkan transaksi utama
            async with session.begin_nested():
                osv_rows = (
                    await session.execute(
                        text(
                            """
                    SELECT c.id, c.severity, c.cvss, c.published, c.description,
                           cp.purl, cp.range AS osv_range
                    FROM cves c
                    JOIN cve_purls cp ON cp.cve_id = c.id
                    WHERE cp.purl = ANY(:purls)
                    """
                        ),
                        {"purls": purls},
                    )
                ).mappings().all()
                cve_rows += osv_rows
        except Exception:
            # jika tabel tidak ada / belum dipakai, abaikan
            pass

    # 6) Filter kandidat dengan versi asset
    asset_ver = asset_row.get("version")
    matched: Dict[str, Dict[str, Any]] = {}

    for r in cve_rows:
        ok = False
        has_range = any(
            r.get(x)
            for x in (
                "version_start_including",
                "version_start_excluding",
                "version_end_including",
                "version_end_excluding",
            )
        )
        # NVD range
        if has_range:
            ok = in_range(
                asset_ver,
                r.get("version_start_including"),
                r.get("version_start_excluding"),
                r.get("version_end_including"),
                r.get("version_end_excluding"),
            )
            if (asset_ver in (None, "",)) and lenient_if_no_version:
                ok = True

        # OSV semver-like range (MVP sederhana)
        if r.get("osv_range"):
            conds = [c.strip() for c in str(r["osv_range"]).split(",") if c.strip()]
            ok_osv = True
            for cond in conds:
                if asset_ver in (None, "",):
                    ok_osv &= bool(lenient_if_no_version)
                    continue
                if asset_ver == "*":
                    continue
                if cond.startswith("<="):
                    ok_osv &= (cmp_semver(asset_ver, cond[2:]) <= 0)
                elif cond.startswith(">="):
                    ok_osv &= (cmp_semver(asset_ver, cond[2:]) >= 0)
                elif cond.startswith("<"):
                    ok_osv &= (cmp_semver(asset_ver, cond[1:]) < 0)
                elif cond.startswith(">"):
                    ok_osv &= (cmp_semver(asset_ver, cond[1:]) > 0)
            ok = ok or ok_osv

        # Tidak ada aturan versi sama sekali → match by product saja
        if not has_range and not r.get("osv_range"):
            ok = True

        if not ok:
            continue

        cid = r["id"]
        matched[cid] = {
            "id": cid,
            "severity": r["severity"],
            "cvss": r["cvss"],
            "published": r["published"],
            "description": r["description"],
        }

    if not matched:
        return {"asset_id": asset_id, **DEFAULT_EMPTY_RESULT}

    matched_ids: List[str] = list(matched.keys())

    # 7) Enrich KEV & EPSS
    kev_rows = (
        await session.execute(
            text("SELECT cve_id FROM kev WHERE cve_id = ANY(:ids)"),
            {"ids": matched_ids},
        )
    ).mappings().all()
    epss_rows = (
        await session.execute(
            text("SELECT cve_id, score FROM epss WHERE cve_id = ANY(:ids)"),
            {"ids": matched_ids},
        )
    ).mappings().all()
    kev_ids: Set[str] = {r["cve_id"] for r in kev_rows}
    epss_map: Dict[str, float] = {
        r["cve_id"]: float(r["score"]) for r in epss_rows if r["score"] is not None
    }

    # 8) Patch/advisories (match by vendor & product dari asset)
    adv_rows = (
        await session.execute(
            text(
                """
        SELECT * FROM advisories
        WHERE cve_id = ANY(:ids)
          AND LOWER(vendor)  = LOWER(:v)
          AND LOWER(product) = LOWER(:p)
        """
            ),
            {
                "ids": matched_ids,
                "v": asset_row.get("vendor") or "",
                "p": asset_row.get("product") or "",
            },
        )
    ).mappings().all()
    adv_by_cve: Dict[str, List[Dict[str, Any]]] = {}
    for a in adv_rows:
        adv_by_cve.setdefault(a["cve_id"], []).append(a)

    # 9) Upsert asset_vulns & patch_candidates
    critical = 0
    high = 0
    patch_avail_flag = False
    patchable_ids: List[str] = []
    oldest_date = None

    for cid, cv in matched.items():
        advs = adv_by_cve.get(cid, [])
        fixed_version = advs[0]["fixed_version"] if advs else None
        kb = advs[0]["kb"] if advs else None
        patch_available = bool(fixed_version or kb)
        patch_avail_flag |= patch_available
        if patch_available:
            patchable_ids.append(cid)

        # asset_vulns
        await session.execute(
            text(
                """
            INSERT INTO asset_vulns (asset_id, cve_id, status, detected_at)
            VALUES (:aid, :cid, 'open', now())
            ON CONFLICT (asset_id, cve_id) DO UPDATE
              SET status=EXCLUDED.status, detected_at=now()
            """
            ),
            {"aid": asset_id, "cid": cid},
        )

        # patch_candidates
        await session.execute(
            text(
                """
            INSERT INTO patch_candidates (asset_id, cve_id, fixed_version, kb, available)
            VALUES (:aid, :cid, :fv, :kb, :avail)
            ON CONFLICT DO NOTHING
            """
            ),
            {
                "aid": asset_id,
                "cid": cid,
                "fv": fixed_version,
                "kb": kb,
                "avail": patch_available,
            },
        )

        # counters
        sev = (cv["severity"] or "LOW").upper()
        if sev == "CRITICAL":
            critical += 1
        elif sev == "HIGH":
            high += 1

        if cv["published"]:
            if (oldest_date is None) or (cv["published"] < oldest_date):
                oldest_date = cv["published"]

    # 10) Priority score
    oldest_days = (
        (datetime.utcnow().date() - oldest_date).days if oldest_date else 0
    )
    prio = priority_score(
        sev_counts={"CRITICAL": critical, "HIGH": high},
        kev=bool(kev_ids),
        epss=max(epss_map.values()) if epss_map else 0.0,
        internet_facing=bool(asset_row.get("internet_facing")),
        criticality=asset_row.get("criticality"),
        oldest_days=oldest_days,
        patch_status=asset_row.get("patch_status"),
    )

    if auto_commit:
        await session.commit()

    return {
        "asset_id": asset_id,
        "open": len(matched_ids),
        "critical": critical,
        "high": high,
        "has_kev": bool(kev_ids),
        "patch_available": patch_avail_flag,
        "priority": prio,
        "matched_ids": matched_ids,
        "kev_ids": list(kev_ids),
        "patchable_ids": patchable_ids,
    }


# (Opsional) wrapper kompatibilitas; cukup meneruskan ke refresh_vulns
async def refresh_asset_vulns(asset, session, **kwargs) -> Dict[str, Any]:
    """
    Wrapper kompatibel bila ada caller lama yang mengirim object asset.
    Tidak melakukan manipulasi tabel link tambahan.
    """
    return await refresh_vulns(asset_id=asset.id if hasattr(asset, "id") else int(asset), session=session, **kwargs)
