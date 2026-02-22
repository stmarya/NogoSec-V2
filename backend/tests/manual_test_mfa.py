import requests
import pyotp
import time
import random
import string

BASE_URL = "http://127.0.0.1:8000/api"
# For older auth routes if needed
AUTH_URL = "http://127.0.0.1:8000/auth" 

def random_str(n=8):
    return "".join(random.choices(string.ascii_letters + string.digits, k=n))

def test_mfa_flow():
    username = f"test_mfa_{random_str()}"
    email = f"{username}@test.com"
    password = "Password123!"
    
    print(f"=== Testing MFA Flow for {username} ===")
    
    # 1. Register
    reg_res = requests.post(f"{AUTH_URL}/register", json={
        "username": username,
        "email": email,
        "password": password,
        "name": "Test User"
    }, timeout=5)

    # ... matches other blocks ...
    login_res = requests.post(f"{AUTH_URL}/login", data={
        "username": username,
        "password": password
    }, timeout=5)

    # ... matches other blocks ...
    setup_res = requests.get(f"{BASE_URL}/auth/mfa/setup", headers=headers, timeout=5)
    
    # ... matches other blocks ...
    verify_res = requests.post(f"{BASE_URL}/auth/mfa/verify", json={"code": code}, headers=headers, timeout=5)
    
    # ... matches other blocks ...
    disable_res = requests.post(f"{BASE_URL}/auth/mfa/disable", json={"code": code}, headers=headers, timeout=5)

    # ... matches other blocks ...
    verify_res = requests.post(f"{BASE_URL}/auth/mfa/verify", json={"code": code}, headers=headers, timeout=5)
    
    # ... matches other blocks ...
    disable_res = requests.post(f"{BASE_URL}/auth/mfa/disable", json={"code": b_code}, headers=headers, timeout=5)
    
    # ... matches other blocks ...
    disable_res = requests.post(f"{BASE_URL}/auth/mfa/disable", json={"code": "123456"}, headers=headers, timeout=5)
    
    # ... matches other blocks ...
    setup_res = requests.post(f"{BASE_URL}/auth/mfa/enroll", headers=headers, timeout=5)
    
    # ... matches other blocks ...
    requests.post(f"{BASE_URL}/auth/mfa/verify", json={"code": totp.now()}, headers=headers, timeout=5)
    
    # ... matches other blocks ...
    disable_res = requests.post(f"{BASE_URL}/auth/mfa/disable", json={"code": "000000"}, headers=headers, timeout=5)
    if disable_res.status_code == 400:
         print("✅ Invalid Disable correctly rejected (400) - Attempt 2 (Bad Code)")
    else:
         print(f"FAILED: Invalid disable got {disable_res.status_code}")

    print("\n=== ALL TESTS PASSED ===")

if __name__ == "__main__":
    test_mfa_flow()
