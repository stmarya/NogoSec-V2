# backend/app/services/thumbnails_ai.py — FULL FINAL VERSION (Editorial Hero + Stable Filename)


import base64
import hashlib
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Optional, Dict, Tuple

from PIL import Image, ImageDraw, ImageFont

# ---------- Config ----------
BASE_DIR = Path(__file__).resolve().parents[2]

# Public base (selaras dengan app.main: /public/thumbnails -> redirect ke /static/thumbnails)
PUBLIC_BASE = os.getenv("PUBLIC_BASE", "/public").rstrip("/") or "/public"

# Folder penyimpanan fisik
THUMB_DIR = BASE_DIR / "static" / "thumbnails"
THUMB_DIR.mkdir(parents=True, exist_ok=True)

# Resolusi 16:9
THUMB_W, THUMB_H = (1280, 720)
THUMB_SIZE_STR = f"{THUMB_W}x{THUMB_H}"

# Engine: openai | gemini | placeholder
ENGINE = os.getenv("THUMBNAIL_ENGINE", "openai").lower().strip()

# OpenAI
OPENAI_MODEL = os.getenv("OPENAI_IMAGE_MODEL", "gpt-image-1")
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")

# Gemini (Images/Imagen 3 / Google AI Studio)
GEMINI_MODEL = os.getenv("GEMINI_IMAGE_MODEL", "imagen-3.0-generate")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "") or os.getenv("GOOGLE_API_KEY", "")

# Output
OUTPUT_FORMAT = (os.getenv("THUMB_OUTPUT_FORMAT", "png") or "png").lower()  # png|jpeg|webp
OUTPUT_QUALITY = int(os.getenv("THUMB_OUTPUT_QUALITY", "92"))  # utk jpeg/webp

# ---------- Lazy SDK imports ----------
# OpenAI
try:
    from openai import OpenAI as _OpenAI  # type: ignore
    from openai import APIError as _OpenAIAPIError  # type: ignore
    from openai import RateLimitError as _OpenAIRateLimit  # type: ignore
except Exception:
    _OpenAI = None
    class _OpenAIAPIError(Exception): ...
    class _OpenAIRateLimit(Exception): ...

# Gemini (coba google-genai baru; fallback google-generativeai lama)
_GEMINI_CLIENT_KIND = None
try:
    import google.genai as _google_genai  # type: ignore
    _GEMINI_CLIENT_KIND = "google-genai"
except Exception:
    try:
        import google.generativeai as _google_gemini  # type: ignore
        _GEMINI_CLIENT_KIND = "google-generativeai"
    except Exception:
        _google_genai = None
        _google_gemini = None
        _GEMINI_CLIENT_KIND = None


# ---------- Data types ----------
@dataclass
class ThumbnailRequest:
    title: str
    category: Optional[str] = None
    summary: Optional[str] = None
    keywords: Optional[list[str]] = None
    seed: Optional[str] = None
    custom_prompt: Optional[str] = None


# ---------- Editorial Hero Guidance ----------
EDITORIAL_HERO_CORE = """
You are art-directing an **editorial hero image** for a cybersecurity article.
It must feel premium, minimal, and contextual — the kind of banner used by
tech news outlets on the web.

Composition:
- 16:9 canvas (1280x720) with clear focal point.
- Rule-of-thirds: place subject slightly off-center; leave clean negative space.
- Depth cues (layering, soft glows, subtle volumetric light), tasteful bokeh.
- Avoid clutter; a few bold shapes are better than many tiny ones.

Rendering style:
- Modern editorial illustration / stylized 3D / abstract-geometric.
- Soft rim-light, subtle gradients, glass/cyber textures are welcome.
- Photoreal elements allowed only as abstracted forms (no specific products).

Strict do-nots:
- Absolutely **no text**, **no numbers**, **no watermarks**, **no brand logos**.
- No screenshots or UI dumps.
- No real people or identifiable faces; silhouettes or abstract avatars are OK.
- No gore or fearmongering imagery.

Output:
- Single image, 1280x720. High contrast, web-safe. Clean edges, no borders.
"""

