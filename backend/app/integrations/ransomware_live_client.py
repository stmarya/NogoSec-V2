# app/integrations/ransomware_live_client.py


import os
from typing import Any, Dict, List, Optional

import httpx


DEFAULT_BASE_URL = "https://api-pro.ransomware.live"


class RansomwareLiveClient:
    """
    Client sederhana untuk Ransomware.live PRO API.

    Konfigurasi via environment variable:
    - RANSOMWARE_LIVE_BASE_URL (opsional, default: https://api-pro.ransomware.live)
    - RANSOMWARE_LIVE_API_KEY  (wajib)
    """

    def __init__(
        self,
        base_url: Optional[str] = None,
        api_key: Optional[str] = None,
        timeout: float = 20.0,
    ) -> None:
        self.base_url = (base_url or os.getenv("RANSOMWARE_LIVE_BASE_URL") or DEFAULT_BASE_URL).rstrip("/")

        self.api_key = api_key or os.getenv("RANSOMWARE_LIVE_API_KEY") or ""
        if not self.api_key:
            # Biar error-nya jelas kalau lupa set API key
            raise RuntimeError("RANSOMWARE_LIVE_API_KEY is not set in environment")

        self._client = httpx.AsyncClient(
            base_url=self.base_url,
            headers={
                "X-API-KEY": self.api_key, 
                "User-Agent": "cti-app/1.0",
            },
            timeout=timeout,
        )

    async def close(self) -> None:
        await self._client.aclose()

    async def _get(
        self,
        path: str,
        params: Optional[Dict[str, Any]] = None,
    ) -> Any:
        """
        Helper GET generik.
        path: path relatif, misal '/victims/recent'
        """
        resp = await self._client.get(path, params=params)
        resp.raise_for_status()
        return resp.json()

    # ----------------- ENDPOINTS UTAMA -----------------

    async def validate_key(self) -> Dict[str, Any]:
        """
        GET /validate
        """
        return await self._get("/validate")

    async def get_stats(self) -> Dict[str, Any]:
        """
        GET /stats
        """
        return await self._get("/stats")

    async def get_recent_victims(
        self,
        order: str = "discovered",
    ) -> List[Dict[str, Any]]:
        """
        GET /victims/recent
        Params:
          - order: 'discovered' atau 'published'
        """
        data = await self._get("/victims/recent", params={"order": order})
        return data  # type: ignore[return-value]

    async def get_victim_detail(self, victim_id: str) -> Dict[str, Any]:
        """
        GET /victim/{victim_id}
        """
        return await self._get(f"/victim/{victim_id}")

    # (Opsional, buat nanti kalau mau dipakai)
    async def list_groups(self) -> List[Dict[str, Any]]:
        """
        GET /groups
        """
        data = await self._get("/groups")
        return data  # type: ignore[return-value]


# Dependency untuk FastAPI
async def get_ransomware_client() -> RansomwareLiveClient:
    client = RansomwareLiveClient()
    try:
        yield client
    finally:
        await client.close()
