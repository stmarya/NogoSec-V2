# backend/app/services/mailer.py


import ssl
import smtplib
from email.message import EmailMessage
from typing import Optional

from anyio import to_thread

from app.core.config import settings


def _require_str(name: str, val: Optional[str]) -> str:
    v = (val or "").strip()
    if not v:
        raise RuntimeError(f"Missing required mail setting: {name}")
    return v


def _require_int(name: str, val: Optional[int]) -> int:
    if val is None:
        raise RuntimeError(f"Missing required mail setting: {name}")
    return int(val)


async def send_email(to_email: str, subject: str, html_body: str) -> None:
    """
    Async wrapper di atas smtplib (jalan di thread pool).
    Secure-by-default:
      - Validasi konfigurasi penting
      - STARTTLS dengan SSLContext default (verify cert)
      - Optional: fail-closed jika TLS diwajibkan
    """

    # ---- validate basics (avoid None types + safer failures)
    mail_from = _require_str("MAIL_FROM", getattr(settings, "MAIL_FROM", None))
    mail_from_name = (getattr(settings, "MAIL_FROM_NAME", "") or "").strip() or "CTI"
    smtp_host = _require_str("SMTP_HOST", getattr(settings, "SMTP_HOST", None))
    smtp_port = _require_int("SMTP_PORT", getattr(settings, "SMTP_PORT", None))

    smtp_tls = bool(getattr(settings, "SMTP_TLS", False))
    smtp_user = (getattr(settings, "SMTP_USER", None) or "").strip()
    smtp_password = (getattr(settings, "SMTP_PASSWORD", None) or "").strip()

    # Optional policy flags (kalau belum ada di settings, default aman untuk prod bisa kamu set di config)
    # - MAIL_REQUIRE_TLS: fail-closed jika TLS tidak aktif (recommended untuk prod)
    require_tls = bool(getattr(settings, "MAIL_REQUIRE_TLS", False))
    if require_tls and not smtp_tls:
        raise RuntimeError("MAIL_REQUIRE_TLS=true but SMTP_TLS is disabled.")

    # ---- build message
    msg = EmailMessage()
    msg["From"] = f"{mail_from_name} <{mail_from}>"
    msg["To"] = to_email
    msg["Subject"] = subject
    msg.set_content("Your client does not support HTML emails.")
    msg.add_alternative(html_body, subtype="html")

    # ---- worker (sync) to run in thread
    def _send_sync() -> None:
        context = ssl.create_default_context()

        # Timeout is important to prevent hanging threads
        with smtplib.SMTP(smtp_host, smtp_port, timeout=20) as server:
            # Identify ourselves; some servers require EHLO before STARTTLS
            try:
                server.ehlo()
            except Exception:
                pass

            if smtp_tls:
                # Fail-closed: if STARTTLS fails, raise
                server.starttls(context=context)
                try:
                    server.ehlo()
                except Exception:
                    pass

            # Auth only if user set; enforce password present when logging in
            if smtp_user:
                if not smtp_password:
                    raise RuntimeError("SMTP_USER is set but SMTP_PASSWORD is empty.")
                server.login(smtp_user, smtp_password)

            server.send_message(msg)

    await to_thread.run_sync(_send_sync)
