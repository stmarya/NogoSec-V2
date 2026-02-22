# app/osint_normalizer.py


from datetime import datetime
from typing import Optional

from app.scrapers.base import ScrapedItem


def format_date_human(dt: Optional[datetime]) -> str:
    """Format tanggal menjadi bentuk ramah-baca. Contoh: 2025-11-24 → '24 Nov 2025'."""
    if not dt:
        return ""
    return dt.strftime("%d %b %Y")


def _source_display_name(source: str) -> str:
    """Ubah kode sumber jadi nama tampil yang rapi."""
    s = (source or "").strip().lower()
    if s == "thehackernews":
        return "The Hacker News"
    if s == "hackingarticles":
        return "Hacking Articles"
    if s == "socradar":
        return "SOCRadar"
    return source.capitalize() or "Sumber eksternal"


def _clean(text: str | None) -> str:
    if not text:
        return ""
    return " ".join(text.split()).strip()


def build_cti_description(item: ScrapedItem) -> str:
    """
    Bangun deskripsi CTI aman-copyright berdasarkan metadata:
    - Tidak menyalin isi artikel asli
    - Menggunakan kombinasi judul, sumber, tanggal
    - Ringkas & informatif
    - Per sumber berbeda gaya (news / tutorial / threat intel)
    """
    title = _clean(item.title) or "artikel keamanan siber"
    date_str = format_date_human(item.published_at)
    source_name = _source_display_name(item.source)
    summary = _clean(item.summary)

    # -------------------------
    # 1) HEADLINE SENTENCE
    # -------------------------
    if date_str:
        header = f"Artikel dari {source_name} pada {date_str} berjudul \"{title}\"."
    else:
        header = f"{source_name} merilis artikel berjudul \"{title}\"."

    # -------------------------
    # 2) BODY — PER SOURCE TYPE
    # -------------------------
    src = (item.source or "").lower().strip()

    if src == "hackingarticles":
        base_info = (
            " Konten dari Hacking Articles biasanya berfokus pada demo teknik, konfigurasi, "
            "serta langkah praktis yang dapat digunakan untuk memahami cara kerja serangan "
            "atau meningkatkan pertahanan pada lingkungan nyata."
        )
    elif src == "thehackernews":
        base_info = (
            " Artikel dari The Hacker News umumnya membahas perkembangan terbaru seperti insiden, "
            "kerentanan, kampanye ancaman, atau update keamanan yang relevan bagi tim pemantauan "
            "dan respons insiden."
        )
    elif src == "socradar":
        base_info = (
            " Artikel SOCRadar biasanya memberikan insight intelijen ancaman yang lebih mendalam, "
            "termasuk profil pelaku, teknik serangan, sektor terdampak, serta implikasi strategis "
            "untuk deteksi dan mitigasi."
        )
    else:
        base_info = (
            " Artikel ini membahas topik keamanan siber yang relevan dan dapat "
            "memberikan konteks tambahan untuk pemantauan dan analisis ancaman."
        )

    # -------------------------
    # 3) IF SUMMARY AVAILABLE → USE IT SAFELY
    # -------------------------
    summary_part = ""
    if summary:
        summary_part = f" Ringkasan awal menunjukkan bahwa topik utama artikel berkaitan dengan: {summary}."

    # -------------------------
    # 4) FOOTER
    # -------------------------
    footer = (
        " Untuk informasi teknis atau detail yang lebih lengkap, "
        "silakan merujuk langsung ke sumber resmi melalui tautan yang tersedia."
    )

    # -------------------------
    # FINAL
    # -------------------------
    return _clean(header + " " + base_info + summary_part + " " + footer)
