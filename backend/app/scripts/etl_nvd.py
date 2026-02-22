#!/usr/bin/env python3
# app/scripts/etl_nvd.py
import os, sys, time, math, gzip, io, json, logging
from datetime import datetime, timedelta, timezone
import requests
import psycopg2
from psycopg2.extras import execute_batch

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

NVD_API = "https://services.nvd.nist.gov/rest/json/cves/2.0"

# --- DB URL: prefer sync DSN; fallback ke DATABASE_URL lalu auto-fix scheme ---
DB_URL = os.getenv("DATABASE_URL_SYNC") or os.getenv("DATABASE_URL")
if not DB_URL:
    print("Missing env DATABASE_URL or DATABASE_URL_SYNC", file=sys.stderr)
    sys.exit(1)
# psycopg2 butuh 'postgresql://', bukan 'postgresql+asyncpg://'
if DB_URL.startswith("postgresql+asyncpg://"):
    DB_URL = DB_URL.replace("postgresql+asyncpg://", "postgresql://", 1)

API_KEY = os.getenv("NVD_API_KEY")
DAYS = int(os.getenv("DAYS", "30"))
PAGE_SIZE = 1000  # 1k OK, NVD tetap pagination

def iso(dt):
    return dt.replace(microsecond=0).isoformat(timespec="seconds")

def pick_severity_and_cvss(cve):
    """Ambil severity & baseScore. Urutan prioritas: v3.1 -> v3.0 -> v2."""
    metrics = cve.get("metrics") or {}
    for key in ("cvssMetricV31", "cvssMetricV30", "cvssMetricV2"):
        arr = metrics.get(key) or []
        if arr:
            m = arr[0]
            data = m.get("cvssData") or {}
            sev = (m.get("baseSeverity") or data.get("baseSeverity") or "").upper()
            score = m.get("baseScore") or data.get("baseScore")
            return (sev or "UNKNOWN"), (float(score) if score is not None else None)
    return "UNKNOWN", None

def pick_description(cve):
    descs = cve.get("descriptions") or []
    for d in descs:
        if d.get("lang") == "en":
            return d.get("value")
    return (descs[0].get("value") if descs else None)

def flatten_cpe_matches(configs):
    """
    Return list of dict: {cpe23, vStartInc, vStartExc, vEndInc, vEndExc} for vulnerable matches.
    Dedup dilakukan agar tidak ada baris kembar.
    """
    if not configs:
        return []
    out = []

    def walk(node):
        if isinstance(node, list):
            for item in node:
                walk(item)
            return
        if "cpeMatch" in node:
            for cm in node["cpeMatch"]:
                if not cm.get("vulnerable", False):
                    continue
                out.append({
                    "cpe23": cm.get("criteria"),
                    "vStartInc": cm.get("versionStartIncluding"),
                    "vStartExc": cm.get("versionStartExcluding"),
                    "vEndInc": cm.get("versionEndIncluding"),
                    "vEndExc": cm.get("versionEndExcluding"),
                })
        if "nodes" in node:
            walk(node["nodes"])

    if isinstance(configs, dict):
        walk(configs.get("nodes", []))
    elif isinstance(configs, list):
        walk(configs)

    seen, unique = set(), []
    for r in out:
        key = (r["cpe23"], r["vStartInc"] or "", r["vStartExc"] or "", r["vEndInc"] or "", r["vEndExc"] or "")
        if key not in seen:
            seen.add(key)
            unique.append(r)
    return unique

def fetch_nvd_modified(days: int):
    end = datetime.now(timezone.utc)
    start = end - timedelta(days=days)
    params = {
        "lastModStartDate": iso(start),
        "lastModEndDate": iso(end),
        "startIndex": 0,
        "resultsPerPage": PAGE_SIZE,
    }
    headers = {"User-Agent": "cti-app/etl-nvd"}
    if API_KEY:
        headers["apiKey"] = API_KEY

    while True:
        for attempt in range(5):
            try:
                r = requests.get(NVD_API, params=params, headers=headers, timeout=60)
                if r.status_code == 429:
                    logging.warning("Rate limited by NVD, sleeping 10s…")
                    time.sleep(10)
                    continue
                r.raise_for_status()
                data = r.json()
                vulns = data.get("vulnerabilities") or []
                total = data.get("totalResults", len(vulns))
                for v in vulns:
                    yield v
                params["startIndex"] += len(vulns)
                if params["startIndex"] >= total or not vulns:
                    return
                break
            except (requests.exceptions.ChunkedEncodingError, requests.exceptions.ConnectionError) as e:
                logging.warning("NVD API connection error: %s. Retrying in 10s (attempt %d/5)…", e, attempt+1)
                time.sleep(10)
        else:
            logging.error("NVD API failed after 5 retries. Aborting.")
            break

def upsert_batches(conn, cve_rows, cpe_rows):
    with conn.cursor() as cur:
        # cves
        # Updated to include INTEL (raw json)
        execute_batch(
            cur,
            """
            INSERT INTO cves (id, severity, cvss, published_date, last_modified, description, intel)
            VALUES (%s,%s,%s,%s,%s,%s,%s)
            ON CONFLICT (id) DO UPDATE SET
              severity      = EXCLUDED.severity,
              cvss          = EXCLUDED.cvss,
              published_date = COALESCE(cves.published_date, EXCLUDED.published_date),
              last_modified = EXCLUDED.last_modified,
              description   = COALESCE(cves.description, EXCLUDED.description),
              intel         = EXCLUDED.intel
            """,
            cve_rows, page_size=1000
        )
        # cve_cpes
        if cpe_rows:
            execute_batch(
                cur,
                """
                INSERT INTO cve_cpes
                  (cve_id, cpe23, version_start_including, version_start_excluding,
                   version_end_including, version_end_excluding)
                VALUES (%s,%s,%s,%s,%s,%s)
                ON CONFLICT (cve_id, cpe23, version_start_including, version_start_excluding,
                             version_end_including, version_end_excluding) DO NOTHING
                """,
                cpe_rows, page_size=2000
            )

