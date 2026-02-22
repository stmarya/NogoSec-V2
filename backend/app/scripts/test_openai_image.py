import os, base64
from pathlib import Path

# ---- config
API_KEY = os.getenv("OPENAI_API_KEY", "")
MODEL = os.getenv("OPENAI_IMAGE_MODEL", "gpt-image-1")
OUT_DIR = Path(__file__).resolve().parents[1] / "static" / "thumbnails"
OUT_DIR.mkdir(parents=True, exist_ok=True)
OUT_FILE = OUT_DIR / "test_openai.png"

# lazy import to avoid hard fail if package missing
try:
    from openai import OpenAI
except Exception as e:
    print("[ERR] openai package belum terinstall. pip install openai")
    raise

if not API_KEY:
    raise SystemExit("[ERR] OPENAI_API_KEY belum di-set")

client = OpenAI(api_key=API_KEY)
prompt = """Cinematic cyber threat intelligence abstract, 16:9, no text/logos,
neon cyan/magenta glow, circuit patterns, clean negative space."""

print("[INFO] Calling OpenAI images.generate...")
resp = client.images.generate(
    model=MODEL,
    prompt=prompt,
    size="1280x720",
    response_format="b64_json",
    n=1,
)

b64 = resp.data[0].b64_json
binary = base64.b64decode(b64)
OUT_FILE.write_bytes(binary)

print("[OK] Saved:", OUT_FILE)
print("[URL] http://localhost:8000/static/thumbnails/" + OUT_FILE.name)
