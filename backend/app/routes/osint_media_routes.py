# app/routes/osint_media_routes.py


from io import BytesIO
from uuid import UUID
from typing import Optional

from fastapi import APIRouter, UploadFile, File, HTTPException, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from PIL import Image

from pathlib import Path
import os

from app.database import get_async_session
from app.models.osint_article import OsintArticle  # pastikan model ada
from app.routes.auth_routes import get_current_user  # user must be authenticated

# === Konfigurasi direktori & URL publik ===
BASE_DIR = Path(__file__).resolve().parents[2]
STATIC_DIR = BASE_DIR / "static"
THUMB_DIR = STATIC_DIR / "thumbnails"
THUMB_DIR.mkdir(parents=True, exist_ok=True)

PUBLIC_BASE = os.getenv("PUBLIC_BASE", "/public").rstrip("/") or "/public"
TARGET_W, TARGET_H = 1280, 720
OUTPUT_FORMAT = (os.getenv("THUMB_OUTPUT_FORMAT", "png") or "png").lower()  # png|jpeg|webp
OUTPUT_QUALITY = int(os.getenv("THUMB_OUTPUT_QUALITY", "92"))

# beberapa alias kolom thumbnail yang mungkin ada di model
_THUMB_ATTRS = (
    "thumbnail_url",
    "thumbnail",
    "cover_url",
    "image_url",
    "cover_image",
    "banner_url",
)

router = APIRouter(prefix="/api/osint", tags=["OSINT Media"])

def _set_thumb(article: OsintArticle, url: str) -> None:
    for attr in _THUMB_ATTRS:
        if hasattr(article, attr):
            try:
                setattr(article, attr, url)
            except Exception:
                pass

async def _get_article(db: AsyncSession, article_id: UUID) -> Optional[OsintArticle]:
    res = await db.execute(select(OsintArticle).where(OsintArticle.id == article_id))
    return res.scalars().first()

def _cover_resize(img: Image.Image, tw: int, th: int) -> Image.Image:
    """Resize with cover strategy (preserve aspect, then center-crop)."""
    iw, ih = img.size
    if iw == 0 or ih == 0:
        raise ValueError("Invalid image size")
    scale = max(tw / iw, th / ih)
    nw, nh = int(iw * scale), int(ih * scale)
    img2 = img.resize((nw, nh), Image.LANCZOS)
    # center crop
    left = max(0, (nw - tw) // 2)
    top = max(0, (nh - th) // 2)
    return img2.crop((left, top, left + tw, top + th))

def _public_url(name: str) -> str:
    return f"{PUBLIC_BASE}/thumbnails/{name}"

def _stable_filename(article_id: UUID) -> str:
    ext = "png" if OUTPUT_FORMAT not in {"jpeg", "webp"} else OUTPUT_FORMAT
    return f"{article_id}.{ext}"

@router.post("/articles/{article_id}/thumbnail/upload")
async def upload_article_thumbnail(
    article_id: UUID,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_async_session),
    user=Depends(get_current_user),  # minimal: harus login
):
    # Validasi artikel
    article = await _get_article(db, article_id)
    if not article:
        raise HTTPException(status_code=404, detail="Article not found")

    # Validasi MIME
    allowed = {"image/png", "image/jpeg", "image/webp"}
    content_type = (file.content_type or "").lower()
    if content_type not in allowed:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"Unsupported content type: {content_type}",
        )

    # Baca data (batasi ~15MB)
    raw = await file.read()
    if len(raw) > 15 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File too large (>15MB)")

    # Buka dan normalisasi
    try:
        img = Image.open(BytesIO(raw))
        # convert ke RGB utk JPEG/WEBP; biarkan RGBA utk PNG
        base = img.convert("RGB") if OUTPUT_FORMAT in {"jpeg", "webp"} else img.convert("RGBA")
        out = _cover_resize(base, TARGET_W, TARGET_H)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid image payload")

    # Simpan ke nama stabil berbasis article_id (overwrite)
    filename = _stable_filename(article_id)
    out_path = THUMB_DIR / filename

    save_kwargs = {}
    if OUTPUT_FORMAT in {"jpeg", "webp"}:
        save_kwargs["quality"] = max(1, min(100, OUTPUT_QUALITY))

    out.save(out_path, format=OUTPUT_FORMAT.upper(), **save_kwargs)

    # Update kolom thumbnail di DB
    url = _public_url(filename)
    _set_thumb(article, url)

    # sentuh updated_at kalau ada
    if hasattr(article, "updated_at"):
        from datetime import datetime
        article.updated_at = datetime.utcnow()

    await db.commit()
    try:
        await db.refresh(article)
    except Exception:
        pass

    return {
        "id": str(getattr(article, "id", article_id)),
        "thumbnail_url": url,
        "filename": filename,
        "width": TARGET_W,
        "height": TARGET_H,
        "content_type": f"image/{OUTPUT_FORMAT}",
    }

@router.delete("/articles/{article_id}/thumbnail")
async def delete_article_thumbnail(
    article_id: UUID,
    db: AsyncSession = Depends(get_async_session),
    user=Depends(get_current_user),
):
    article = await _get_article(db, article_id)
    if not article:
        raise HTTPException(status_code=404, detail="Article not found")

    # Hapus file fisik jika sesuai pola nama stabil
    for ext in ("png", "jpeg", "webp"):
        p = THUMB_DIR / f"{article_id}.{ext}"
        if p.exists():
            try:
                p.unlink()
            except Exception:
                pass

    # Kosongkan field-url kalau ada
    for attr in _THUMB_ATTRS:
        if hasattr(article, attr):
            try:
                setattr(article, attr, None)
            except Exception:
                pass

    if hasattr(article, "updated_at"):
        from datetime import datetime
        article.updated_at = datetime.utcnow()

    await db.commit()
    try:
        await db.refresh(article)
    except Exception:
        pass

    return {"ok": True}
