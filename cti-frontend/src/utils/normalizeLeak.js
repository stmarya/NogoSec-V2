// src/utils/normalizeLeak.js
// Parser fleksibel untuk baris teks OSINT → array record siap upload.
// Tidak menyimpan password; kembalikan field password apa adanya agar bisa dienkripsi di backend.
// Di UI, selalu tampilkan identity masked.

const EMAIL_RE = /^[^@\s:]+@[^@\s:]+\.[^@\s:]+$/i;
const PHONE_RE = /^\+?\d[\d\s-]{6,}$/;

const maskEmail = (e) => e?.replace(/(.).+(@.+)/, "$1***$2");
const maskPhone = (p) => p?.replace(/^(\+?\d{2}).+(\d{2})$/, "$1***$2");
const maskUser = (u) => {
  if (!u) return "";
  if (EMAIL_RE.test(u)) return maskEmail(u);
  if (PHONE_RE.test(u)) return maskPhone(u);
  return u.length <= 2 ? u[0] + "*" : u[0] + "****";
};

const getIdentityType = (u) => {
  if (!u) return "unknown";
  if (EMAIL_RE.test(u)) return "email";
  if (PHONE_RE.test(u)) return "phone";
  return "username";
};

const getDomainFromUrl = (url) => {
  try {
    const u = new URL(url);
    return u.hostname;
  } catch {
    // if plain domain w/o scheme
    const m = String(url).match(/^([a-z0-9.-]+)(?:\/.*)?$/i);
    return m ? m[1].toLowerCase() : "";
  }
};

export function normalizeLeakText(raw) {
  const lines = String(raw || "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  const records = [];

  for (const line of lines) {
    // 1) Android pattern: android://token@package/:user:pass
    let m = line.match(/^android:\/\/([^@]+)@([^/]+)\/:(.+?):(.+)$/i);
    if (m) {
      const token = m[1];
      const app = m[2];
      const user = m[3];
      const pass = m[4];
      records.push({
        resource_kind: "android",
        platform: "mobile",
        domain: "",
        url: "",
        app_package: app,
        identity_type: getIdentityType(user),
        identity: user,
        identity_masked: maskUser(user),
        password: pass,
        password_present: !!pass,
        password_exposure: "plaintext",
        confidence: 85,
        severity: "High",
        status: "New",
        evidence_url: "",
        source: "manual",
        found_at: new Date().toISOString(),
        attributes: { token_android: token, path: "/" },
      });
      continue;
    }

    // 2) Full URL with creds: https?://...:user:pass
    m = line.match(/^(https?:\/\/\S+?)(?::([^:\/\s]+))(?::(.+))$/i);
    if (m) {
      const url = m[1];
      const user = m[2];
      const pass = m[3];
      records.push({
        resource_kind: "web",
        platform: "web",
        domain: getDomainFromUrl(url),
        url,
        app_package: "",
        identity_type: getIdentityType(user),
        identity: user,
        identity_masked: maskUser(user),
        password: pass,
        password_present: !!pass,
        password_exposure: "plaintext",
        confidence: 85,
        severity: "High",
        status: "New",
        evidence_url: "",
        source: "manual",
        found_at: new Date().toISOString(),
        attributes: { path: new URL(url).pathname || "/" },
      });
      continue;
    }

    // 3) Domain/path with creds: domain[/path]:user:pass[:noteKey:noteVal]
    m = line.match(
      /^([a-z0-9.-]+(?:\/[^\s:]*)?)(?::([^:]+))(?::([^:]+))(?:[:：]([^:]+):(.+))?$/i
    );
    if (m) {
      const rawUrlOrPath = m[1];
      const user = m[2];
      const pass = m[3];
      const noteKey = m[4];
      const noteVal = m[5];

      // try treat as URL if missing scheme
      const url = rawUrlOrPath.startsWith("http")
        ? rawUrlOrPath
        : `https://${rawUrlOrPath}`;
      const domain = getDomainFromUrl(url);

      const attrs = { path: url.replace(/^https?:\/\/[^/]+/i, "") || "/" };
      if (noteKey && noteVal) {
        attrs.notes = { [noteKey]: noteVal };
        if (/^t\.me/i.test(noteVal) || /^https?:\/\/t\.me/i.test(noteVal)) {
          attrs.evidence = noteVal.startsWith("http")
            ? noteVal
            : `https://${noteVal}`;
        }
      }

      records.push({
        resource_kind: "web",
        platform: "web",
        domain,
        url,
        app_package: "",
        identity_type: getIdentityType(user),
        identity: user,
        identity_masked: maskUser(user),
        password: pass,
        password_present: !!pass,
        password_exposure: "plaintext",
        confidence: 85,
        severity: "High",
        status: "New",
        evidence_url: attrs.evidence || "",
        source: "manual",
        found_at: new Date().toISOString(),
        attributes: attrs,
      });
      continue;
    }

    // 4) Email:pass only
    m = line.match(/^([^:\s]+@[^:\s]+):(.+)$/i);
    if (m) {
      const email = m[1];
      const pass = m[2];
      const domain = email.split("@")[1].toLowerCase();
      records.push({
        resource_kind: "account_pair",
        platform: "unknown",
        domain,
        url: "",
        app_package: "",
        identity_type: "email",
        identity: email,
        identity_masked: maskEmail(email),
        password: pass,
        password_present: !!pass,
        password_exposure: "plaintext",
        confidence: 70,
        severity: "Medium",
        status: "New",
        evidence_url: "",
        source: "manual",
        found_at: new Date().toISOString(),
        attributes: {},
      });
      continue;
    }

    // 5) Pure link (e.g., Telegram)
    if (/^https?:\/\/t\.me\//i.test(line)) {
      records.push({
        resource_kind: "source_link",
        platform: "web",
        domain: "t.me",
        url: line,
        app_package: "",
        identity_type: "unknown",
        identity: "",
        identity_masked: "",
        password: "",
        password_present: false,
        password_exposure: "unknown",
        confidence: 50,
        severity: "Low",
        status: "New",
        evidence_url: line,
        source: "manual",
        found_at: new Date().toISOString(),
        attributes: {},
      });
      continue;
    }

    // 6) Fallback (tak terdeteksi)
    records.push({
      resource_kind: "unknown",
      platform: "unknown",
      domain: getDomainFromUrl(line),
      url: line.startsWith("http") ? line : "",
      app_package: "",
      identity_type: "unknown",
      identity: "",
      identity_masked: "",
      password: "",
      password_present: false,
      password_exposure: "unknown",
      confidence: 40,
      severity: "Low",
      status: "New",
      evidence_url: "",
      source: "manual",
      found_at: new Date().toISOString(),
      attributes: { raw: line },
    });
  }

  return records;
}
