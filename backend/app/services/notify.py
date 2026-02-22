# backend/app/services/notify.py


import html
from typing import Optional, Dict, Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

from app.core.config import settings

# ========= Helpers =========

def _esc(t: Any) -> str:
    if t is None:
        return "Tidak Diketahui"
    try:
        s = str(t)
    except Exception:
        return "Tidak Diketahui"
    s = s.strip()
    return s if s else "Tidak Diketahui"

def _bool(x: Any) -> bool:
    return bool(x) and str(x).lower() not in ("0", "false", "no")

def _first(d: Dict[str, Any], *keys: str) -> Any:
    for k in keys:
        if k in d and d[k] not in (None, ""):
            return d[k]
    return None

# ========= Message builders =========

def build_message_text(d: Dict[str, Any], for_telegram: bool = False) -> str:
    cat_val = _first(d, "category_raw", "category")
    cat = _esc(cat_val).lower()
    ts_val = _first(d, "timestamp", "reported_at", "reportDate")

    if for_telegram:
        msg = "<b>SOC MONITORING - ALERT</b>\n\n"
        msg += f"<b>Client</b>          : {_esc(_first(d, 'client'))}\n"
        msg += f"<b>Waktu</b>           : {_esc(ts_val)}\n"
    else:
        msg = "*SOC MONITORING - ALERT*\n\n"
        msg += f"*Client*          : {_esc(_first(d, 'client'))}\n"
        msg += f"*Waktu*           : {_esc(ts_val)}\n"

    if cat == "remoting":
        src_ip = _first(d, "ip"); dst_ip = _first(d, "destination_ip", "dest_ip")
        if for_telegram:
            msg += (f"Terdeteksi <b>Suspicious Remote Access</b> dari IP <b>{_esc(src_ip)}</b> "
                    f"ke <b>{_esc(dst_ip)}</b>:\n\n<b>Detail:</b>\n")
        else:
            msg += (f"Terdeteksi *Suspicious Remote Access* dari IP *{_esc(src_ip)}* "
                    f"ke *{_esc(dst_ip)}*:\n\n*Detail:*\n")
        msg += f"Sumber IP        : {_esc(src_ip)} ({_esc(_first(d, 'country'))})\n"
        msg += f"Tujuan IP        : {_esc(dst_ip)}\n"
        msg += f"Username         : {_esc(_first(d, 'username'))}\n"
        msg += f"Jumlah Aktivitas : {_esc(_first(d, 'total_aktivitas', 'total_activity'))}\n"
        msg += f"Severity         : {_esc(_first(d, 'severity_raw', 'severity'))}\n"
        msg += f"Timestamp        : {_esc(_first(d, 'report_date', 'reported_at', 'reportDate'))}\n\n"
        log_details = _first(d, "log_details", "logDetails")
        if for_telegram and log_details is not None:
            msg += f"<b>Log Details:</b>\n{html.escape(str(log_details))}"
        elif log_details is not None:
            msg += f"*Log Details:*\n{_esc(log_details)}"
        return msg.strip()

    if cat == "web attack":
        tgt = _first(d, "target_host")
        src_ip = _first(d, "ip")
        total = _first(d, "total_aktivitas", "total_activity")
        if for_telegram:
            msg += (f"Sistem mendeteksi serangan pada <b>{_esc(tgt)}</b> dari IP "
                    f"<b>{_esc(src_ip)} ({_esc(_first(d, 'country'))})</b> dengan total serangan "
                    f"<b>{_esc(total)}</b> berikut details aktivitas tersebut:\n\n<b>Detail:</b>\n")
        else:
            msg += (f"Sistem mendeteksi serangan pada *{_esc(tgt)}* dari IP "
                    f"*{_esc(src_ip)} ({_esc(_first(d, 'country'))})* dengan total serangan "
                    f"*{_esc(total)}* berikut details aktivitas tersebut:\n\n*Detail:*\n")
        msg += f"Web Attack       : {_esc(_first(d, 'web_attack', 'comment'))}\n"
        msg += f"Source IP        : {_esc(src_ip)} ({_esc(_first(d, 'country'))})\n"
        msg += f"Destination IP   : {_esc(_first(d, 'destination_ip', 'dest_ip'))}\n"
        msg += f"Status           : {_esc(_first(d, 'status_raw', 'status'))}\n"
        msg += f"Severity         : {_esc(_first(d, 'severity_raw', 'severity'))}\n"
        msg += f"Action           : {_esc(_first(d, 'action_raw', 'action'))}\n"
        msg += f"Total            : {_esc(total)}\n"
        msg += f"Timestamp        : {_esc(_first(d, 'report_date', 'reported_at', 'reportDate'))}\n\n"

        if tgt:
            msg += ("<b>Target Serangan:</b>\n" if for_telegram else "*Target Serangan:*\n") + f"{_esc(tgt)}\n\n"
        url_req_raw = _first(d, "url_request_raw")
        if url_req_raw:
            urls = [u for u in str(url_req_raw).replace("\r", "").splitlines() if str(u).strip()]
            if urls:
                msg += ("<b>URL Request:</b>\n" if for_telegram else "*URL Request:*\n")
                for i, u in enumerate(urls, 1):
                    msg += f"[{i}] {u}\n"
                msg += "\n"
        analysis = _first(d, "analysis")
        if analysis:
            items = [a for a in str(analysis).replace("\r", "").splitlines() if str(a).strip()]
            if items:
                msg += ("<b>Analisa:</b>\n" if for_telegram else "*Analisa:*\n")
                for i, a in enumerate(items, 1):
                    msg += f"[{i}] {a}\n"
                msg += "\n"
        if for_telegram:
            msg += "<b>Referensi:</b>\n"
        else:
            msg += "*Referensi:*\n"
        if src_ip:
            msg += f"1. https://www.abuseipdb.com/check/{_esc(src_ip)}\n"
            msg += f"2. https://www.virustotal.com/gui/ip-address/{_esc(src_ip)}"
        return msg.strip()

    if cat == "malicious url":
        src_ip = _first(d, "ip")
        dst_ip = _first(d, "destination_ip", "dest_ip")
        req_url = _first(d, "url")
        if for_telegram:
            msg += f"Terdeteksi <b>Suspicious URL Access</b> dari IP <b>{_esc(src_ip)}</b>:\n\n<b>Detail:</b>\n"
        else:
            msg += f"Terdeteksi *Suspicious URL Access* dari IP *{_esc(src_ip)}*:\n\n*Detail:*\n"
        msg += f"Rule Name        : {_esc(_first(d, 'comment'))}\n"
        msg += f"Source IP        : {_esc(src_ip)}\n"
        msg += f"Destination IP   : {_esc(dst_ip)}\n"
        msg += f"URL Request      : {_esc(req_url)}\n"
        msg += f"Action           : {_esc(_first(d, 'action_raw', 'action'))}\n"
        msg += f"Status           : {_esc(_first(d, 'status_raw', 'status'))}\n"
        msg += f"Jumlah Deteksi   : {_esc(_first(d, 'total_aktivitas', 'total_activity'))}\n"
        msg += f"Timestamp        : {_esc(_first(d, 'report_date', 'reported_at', 'reportDate'))}\n"
        msg += ("\n<b>Referensi:</b>\n" if for_telegram else "\n*Referensi:*\n")
        msg += f"1. https://www.virustotal.com/gui/search/{_esc(req_url)}\n"
        if dst_ip:
            msg += f"2. https://www.abuseipdb.com/check/{_esc(dst_ip)}"
        return msg.strip()

    if cat == "malware":
        src_ip = _first(d, "ip")
        file_name = _first(d, "file_name", "fileName")
        hash_file = _first(d, "hash_file", "hashFile")
        if for_telegram:
            msg += f"Terdeteksi <b>Suspicious File Execution</b> dari IP <b>{_esc(src_ip)}</b>:\n\n<b>Detail:</b>\n"
        else:
            msg += f"Terdeteksi *Suspicious File Execution* dari IP *{_esc(src_ip)}*:\n\n*Detail:*\n"
        msg += f"File Name        : {_esc(file_name)}\n"
        msg += f"Hash File        : {_esc(hash_file)}\n"
        msg += f"Status           : {_esc(_first(d, 'status_raw', 'status'))}\n"
        msg += f"Action           : {_esc(_first(d, 'action_raw', 'action'))}\n"
        msg += f"Jumlah Deteksi   : {_esc(_first(d, 'total_aktivitas', 'total_activity'))}\n"
        msg += f"Timestamp        : {_esc(_first(d, 'report_date', 'reported_at', 'reportDate'))}\n"
        msg += ("\n<b>Referensi:</b>\n" if for_telegram else "\n*Referensi:*\n")
        msg += f"1. https://www.virustotal.com/gui/file/{_esc(hash_file)}"
        return msg.strip()

    return ""