# ---------- Prompt presets (category → art direction) ----------
CATEGORY_PRESETS: Dict[str, Dict[str, str]] = {
    "threat actor": {
        "palette": "deep navy, charcoal, electric cyan accents, faint red rim-light",
        "motifs": "hooded silhouette or abstract avatar, code rain, surveillance hints, network grid",
        "vibe": "stealthy, clandestine, cinematic"
    },
    "ransomware": {
        "palette": "midnight purple, cyber magenta, teal highlights",
        "motifs": "encrypted file icons, padlock motif, glitch shards, broken geometry",
        "vibe": "urgent, high-stakes, technological"
    },
    "ddos": {
        "palette": "dark indigo base, neon teal/magenta surge",
        "motifs": "overwhelmed nodes, packet waveforms, radial connection bursts",
        "vibe": "massive scale, kinetic energy, network overload"
    },
    "vulnerability": {
        "palette": "cool cyan, amber highlights, graphite background",
        "motifs": "exploded component diagrams, scanning beams, hex/circuit overlays",
        "vibe": "analytical, forensic, precise"
    },
    "data breach": {
        "palette": "deep blue base, alarm red accents, white highlights",
        "motifs": "fractured shield, data stream leakage, torn perimeter lines",
        "vibe": "exposed, critical, controlled urgency"
    },
    "osint": {
        "palette": "cobalt, teal, cool gray neutrals",
        "motifs": "magnifying glass abstraction, link analysis graph, map hints; no real brands",
        "vibe": "investigative, structured, methodical"
    },
    "default": {
        "palette": "deep navy base, neon cyan/magenta accents",
        "motifs": "abstract network graphs, circuitry, geometric volumes",
        "vibe": "futuristic, confident, clean"
    },
}

def _normalize_category(cat: Optional[str]) -> str:
    if not cat:
        return "default"
    key = cat.lower().strip()
    for k in CATEGORY_PRESETS.keys():
        if k in key:
            return k
    if "actor" in key or "ta" in key:
        return "threat actor"
    if "vuln" in key or "cve" in key:
        return "vulnerability"
    return "default"

# ---------- Utils ----------
def _safe_filename(seed: str) -> str:
    h = hashlib.sha256(seed.encode("utf-8")).hexdigest()[:24]
    ext = "png" if OUTPUT_FORMAT not in {"jpeg", "webp"} else OUTPUT_FORMAT
    return f"{h}.{ext}"

def _join_keywords(kw: Optional[list[str]]) -> str:
    if not kw:
        return ""
    cleaned = [str(x).strip() for x in kw if str(x).strip()]
    return ", ".join(cleaned)

def _build_prompt(req: ThumbnailRequest) -> str:
    if req.custom_prompt:
        return req.custom_prompt.strip()

    cat_key = _normalize_category(req.category)
    preset = CATEGORY_PRESETS.get(cat_key, CATEGORY_PRESETS["default"])

    title = (req.title or "").strip()
    summary = (req.summary or "").strip()
    kw = _join_keywords(req.keywords)

    contextual_spec = f"""
Context to reflect (use as abstract inspiration, not literal text):
- Article title: "{title}"
- Summary: "{summary}"
- Keywords: {kw or "(none)"}
From this context, infer 1–3 **visual metaphors** or **abstract motifs** that best represent the topic.
Do NOT render text or numbers from the title. Do NOT show real logos or product UIs.
"""

    art_direction = f"""
Art direction for **{cat_key}**:
- Color palette: {preset["palette"]}.
- Primary motifs: {preset["motifs"]}.
- Mood: {preset["vibe"]}.
- Keep it minimal and premium; strong focal subject with negative space for potential headline overlay.
- Subtle lighting gradients; gentle glow; crisp, high-contrast silhouette.
"""

    negatives = """
Avoid:
- Any text, numerals, captions, or watermarks.
- UI screenshots, terminal dumps, or brand-identifiable elements.
- Over-busy backgrounds; noisy patterns; low contrast.
"""

    return (
        EDITORIAL_HERO_CORE.strip()
        + "\n\n"
        + contextual_spec.strip()
        + "\n\n"
        + art_direction.strip()
        + "\n\n"
        + negatives.strip()
        + f"\n\nOutput size: {THUMB_SIZE_STR}."
    )

