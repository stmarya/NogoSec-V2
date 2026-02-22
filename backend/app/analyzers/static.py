# app/analyzers/static.py

import os, re, tempfile, hashlib, mimetypes, json
from typing import Any, Dict, List, Optional, Tuple

# Opsional: pefile, yara, python-magic (kalau tidak terpasang, kita fallback)
try:
    import pefile  # type: ignore
except Exception:
    pefile = None  # noqa

try:
    import yara  # type: ignore
except Exception:
    yara = None  # noqa

try:
    import magic  # type: ignore
except Exception:
    magic = None  # noqa


PRINTABLE_RE = re.compile(rb"[ -~]{4,}")  # ASCII chars 0x20..0x7E min len 4

def _extract_strings(data: bytes, limit: int = 300, maxlen: int = 200) -> List[str]:
    strings: List[str] = []
    for m in PRINTABLE_RE.finditer(data):
        s = m.group()[:maxlen]
        try:
            strings.append(s.decode("utf-8", errors="ignore"))
        except Exception:
            continue
        if len(strings) >= limit:
            break
    return strings

def _file_magic(path: str, data_head: bytes) -> Tuple[str, str]:
    # (mime, magic_desc)
    mime = "application/octet-stream"
    desc = ""
    if magic:
        try:
            m = magic.Magic(mime=True)  # type: ignore
            mime = m.from_file(path) or mime
            m2 = magic.Magic()  # type: ignore
            desc = m2.from_file(path) or ""
        except Exception:
            pass
    if not desc:
        # fallback ke mimetypes doang
        guess, _ = mimetypes.guess_type(path)
        if guess:
            mime = guess
        if data_head.startswith(b"MZ"):
            desc = "PE executable or DLL"
        elif data_head.startswith(b"\x7FELF"):
            desc = "ELF binary"
        elif data_head[:4] in (b"%PDF",):
            desc = "PDF document"
    return mime, desc

def _analyze_pe(path: str) -> Dict[str, Any]:
    if not pefile:
        return {"available": False, "reason": "pefile not installed"}
    try:
        pe = pefile.PE(path, fast_load=True)  # type: ignore
        pe.parse_data_directories()  # type: ignore
        imports = []
        if hasattr(pe, "DIRECTORY_ENTRY_IMPORT"):
            for entry in pe.DIRECTORY_ENTRY_IMPORT:  # type: ignore
                dll = entry.dll.decode(errors="ignore") if isinstance(entry.dll, bytes) else str(entry.dll)
                funcs = []
                for imp in entry.imports:  # type: ignore
                    name = None
                    if hasattr(imp, "name") and imp.name:
                        name = imp.name.decode(errors="ignore") if isinstance(imp.name, bytes) else str(imp.name)
                    funcs.append(name or f"ord_{getattr(imp,'ordinal',0)}")
                imports.append({"dll": dll, "functions": funcs})
        sections = []
        if hasattr(pe, "sections"):
            for s in pe.sections:  # type: ignore
                nm = s.Name.rstrip(b"\x00").decode(errors="ignore")
                sections.append({
                    "name": nm,
                    "virtual_size": int(getattr(s, "Misc_VirtualSize", 0)),
                    "raw_size": int(getattr(s, "SizeOfRawData", 0)),
                    "entropy": round(float(getattr(s, "get_entropy", lambda: 0.0)() ), 3),
                })
        imphash = None
        try:
            imphash = pe.get_imphash()  # type: ignore
        except Exception:
            pass
        return {"available": True, "imphash": imphash, "imports": imports, "sections": sections}
    except Exception as e:
        return {"available": False, "reason": str(e)}

def _run_yara(path: str) -> Dict[str, Any]:
    # Jalankan semua rule *.yar di direktori YARA_RULES_DIR (opsional)
    rules_dir = os.getenv("YARA_RULES_DIR")
    if not rules_dir or not os.path.isdir(rules_dir) or not yara:
        return {"available": False}
    try:
        sources = {}
        for fn in os.listdir(rules_dir):
            if fn.lower().endswith((".yar", ".yara")):
                with open(os.path.join(rules_dir, fn), "r", encoding="utf-8", errors="ignore") as f:
                    sources[fn] = f.read()
        if not sources:
            return {"available": False}
        compiled = yara.compile(sources=sources)  # type: ignore
        matches = compiled.match(path, timeout=10)  # type: ignore
        out = []
        for m in matches:
            strings = []
            for (off, sid, val) in getattr(m, "strings", []):
                try:
                    if isinstance(val, bytes):
                        val = val[:80].decode("utf-8", errors="ignore")
                    strings.append({"offset": off, "id": sid, "data": val})
                except Exception:
                    continue
            out.append({
                "rule": getattr(m, "rule", ""),
                "tags": list(getattr(m, "tags", [])),
                "meta": dict(getattr(m, "meta", {})),
                "strings": strings[:10],
            })
        return {"available": True, "matches": out}
    except Exception as e:
        return {"available": False, "error": str(e)}

def analyze_upload_file(upload_file, sha256: Optional[str]=None, strings_limit: int=300) -> Dict[str, Any]:
    """
    Jalankan analisis statik ringan pada file upload:
      - magic/mime
      - strings (ASCII)
      - PE info (imphash, sections, imports) jika pefile tersedia
      - YARA (opsional, jika YARA_RULES_DIR & yara tersedia)
    Mengembalikan dict siap simpan JSONB.
    """
    with tempfile.NamedTemporaryFile(delete=False) as tmp:
        tmp.write(upload_file.file.read())
        tmp_path = tmp.name
    try:
        # reset pointer biar bisa dipakai lagi di tempat lain kalau perlu
        try:
            upload_file.file.seek(0)
        except Exception:
            pass

        with open(tmp_path, "rb") as f:
            head = f.read(4096)
        mime, magic_desc = _file_magic(tmp_path, head)

        # strings: baca paling banyak N MB (default 4MB) agar ringan
        max_bytes = int(os.getenv("ANALYZER_MAX_BYTES", "4194304"))
        with open(tmp_path, "rb") as f:
            data = f.read(max_bytes)
        strings = _extract_strings(data, limit=strings_limit)

        # SHA256 jika belum
        if not sha256:
            h = hashlib.sha256()
            with open(tmp_path, "rb") as f:
                for chunk in iter(lambda: f.read(1024*1024), b""):
                    h.update(chunk)
            sha256 = h.hexdigest()

        peinfo = _analyze_pe(tmp_path)
        yara_res = _run_yara(tmp_path)

        return {
            "sha256": sha256,
            "mime": mime,
            "magic": magic_desc,
            "strings": strings,
            "pe": peinfo,
            "yara": yara_res,
        }
    finally:
        try:
            os.unlink(tmp_path)
        except Exception:
            pass