def build_test_message(message: str, for_telegram: bool = False,
                       user_name: Optional[str] = None,
                       tenant_slug: Optional[str] = None) -> str:
    if for_telegram:
        head = "<b>Notification Test</b>\n\n"
        who = f"<b>User</b>: {_esc(user_name)}\n<b>Tenant</b>: {_esc(tenant_slug)}\n\n"
        body = html.escape(message or "This is a test notification.")
        return (head + who + body).strip()
    else:
        head = "*Notification Test*\n\n"
        who = f"*User*: {_esc(user_name)}\n*Tenant*: {_esc(tenant_slug)}\n\n"
        body = message or "This is a test notification."
        return (head + who + body).strip()

# ========= Senders =========

def _build_verify_param(ca_bundle: Optional[str], insecure_flag: bool) -> Any:
    """
    Tentukan parameter 'verify' untuk httpx:
      - jika ada CA bundle → pakai path file
      - else jika insecure_flag True → False (disable verify)
      - else → True (default certifi)
    """
    if ca_bundle:
        return ca_bundle
    if insecure_flag:
        return False
    return True

async def send_telegram(message: str, chat_id_override: Optional[str] = None) -> Dict[str, Any]:
    token = (settings.TELEGRAM_BOT_TOKEN or "").strip()
    chat_id = (chat_id_override or settings.TELEGRAM_CHAT_ID or "").strip()
    if not (token and chat_id and message):
        return {"ok": False, "skipped": True, "reason": "missing_bot_or_chat_or_message"}

    url = f"https://api.telegram.org/bot{token}/sendMessage"
    payload = {
        "chat_id": chat_id,
        "text": message,
        "parse_mode": "HTML",
        "disable_web_page_preview": True,
    }

    verify = _build_verify_param(settings.TELEGRAM_CA_BUNDLE, settings.TELEGRAM_TLS_INSECURE)

    async with httpx.AsyncClient(timeout=20, verify=verify, trust_env=True) as client:
        r = await client.post(url, json=payload)
        return {"ok": 200 <= r.status_code < 300, "status": r.status_code, "text": r.text}