def _text_size(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont) -> Tuple[int, int]:
    bbox = draw.textbbox((0, 0), text, font=font)
    return bbox[2] - bbox[0], bbox[3] - bbox[1]

def _pick_font(size_main: int = 46, size_small: int = 22) -> Tuple[ImageFont.ImageFont, ImageFont.ImageFont]:
    try:
        font_path = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
        if os.name == "nt":
            for cand in [
                "C:/Windows/Fonts/arialbd.ttf",
                "C:/Windows/Fonts/segoeuib.ttf",
                "C:/Windows/Fonts/segoeui.ttf",
            ]:
                if Path(cand).exists():
                    font_path = cand
                    break
        return ImageFont.truetype(font_path, size_main), ImageFont.truetype(font_path, size_small)
    except Exception:
        f = ImageFont.load_default()
        return f, f

def _save_binary(filepath: Path, binary: bytes) -> None:
    filepath.parent.mkdir(parents=True, exist_ok=True)
    with open(filepath, "wb") as f:
        f.write(binary)

def _placeholder(filepath: Path, title: str, category: Optional[str]) -> None:
    seed = f"{category or ''}-{title}"
    r = int(hashlib.md5(seed.encode()).hexdigest()[0:2], 16)
    g = int(hashlib.md5(seed.encode()).hexdigest()[2:4], 16)
    b = int(hashlib.md5(seed.encode()).hexdigest()[4:6], 16)
    bg = (40 + r // 2, 30 + g // 2, 50 + b // 2, 255)

    img = Image.new("RGBA", (THUMB_W, THUMB_H), color=bg)
    draw = ImageDraw.Draw(img)
    font, font_small = _pick_font()

    # tag kategori kiri-atas
    draw.text((36, 30), (category or "CTI").upper(), font=font_small, fill=(255, 255, 255, 255))

    # bar bawah semi transparan + judul
    t = title if len(title) <= 60 else title[:57] + "…"
    tw, th = _text_size(draw, t, font)
    pad = 20
    rect_top = THUMB_H - (th + pad * 2)

    overlay = Image.new("RGBA", (THUMB_W, THUMB_H), (0, 0, 0, 0))
    odraw = ImageDraw.Draw(overlay)
    odraw.rectangle([(0, rect_top), (THUMB_W, THUMB_H)], fill=(6, 6, 20, 210))
    img = Image.alpha_composite(img, overlay)

    draw = ImageDraw.Draw(img)
    draw.text(((THUMB_W - tw) / 2, THUMB_H - th - pad), t, font=font, fill=(255, 255, 255, 255))

    out = img.convert("RGB") if OUTPUT_FORMAT in {"jpeg", "webp"} else img
    save_kwargs = {}
    if OUTPUT_FORMAT in {"jpeg", "webp"}:
        save_kwargs.update(dict(quality=max(1, min(100, OUTPUT_QUALITY))))
    out.save(filepath, format=OUTPUT_FORMAT.upper(), **save_kwargs)

# ---------- Engine adapters ----------
def _gen_openai(req: ThumbnailRequest) -> Optional[bytes]:
    if not (_OpenAI and OPENAI_API_KEY):
        return None
    client = _OpenAI(api_key=OPENAI_API_KEY)
    prompt = _build_prompt(req)
    try:
        resp = client.images.generate(
            model=OPENAI_MODEL,
            prompt=prompt,
            size=THUMB_SIZE_STR,
            response_format="b64_json",
            n=1,
        )
        b64 = resp.data[0].b64_json
        return base64.b64decode(b64)
    except (_OpenAIRateLimit, _OpenAIAPIError, Exception):
        return None

def _gen_gemini(req: ThumbnailRequest) -> Optional[bytes]:
    if not (_GEMINI_CLIENT_KIND and GEMINI_API_KEY):
        return None
    prompt = _build_prompt(req)

    # google-genai (SDK terbaru)
    if _GEMINI_CLIENT_KIND == "google-genai":
        try:
            client = _google_genai.Client(api_key=GEMINI_API_KEY)  # type: ignore
            image = client.images.generate(
                model=GEMINI_MODEL,
                prompt=prompt,
                size=THUMB_SIZE_STR,
            )
            if hasattr(image, "bytes"):
                return image.bytes  # type: ignore[attr-defined]
            if hasattr(image, "data") and getattr(image, "data"):
                b64 = getattr(image.data[0], "b64_json", None)  # type: ignore[index]
                if b64:
                    return base64.b64decode(b64)
            return None
        except Exception:
            return None

    # google-generativeai (SDK lama)
    if _GEMINI_CLIENT_KIND == "google-generativeai":
        try:
            _google_gemini.configure(api_key=GEMINI_API_KEY)  # type: ignore
            model = _google_gemini.GenerativeModel(GEMINI_MODEL)  # type: ignore
            if hasattr(model, "generate_image"):  # type: ignore
                res = model.generate_image(prompt=prompt, size=THUMB_SIZE_STR)  # type: ignore
            elif hasattr(model, "generate"):  # text-only → skip
                return None
            else:
                return None

            if hasattr(res, "candidates") and res.candidates:
                cand = res.candidates[0]
                if hasattr(cand, "data") and cand.data:
                    b64 = getattr(cand.data[0], "b64_json", None)  # type: ignore[index]
                    if b64:
                        return base64.b64decode(b64)
            if hasattr(res, "bytes"):
                return res.bytes  # type: ignore[attr-defined]
            return None
        except Exception:
            return None

    return None

# ---------- Public API ----------
def generate_ai_thumbnail(
    req: ThumbnailRequest,
    *,
    filename: Optional[str] = None,  # gunakan nama file tetap (stabil per artikel) bila diisi
) -> str:
    """
    Generate thumbnail image and return PUBLIC URL path (e.g., /public/thumbnails/xxx.png).

    Dua mode penyimpanan:
    - Tanpa `filename`: nama file = hash(seed) → deterministik & cacheable (tidak overwrite).
    - Dengan `filename`: selalu disimpan ke nama itu → cocok untuk "1 artikel = 1 file" (overwrite saat regenerate).

    Catatan:
    - `PUBLIC_BASE` default "/public". Di app.main, /public/thumbnails di-redirect ke /static/thumbnails.
    - File fisik disimpan ke: static/thumbnails/<nama>.
    """
    seed = (req.seed or f"{req.category or ''}::{req.title}").strip()
    default_name = _safe_filename(seed)
    out_name = filename if filename else default_name
    filepath = THUMB_DIR / out_name
    public_url = f"{PUBLIC_BASE}/thumbnails/{out_name}"

    # Cache hit (hanya untuk mode hash-name). Untuk filename tetap: boleh overwrite.
    if filepath.exists() and not filename:
        return public_url

    binary: Optional[bytes] = None
    engine = ENGINE

    if engine == "openai":
        binary = _gen_openai(req)
        if binary is None and GEMINI_API_KEY:
            binary = _gen_gemini(req)
    elif engine == "gemini":
        binary = _gen_gemini(req)
        if binary is None and OPENAI_API_KEY:
            binary = _gen_openai(req)

    # placeholder jika gagal
    if not binary:
        _placeholder(filepath, req.title, req.category)
        return public_url

    # simpan hasil AI
    _save_binary(filepath, binary)

    # pastikan ekstensi sesuai OUTPUT_FORMAT
    wanted_suffix = f".{OUTPUT_FORMAT}"
    if filepath.suffix.lower() != wanted_suffix:
        try:
            img = Image.open(filepath)
            out = img.convert("RGB") if OUTPUT_FORMAT in {"jpeg", "webp"} else img
            out.save(
                filepath.with_suffix(wanted_suffix),
                format=OUTPUT_FORMAT.upper(),
                **({"quality": max(1, min(100, OUTPUT_QUALITY))} if OUTPUT_FORMAT in {"jpeg", "webp"} else {}),
            )
            try:
                filepath.unlink(missing_ok=True)  # type: ignore[arg-type]
            except Exception:
                pass
            out_name = filepath.with_suffix(wanted_suffix).name
            public_url = f"{PUBLIC_BASE}/thumbnails/{out_name}"
        except Exception:
            pass

    return public_url
