# app/services/llm_client.py


import os
import json
import re
from typing import Optional, Dict, Any, Tuple

import httpx
import markdown2


# Endpoint Gemini Flash API custom milik user
GEMINI_FLASH_API_URL = os.getenv(
    "GEMINI_FLASH_API_URL",
    "http://localhost:4000/generate-text",
)


class LLMError(RuntimeError):
    """General wrapper for LLM errors."""


# ========================================================================
# Helper — Clean JSON fenced block
# ========================================================================

def _extract_json_block(text: str) -> str:
    """Clean fenced ```json blocks from model output."""
    if not isinstance(text, str):
        raise LLMError(f"LLM output is not a string: {type(text)!r}")

    cleaned = text.strip()

    if cleaned.startswith("```"):
        cleaned = "\n".join(cleaned.split("\n")[1:])

    if cleaned.endswith("```"):
        cleaned = cleaned[:-3]

    return cleaned.strip()


# ========================================================================
# Helper — Call Gemini Flash API external service
# ========================================================================

async def _call_llm(prompt: str, max_tokens: int = 1800) -> str:
    """Call external Gemini Flash API."""
    if not GEMINI_FLASH_API_URL:
        raise LLMError("GEMINI_FLASH_API_URL is not configured.")

    payload = {
        "prompt": prompt,
        "maxTokens": max_tokens,
    }

    try:
        async with httpx.AsyncClient(timeout=95) as client:
            resp = await client.post(GEMINI_FLASH_API_URL, json=payload)
    except Exception as exc:
        raise LLMError(f"Gagal menghubungi LLM: {exc}") from exc

    if resp.status_code >= 400:
        raise LLMError(f"LLM HTTP {resp.status_code}: {resp.text}")

    try:
        data = resp.json()
    except Exception as exc:
        raise LLMError(f"Response LLM bukan JSON: {exc} / body={resp.text!r}")

    text = None
    if isinstance(data, dict):
        text = (
            data.get("text")
            or data.get("content")
            or data.get("generated_text")
        )

    if not text or not isinstance(text, str):
        raise LLMError(f"LLM response missing valid text: {data!r}")

    return text.strip()


# ========================================================================
# 1) GENERATOR LAMA — Tetap dipertahankan (legacy long-form)
# ========================================================================

async def generate_cti_article_from_source_text(
    *,
    source_name: str,
    original_title: str,
    original_url: str,
    source_text: str,
    language: str = "id",
) -> str:

    if not source_text or len(source_text.strip()) < 200:
        raise LLMError("Source text terlalu pendek untuk generate ulang.")

    lang_desc = "Bahasa Indonesia" if language.startswith("id") else "Bahasa Inggris"

    prompt = f"""
Anda adalah analis keamanan siber yang menulis artikel untuk portal informasi keamanan siber publik.

Berikut ini adalah isi artikel sumber dari {source_name} dengan judul:
\"{original_title}\"
URL sumber: {original_url}

=== AWAL TEKS SUMBER (JANGAN DISALIN) ===
{source_text}
=== AKHIR TEKS SUMBER ===

TUGAS ANDA:
1. Buat artikel baru dalam {lang_desc}.
2. Jangan menyalin kalimat atau struktur.
3. Parafrase, ringkas, reorganisasi ulang.
4. Struktur:
   - Paragraf pembuka informatif.
   - Ringkasan insiden.
   - Detail teknis.
   - Dampak & risiko.
   - Rekomendasi mitigasi.
5. Tanpa sapaan formal.
6. Di akhir: "Artikel ini disusun berdasarkan informasi dari berbagai sumber intelijen keamanan siber."

OUTPUT: Hanya artikel final, tanpa markdown.
"""

    return await _call_llm(prompt, max_tokens=1800)


# ========================================================================
# 2) GENERATOR LAMA — Structured JSON article
# ========================================================================