async def send_whatsapp_group(message: str) -> Dict[str, Any]:
    wa_url = (settings.WA_API_URL or "http://103.123.62.218:3000/api/sendMessageGroup").strip()
    wa_key = (settings.WA_API_KEY or "").strip()
    wa_group = (settings.WA_GROUP_ID or "").strip()
    if not (wa_url and wa_key and wa_group and message):
        return {"ok": False, "skipped": True, "reason": "missing_wa_config_or_message"}

    verify = _build_verify_param(settings.WA_CA_BUNDLE, settings.WA_TLS_INSECURE)

    data = {"apiKey": wa_key, "id_group": wa_group, "message": message}
    async with httpx.AsyncClient(timeout=20, verify=verify, trust_env=True) as client:
        r = await client.post(wa_url, data=data, headers={"Content-Type": "application/x-www-form-urlencoded"})
        return {"ok": 200 <= r.status_code < 300, "status": r.status_code, "text": r.text}

# ========= Email (opsional) =========
try:
    from app.services.mailer import send_email as _send_email  # type: ignore
except Exception:
    _send_email = None  # type: ignore

async def send_email(subject: str, html_body: str, to_email: Optional[str]) -> Dict[str, Any]:
    if not _send_email or not to_email:
        return {"ok": False, "skipped": True, "reason": "mailer_unavailable_or_no_recipient"}
    try:
        await _send_email(to_email, subject, html_body)  # type: ignore
        return {"ok": True}
    except Exception as e:
        return {"ok": False, "error": str(e)}

