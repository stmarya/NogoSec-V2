# app/routes/ransomware_debug_routes.py


from typing import Any, Dict, List, Union

from fastapi import APIRouter, Depends, Query, HTTPException, status
from httpx import HTTPStatusError  # untuk tangkap error dari ransomware.live

from app.integrations.ransomware_live_client import (
    RansomwareLiveClient,
    get_ransomware_client,
)
from app.deps.rbac import get_current_user  # supaya hanya user login yang bisa akses


router = APIRouter(
    prefix="/api/debug/ransomware",
    tags=["debug-ransomware"],
)


def _extract_victims_container(data: Any) -> Dict[str, Any]:
    """
    Helper untuk mengekstrak list victims dari response ransomware.live.

    Bentuk yang kita expect (kemungkinan besar):
      {
        "client": "...",
        "victims": [ ... ],
        "last_update": "..."
      }

    Tapi kalau langsung list, juga kita handle.
    """
    meta: Dict[str, Any] = {}
    victims_list: List[Dict[str, Any]] = []

    # Kalau langsung list → treat sebagai victims
    if isinstance(data, list):
        victims_list = data
        meta = {}
    elif isinstance(data, dict):
        # Cari key yang kira-kira berisi list victims
        candidates = ("victims", "data", "results", "items")
        found_list: Union[List[Any], None] = None

        for key in candidates:
            val = data.get(key)
            if isinstance(val, list):
                found_list = val
                break

        if found_list is None:
            # Tidak ada list jelas, kemungkinan data cuma berisi single objek
            # Kita treat sebagai satu victim
            victims_list = [data]
            meta = {}
        else:
            victims_list = list(found_list)
            # Meta = semua field selain array victims/data/results/items yang dipakai
            meta = {
                k: v
                for k, v in data.items()
                if k not in candidates or (k in candidates and not isinstance(data.get(k), list))
            }
    else:
        # Bentuk aneh, fallback
        victims_list = []
        meta = {"raw_type": str(type(data))}

    return {"victims": victims_list, "meta": meta}


@router.get("/validate")
async def debug_validate(
    client: RansomwareLiveClient = Depends(get_ransomware_client),
    user: Any = Depends(get_current_user),
) -> Dict[str, Any]:
    """
    Cek apakah API key ransomware.live PRO valid.
    """
    try:
        return await client.validate_key()
    except HTTPStatusError as e:
        # Error dari sisi ransomware.live (HTTP 4xx/5xx)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail={
                "upstream_status": e.response.status_code,
                "upstream_url": str(e.request.url),
                "upstream_body": e.response.text[:500],
            },
        )
    except Exception as e:
        # Error lain (network, JSON parse, dst)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Unexpected error calling ransomware.live /validate: {e}",
        )


@router.get("/stats")
async def debug_stats(
    client: RansomwareLiveClient = Depends(get_ransomware_client),
    user: Any = Depends(get_current_user),
) -> Dict[str, Any]:
    """
    Ambil statistik global dari /stats.
    """
    try:
        return await client.get_stats()
    except HTTPStatusError as e:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail={
                "upstream_status": e.response.status_code,
                "upstream_url": str(e.request.url),
                "upstream_body": e.response.text[:500],
            },
        )
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Unexpected error calling ransomware.live /stats: {e}",
        )


@router.get("/victims/recent")
async def debug_recent_victims(
    order: str = Query(
        "discovered",
        regex="^(discovered|published)$",
        description="Urutan victims: discovered atau published",
    ),
    limit: int = Query(10, ge=1, le=100),
    client: RansomwareLiveClient = Depends(get_ransomware_client),
    user: Any = Depends(get_current_user),
) -> Dict[str, Any]:
    """
    Ambil sample recent victims langsung dari API PRO (tanpa DB),
    dengan detail error jika upstream gagal.

    Output:
      {
        "count": <total victims di response>,
        "sample_limit": <limit yang diminta>,
        "sample": [ ... beberapa victim ... ],
        "meta": { ... client/last_update/dll kalau ada ... }
      }
    """
    try:
        raw_data: Any = await client.get_recent_victims(order=order)
    except HTTPStatusError as e:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail={
                "upstream_status": e.response.status_code,
                "upstream_url": str(e.request.url),
                "upstream_body": e.response.text[:500],
            },
        )
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Unexpected error calling ransomware.live /victims/recent: {e}",
        )

    container = _extract_victims_container(raw_data)
    victims: List[Dict[str, Any]] = container["victims"]
    meta: Dict[str, Any] = container["meta"]

    sample = victims[:limit] if victims else []

    return {
        "count": len(victims),
        "sample_limit": limit,
        "sample": sample,
        "meta": meta,
    }


@router.get("/victim/{victim_id}")
async def debug_victim_detail(
    victim_id: str,
    client: RansomwareLiveClient = Depends(get_ransomware_client),
    user: Any = Depends(get_current_user),
) -> Dict[str, Any]:
    """
    Ambil detail 1 victim by victim_id.
    """
    try:
        return await client.get_victim_detail(victim_id)
    except HTTPStatusError as e:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail={
                "upstream_status": e.response.status_code,
                "upstream_url": str(e.request.url),
                "upstream_body": e.response.text[:500],
            },
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Unexpected error calling ransomware.live /victim/{victim_id}: {exc}",
        )
