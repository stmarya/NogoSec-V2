import requests
import time
import sys
import uuid
from datetime import datetime

REPORT_API = "http://localhost:8000/reports"
# Default admin token for testing (assuming default credentials or bypass for local dev)
# Or we can generate a test token if possible.
# Alternatively, use check_docs_token bypass or similar if available, but let's try standard auth.
# Actually, the user has `uvicorn main:app --reload` running.
# Let's hope it has some way to authenticate.
# If not, I'll use the implementation details to inject directly to DB, 
# BUT I want to test the full flow including the producer in `report_routes.py`.

# Creating a dummy report requires authentication.
# I will try to login first.
LOGIN_API = "http://localhost:8000/api/auth/login"
USERNAME = "admin@nogo.id" # Standard admin in seed
PASSWORD = "ChangeMe!123"

def get_token():
    try:
        # Include CAPTCHA bypass token
        payload = {
            "username": "temp_admin", 
            "password": "temp_admin",
            "turnstile_response": "testing-bypass-token"
        }
        resp = requests.post(LOGIN_API, data=payload)
        if resp.status_code == 200:
            return resp.json().get("access_token")
        print(f"Login failed: {resp.status_code} {resp.text}")
        return None
    except Exception as e:
        print(f"Login error: {e}")
        return None

def check_auth(token):
    headers = {"Authorization": f"Bearer {token}"}
    resp = requests.get("http://localhost:8000/api/auth/me", headers=headers)
    print(f"Auth check: {resp.status_code} {resp.text}")
    return resp.status_code == 200

def create_report(token):
    if not check_auth(token):
        print("Skipping report creation due to auth failure")
        return None

    headers = {
        "Authorization": f"Bearer {token}",
        "X-Tenant-ID": "1"
    }
    payload = {
        "reportDate": datetime.now().isoformat(),
        "client": "TEST-CLIENT",
        "category": "web attack",
        "ip": "1.2.3.4",
        "destination_ip": "5.6.7.8",
        "action": "blocked",
        "severity": "high",
        "total_activity": 1,
        "description": "Test report for Redis Worker verification"
    }
    try:
        resp = requests.post(REPORT_API, json=payload, headers=headers)
        if resp.status_code == 200:
            data = resp.json()
            print(f"Report Created: {data.get('id')}")
            return data.get("id")
        print(f"Report creation failed: {resp.status_code} {resp.text}")
        return None
    except Exception as e:
        print(f"Report creation error: {e}")
        return None

if __name__ == "__main__":
    print("Testing Redis Worker Flow...")
    token = get_token()
    if not token:
        sys.exit(1)
    
    report_id = create_report(token)
    if not report_id:
        sys.exit(1)
    
    print("Waiting for worker to process...")
    # We can't easily check worker logs programmatically here without side channels,
    # but if the worker is running in the background terminal, the user (or I via read_terminal) can see it.
    print("Check worker logs for [OUTBOX] Popped job...")