def populate_product_indexes(conn):
    """Isi/refresh product_index dan product_versions dengan GROUP BY aman."""
    with conn.cursor() as cur:
        # product_index
        cur.execute("""
        WITH base AS (
          SELECT
            split_part(cc.cpe23, ':', 3)::char(1)              AS part,
            lower(split_part(cc.cpe23, ':', 4))                AS vendor_key,
            lower(split_part(cc.cpe23, ':', 5))                AS product_key,
            initcap(replace(split_part(cc.cpe23, ':', 4), '_',' ')) AS vendor_display,
            initcap(replace(split_part(cc.cpe23, ':', 5), '_',' ')) AS product_display,
            cc.cve_id
          FROM cve_cpes cc
        )
        INSERT INTO product_index
          (part, vendor_key, product_key, vendor_display, product_display, cve_count, last_seen)
        SELECT
                    b.part,
                    b.vendor_key,
                    b.product_key,
                    MIN(b.vendor_display) AS vendor_display,
                    MIN(b.product_display) AS product_display,
          COUNT(*) AS cve_count,
          MAX(COALESCE(c.published_date, d.published_date::date)) AS last_seen
        FROM base b
        LEFT JOIN cves     c ON c.id = b.cve_id
        LEFT JOIN cve_data d ON d.id = b.cve_id
                GROUP BY b.part, b.vendor_key, b.product_key
        ON CONFLICT (part, vendor_key, product_key) DO UPDATE
                    SET vendor_display = EXCLUDED.vendor_display,
                    product_display = EXCLUDED.product_display,
                    cve_count = EXCLUDED.cve_count,
                    last_seen = EXCLUDED.last_seen;
        """)
        logging.info("product_index populated.")

        # product_versions
        cur.execute("""
        WITH base AS (
          SELECT
            lower(split_part(cpe23, ':', 4)) AS vendor_key,
            lower(split_part(cpe23, ':', 5)) AS product_key,
            NULLIF(split_part(cpe23, ':', 6), '*') AS ver
          FROM cve_cpes
        )
        INSERT INTO product_versions (product_id, version, vuln_count)
        SELECT pi.id, b.ver, COUNT(*)
        FROM base b
        JOIN product_index pi
          ON pi.vendor_key = b.vendor_key AND pi.product_key = b.product_key
        WHERE b.ver IS NOT NULL
        GROUP BY pi.id, b.ver
        ON CONFLICT (product_id, version) DO UPDATE
          SET vuln_count = EXCLUDED.vuln_count;
        """)
        logging.info("product_versions populated.")

def main():
    conn = psycopg2.connect(DB_URL)
    conn.autocommit = False

    cve_batch, cpe_batch = [], []
    cve_count = 0

    for item in fetch_nvd_modified(DAYS):
        c = item.get("cve") or {}
        cid = c.get("id")
        if not cid:
            continue

        sev, score = pick_severity_and_cvss(c)
        desc = pick_description(c)

        published = c.get("published") or c.get("publishedDate")
        lastmod   = c.get("lastModified") or c.get("lastModifiedDate")
        pub_d = published[:10] if published else None
        mod_d = lastmod[:10]   if lastmod   else None

        # Fix: sertakan c (raw dict) sebagai JSON string untuk 'intel'
        cve_batch.append((cid, sev, score, pub_d, mod_d, desc, json.dumps(c)))

        cfg = c.get("configurations") or {}
        for m in flatten_cpe_matches(cfg):
            cpe_batch.append((cid, m["cpe23"], m["vStartInc"], m["vStartExc"], m["vEndInc"], m["vEndExc"]))

        cve_count += 1

        # flush per 1000 CVE
        if len(cve_batch) >= 1000:
            upsert_batches(conn, cve_batch, cpe_batch)
            conn.commit()
            logging.info("Upserted %d CVEs, %d CPE rows (so far %d CVEs)", len(cve_batch), len(cpe_batch), cve_count)
            cve_batch, cpe_batch = [], []

    # flush sisa
    if cve_batch:
        upsert_batches(conn, cve_batch, cpe_batch)
        conn.commit()
        logging.info("Final upsert %d CVEs, %d CPE rows (total %d CVEs)", len(cve_batch), len(cpe_batch), cve_count)

    # Opsional: bangun indeks produk/versi (safe untuk di-skip kalau tabel belum ada)
    try:
        populate_product_indexes(conn)
        conn.commit()
    except Exception as e:
        logging.warning("Populate product_index/product_versions skipped: %s", e)

    # Info ringkas
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM product_index;")
            pi_count = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM product_versions;")
            pv_count = cur.fetchone()[0]
            logging.info("product_index count: %s | product_versions count: %s", pi_count, pv_count)
    except Exception:
        pass

    conn.close()
    logging.info("Done. CVEs loaded from last %d days.", DAYS)

if __name__ == "__main__":
    main()