# ========= Preferences =========
async def get_prefs(session: AsyncSession, user_id: int, tenant_id: int) -> Dict[str, Any]:
    row = (await session.execute(
        text("""
            SELECT email_enabled, whatsapp_enabled, telegram_enabled,
                   telegram_chat_id, whatsapp_number, preferences
            FROM user_tenant_notifications
            WHERE user_id=:uid AND tenant_id=:tid
        """),
        {"uid": int(user_id), "tid": int(tenant_id)}
    )).mappings().first()
    if not row:
        return {
            "email_enabled": True,
            "telegram_enabled": False,
            "whatsapp_enabled": False,
            "telegram_chat_id": None,
            "whatsapp_number": None,
            "preferences": {},
        }
    d = dict(row)
    if d.get("preferences") is None:
        d["preferences"] = {}
    return d

# ========= Public API for routes =========
async def send_test(
    session: AsyncSession,
    user: Any,
    tenant: Dict[str, Any],
    channels: Dict[str, bool],
    message: str,
) -> Dict[str, Any]:
    user_id = int(getattr(user, "id"))
    user_email = getattr(user, "email", None)
    user_name = getattr(user, "name", None) or getattr(user, "username", None) or getattr(user, "email", None)
    tenant_id = int(tenant["id"])
    tenant_slug = str(tenant["slug"])

    prefs = await get_prefs(session, user_id, tenant_id)

    want_email = _bool(channels.get("email")) and _bool(prefs.get("email_enabled"))
    want_tg    = _bool(channels.get("telegram")) and _bool(prefs.get("telegram_enabled"))
    want_wa    = _bool(channels.get("whatsapp")) and _bool(prefs.get("whatsapp_enabled"))

    result: Dict[str, Any] = {}
    if want_email:
        html_body = f"""
            <div>
              <h3>Notification Test</h3>
              <p>User: {html.escape(str(user_name or ''))}</p>
              <p>Tenant: {html.escape(tenant_slug)}</p>
              <p>Message:</p>
              <pre style="background:#f6f6f6;padding:10px;border-radius:6px">{html.escape(message)}</pre>
            </div>
        """
        result["email"] = await send_email("Notification Test", html_body, user_email)
    else:
        result["email"] = {"ok": False, "skipped": True}

    if want_tg:
        chat_id = prefs.get("telegram_chat_id") or (settings.TELEGRAM_CHAT_ID or "").strip()
        text_msg = build_test_message(message, for_telegram=True, user_name=user_name, tenant_slug=tenant_slug)
        result["telegram"] = await send_telegram(text_msg, chat_id_override=chat_id)
    else:
        result["telegram"] = {"ok": False, "skipped": True}

    if want_wa:
        wa_msg = build_test_message(message, for_telegram=False, user_name=user_name, tenant_slug=tenant_slug)
        result["whatsapp"] = await send_whatsapp_group(wa_msg)
    else:
        result["whatsapp"] = {"ok": False, "skipped": True}

    return result
