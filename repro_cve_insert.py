
import os
import psycopg2
from psycopg2.extras import execute_batch
import datetime
import json

# DB connection string from .env (DATABASE_URL_SYNC)
# postgresql://ctI_user:secret@localhost:5432/cti_db
DB_URL = "postgresql://ctI_user:secret@localhost:5432/cti_db"

def main():
    try:
        conn = psycopg2.connect(DB_URL)
        conn.autocommit = False
        print("Connected to DB.")
        
        with conn.cursor() as cur:
            # Prepare dummy data
            # ID, severity, cvss, published_date, last_modified, description, intel
            cve_rows = [
                ("CVE-TEST-2025-0002", "HIGH", 7.5, datetime.date.today(), datetime.date.today(), "Test Description 2", json.dumps({"test": 2}))
            ]
            
            print("Attempting INSERT ON CONFLICT...")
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
                cve_rows
            )
            conn.commit()
            print("INSERT Success!")
            
    except Exception as e:
        print(f"INSERT Failed: {e}")
    finally:
        if 'conn' in locals() and conn:
            conn.close()

if __name__ == "__main__":
    main()
