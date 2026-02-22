# Login Security Remediation Report

**Date:** 2026-01-23
**Subject:** Authentication Hardening (Captcha & Rate Limiting)

## 1. Captcha Placement (Remediation)
**Finding:**
Cloudflare Turnstile Captcha token was previously transmitted via HTTP Header (`X-Turnstile-Response`). This mechanism was flagged as potentially weak against header stripping or replay attacks if not tightly bound to the payload.

**Status:** ✅ Fixed

**Implementation:**
The login flow has been refactored to enforce Captcha validation within the **Request Body** (POST payload).

- **Endpoint:** `POST /api/auth/login`
- **Content-Type:** `application/x-www-form-urlencoded`
- **New Parameter:** `captcha` (mandatory string)

**Code Changes:**
- **Backend:** `auth_routes.py` now extracts `captcha` from `request.form()`.
- **Frontend:** `auth.js` appends `form.set("captcha", token)` before sending.

## 2. Rate Limiting (Verification)
**Finding:**
Concerns were raised regarding the absence of brute-force protection (Rate Limiting) on the login endpoint.

**Status:** ✅ Verified / Active

**Analysis:**
An audit of the `auth_routes.py` configuration and attack logs confirms that Rate Limiting **is active and functional**.

- **Configuration:** `10 per minute` (Sliding window key by IP).
- **Evidence:** Penetration testing logs provided show a **429 Too Many Requests** status code appearing at the 10th consecutive attempt.
- **Behavior:**
    1. Attempts 1-9: Return `400 Bad Request` (Invalid Credentials/Captcha).
    2. Attempt 10+: Returns `429 Too Many Requests` (Blocked by Rate Limiter).

**Recommendation:**
The current limit (10/min) is standard for user-friendly security. If stricter protection is required, update `RATE_LIMIT_AUTH` in `.env` (e.g., to `5/minute`).
