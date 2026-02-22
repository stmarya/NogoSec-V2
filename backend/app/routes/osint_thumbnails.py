

import imghdr
import os
from pathlib import Path
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, UploadFile, File, Depends, HTTPException, status
from fastapi.responses import JSONResponse
from PIL import Image, UnidentifiedImageError
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_async_session
from app.deps.rbac import get_current_admin
from app.models.osint_article import OsintArticle

# ========= Konfigurasi path & URL publik (selaras thumbnails_ai.py + main.py) =========
BASE_DIR = Path(__file__).resolve().parents[2]
PUBLIC_BASE = os.getenv("PUBLIC_BASE", "/public").rstrip("/") or "/public"
THUMB_DIR = BASE_DIR / "static" / "thumbnails"
THUMB_DIR.mkdir(parents=True, exist_ok=True)

# ekstensi yang diizinkan & content-type
_ALLOWED_EXT = {"png", "jpg", "jpeg", "webp"}
_ALLOWED_CT  = {"image/png", "image/jpeg", "image/webp"}

# daftar alias kolom thumbnail di model
_THUMB_ATTRS = ("thumbnail_url", "thumbnail", "cover_url", "image_url", "cover_image", "banner_url")

router = APIRouter(prefix="/api/osint/articles", tags=["OSINT Articles - Thumbnails"])

def _set_thumb(article: OsintArticle, url: str) -> None:
    for attr in _THUMB_ATTRS:
        if hasattr(article, attr):
            try:
                setattr(article, attr, url)
            except Exception:
                pass

def _article_thumb_filename(article_id: UUID, ext: str) -> str:
    ext = ext.lower()
    if ext == "jpg":
        ext = "jpeg"
    if ext not in _ALLOWED_EXT:
        ext = "png"
    return f"article-{str(article_id).lower()}.{ext}"

def _public_url_for(filename: str) -> str:
    return f"{PUBLIC_BASE}/thumbnails/{filename}"

def _guess_ext_by_bytes(b: bytes) -> Optional[str]:
    # imghdr returns: 'png' | 'jpeg' | 'gif' | 'webp' | None
    kind = imghdr.what(None, h=b)
    if kind == "jpeg":
        return "jpeg"
    if kind in {"png", "webp"}:
        return kind
    # fallback akan dipastikan via Pillow open()
    return None

def _cleanup_old_variants(article_id: UUID) -> None:
    # hapus semua file artikel ini (semua ekstensi) biar tidak numpuk
    stem = f"article-{str(article_id).lower()}."
    for ext in _ALLOWED_EXT:
        p = THUMB_DIR / f"{stem}{'jpeg' if ext=='jpg' else ext}"
        try:
            if p.exists():
                p.unlink()
        except Exception:
            pass

@router.post("/{article_id}/thumbnail/upload")
async def upload_article_thumbnail(
    article_id: UUID,
    file: UploadFile = File(...),
    session: AsyncSession = Depends(get_async_session),
    _: None = Depends(get_current_admin),
):
    # 1) Validasi artikel
    article: Optional[OsintArticle] = await session.get(OsintArticle, article_id)
    if not article:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Article not found")

    # 2) Validasi file dasar
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename")

    # content-type check (longgar tapi diarahkan ke image/*)
    content_type = (file.content_type or "").lower()
    if content_type and (content_type not in _ALLOWED_CT) and (not content_type.startswith("image/")):
        raise HTTPException(status_code=415, detail=f"Unsupported Content-Type: {content_type}")

    # 3) Baca bytes (batasi ~ 5MB)
    MAX_BYTES = 5 * 1024 * 1024
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Empty file")
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="File too large (max 5MB)")

    # 4) Tentukan ekstensi
    ext = None
    # a) dari nama file
    name = file.filename
    if "." in name:
        ext = name.rsplit(".", 1)[-1].lower().strip()
        if ext == "jpg":
            ext = "jpeg"
    if ext not in _ALLOWED_EXT:
        ext = None
    # b) dari bytes (imghdr)
    if not ext:
        g = _guess_ext_by_bytes(data)
        if g:
            ext = g
    # c) dari Pillow
    try:
        img = Image.open(Path(file.filename) if file.filename else None)
    except Exception:
        # jika input bukan file path, coba dari bytes
        try:
            from io import BytesIO
            img = Image.open(BytesIO(data))
        except UnidentifiedImageError:
            raise HTTPException(status_code=415, detail="Not a valid image")

    fmt = (img.format or "").lower()
    if not ext and fmt:
        ext = "jpeg" if fmt == "jpg" else fmt
    if ext not in _ALLOWED_EXT:
        # normalisasi fallback
        ext = "png"

    # 5) Overwrite stabil: hapus varian lama lalu simpan baru
    _cleanup_old_variants(article_id)
    filename = _article_thumb_filename(article_id, ext)
    dest = THUMB_DIR / filename

    # Simpan dengan konversi ringan agar valid dan terkompresi wajar
    # - PNG → simpan apa adanya
    # - JPEG/WEBP → konversi RGB & set kualitas
    try:
        if ext in {"jpeg", "webp"}:
            if img.mode not in {"RGB", "L"}:
                img = img.convert("RGB")
            save_kw = {"quality": 92} if ext in {"jpeg", "webp"} else {}
            img.save(dest, format=ext.upper(), **save_kw)
        else:
            img.save(dest, format=ext.upper())
    except Exception:
        # fallback raw write kalau save() gagal
        with open(dest, "wb") as f:
            f.write(data)

    # 6) Update URL di artikel (ke semua alias kolom yg tersedia)
    public_url = _public_url_for(filename)
    _set_thumb(article, public_url)

    # sentuh updated_at kalau ada
    from datetime import datetime
    if hasattr(article, "updated_at"):
        article.updated_at = datetime.utcnow()

    await session.commit()
    try:
        await session.refresh(article)
    except Exception:
        pass

    return {
        "id": str(getattr(article, "id", article_id)),
        "thumbnail_url": public_url,
        "message": "Thumbnail uploaded",
    }


@router.delete("/{article_id}/thumbnail")
async def remove_article_thumbnail(
    article_id: UUID,
    session: AsyncSession = Depends(get_async_session),
    _: None = Depends(get_current_admin),
):
    # Opsional: hapus file & kosongkan kolom thumbnail di DB
    article: Optional[OsintArticle] = await session.get(OsintArticle, article_id)
    if not article:
        raise HTTPException(status_code=404, detail="Article not found")

    # hapus file-file lama
    _cleanup_old_variants(article_id)

    # kosongkan field yang ada
    for attr in _THUMB_ATTRS:
        if hasattr(article, attr):
            try:
                setattr(article, attr, None)
            except Exception:
                pass

    from datetime import datetime
    if hasattr(article, "updated_at"):
        article.updated_at = datetime.utcnow()

    await session.commit()
    try:
        await session.refresh(article)
    except Exception:
        pass

    return JSONResponse({"id": str(article_id), "message": "Thumbnail removed"})