async def generate_structured_cti_article_from_source_text(
    *,
    source_name: str,
    original_title: str,
    original_url: str,
    source_text: str,
    language: str = "id",
) -> Dict[str, Any]:

    if not source_text or len(source_text.strip()) < 200:
        raise LLMError("Source text terlalu pendek.")

    lang_desc = "Bahasa Indonesia" if language.startswith("id") else "Bahasa Inggris"

    prompt = f"""
Anda adalah analis keamanan siber yang menulis artikel analisis untuk portal CTI.

=== AWAL TEKS SUMBER ===
{source_text}
=== AKHIR TEKS SUMBER ===

TUGAS:
- Buat artikel JSON terstruktur:
  article, risk_level, impacts, mitigations, stats, glossary.
- Jangan copy-paste.
- Istilah teknis tetap bahasa Inggris.
- Output harus 1 JSON object valid.

OUTPUT: JSON only.
"""

    raw = await _call_llm(prompt, max_tokens=2200)
    cleaned = _extract_json_block(raw)

    try:
        parsed = json.loads(cleaned)
    except Exception as exc:
        raise LLMError(f"Invalid JSON structured output: {exc} / raw={raw!r}")

    if not isinstance(parsed, dict):
        raise LLMError("LLM structured output must be an object dict.")

    article = str(parsed.get("article", "")).strip()
    if not article:
        raise LLMError("Missing field 'article'.")

    risk_level = parsed.get("risk_level", "Sedang")

    impacts = parsed.get("impacts") or []
    if not isinstance(impacts, list):
        impacts = [str(impacts)]

    mitigations = parsed.get("mitigations") or []
    if not isinstance(mitigations, list):
        mitigations = [str(mitigations)]

    stats_raw = parsed.get("stats") or []
    if not isinstance(stats_raw, list):
        stats_raw = []

    stats = []
    for item in stats_raw:
        if isinstance(item, dict):
            stats.append({
                "label": str(item.get("label", "-")).strip(),
                "value": str(item.get("value", "-")).strip(),
            })

    glossary_raw = parsed.get("glossary") or []
    glossary = []
    for item in glossary_raw:
        if isinstance(item, dict):
            term = str(item.get("term", "")).strip()
            definition = str(item.get("definition", "")).strip()
            if term and definition:
                glossary.append({"term": term, "definition": definition})

    return {
        "article": article,
        "risk_level": risk_level,
        "impacts": impacts,
        "mitigations": mitigations,
        "stats": stats,
        "glossary": glossary,
    }


# ========================================================================
# 3) NEW — HYBRID OSINT ARTICLE GENERATOR (Main Feature)
# ========================================================================

HYBRID_PROMPT = """
You are an OSINT Article Generator specialized in cybersecurity.

Rewrite the following article using **Hybrid News + Awareness Style**:
- Bahasa Indonesia for narrative
- English for technical terms
- 100% paraphrased (no copy-paste)
- Add OSINT insights
- Add CTI context
- Must follow EXACT structure:

# {headline}

## Ringkasan Utama
(overview)

## Temuan Investigatif
(core findings, URL patterns, exploit attempts, exposure details)

## Contoh Kasus Nyata
(real leaks, credentials, examples)

## Dampak terhadap Sektor
(list affected sectors, severity context)

## Analisis Threat Landscape
(osint-based threat actor behavior, trends, attacker techniques)

## Rekomendasi Tindakan
(actionable mitigations, policies, internal controls)

## Penutup
(one short closing paragraph)

RULES:
- 600–900 words
- No CTA, no "follow us"
- No attribution to any specific source
- Do NOT translate technical terms (credentials, access keys, secrets, API keys, AD, LDAP, SSH, crawler, exploitation attempt, etc.)
- Output in Markdown (NO code fences)
- No surrounding explanations

SOURCE ARTICLE:
{source_text}

Produce the rewritten article now.
"""


def _validate_hybrid_output(md_text: str) -> Tuple[bool, str]:
    """Validate structure, word count & CTA rules."""
    text = md_text.strip()

    if len(text.split()) < 550:
        return False, "Word count too low (<550)"

    if re.search(r"follow\s+us|subscribe|click here", text, re.IGNORECASE):
        return False, "Contains CTA terms"

    required = [
        "Ringkasan Utama",
        "Temuan Investigatif",
        "Contoh Kasus Nyata",
        "Dampak terhadap Sektor",
        "Analisis Threat Landscape",
        "Rekomendasi Tindakan",
        "Penutup",
    ]
    for sec in required:
        if sec not in text:
            return False, f"Missing required section: {sec}"

    return True, ""


async def generate_osint_hybrid_article(
    *,
    source_name: str,
    original_title: str,
    original_url: str,
    source_text: str,
    language: str = "id",
) -> Dict[str, Any]:

    if not source_text or len(source_text.strip()) < 200:
        raise LLMError("Source text terlalu pendek untuk Hybrid OSINT Article.")

    headline = original_title.replace("\n", " ").strip() or "Analisis Keamanan Siber"

    prompt = HYBRID_PROMPT.format(
        headline=headline,
        source_text=source_text,
    )

    md_output = await _call_llm(prompt, max_tokens=2500)
    md_output = md_output.strip()

    ok, reason = _validate_hybrid_output(md_output)
    if not ok:
        raise LLMError(f"Hybrid validation failed: {reason}")

    html_output = markdown2.markdown(md_output)

    return {
        "headline": headline,
        "markdown": md_output,
        "html": html_output,
        "word_count": len(md_output.split()),
        "source_url": original_url,
        "source_name": source_name,
    }
