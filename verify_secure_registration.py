import requests
import sys
import os
import time
import subprocess
import json

# Configuration
BASE_URL = "http://127.0.0.1:8000"
ADMIN_EMAIL = "temp_admin@nogo.id"
ADMIN_PASSWORD = "temp_admin" # Default password, might need adjustment if changed

def login():
    print(f"[*] Logging in as {ADMIN_EMAIL}...")
    try:
        resp = requests.post(f"{BASE_URL}/api/auth/login", data={
            "username": ADMIN_EMAIL,
            "password": ADMIN_PASSWORD,
            "turnstile_response": "testing-bypass-token"
        }, timeout=30)
        resp.raise_for_status()
        token = resp.json()["access_token"]
        print("[+] Login successful.")
        return token
    except Exception as e:
        if 'resp' in locals():
            print(f"[-] Login failed: {resp.status_code} - {resp.text}")
        else:
            print(f"[-] Login failed: {e}")
        sys.exit(1)

def get_registration_token(auth_token):
    print("[*] Generating Registration Token...")
    try:
        headers = {"Authorization": f"Bearer {auth_token}"}
        resp = requests.get(f"{BASE_URL}/api/agents/token", headers=headers)
        if resp.status_code == 404:
             print("[-] Endpoint /api/agents/token NOT FOUND. Implementation might be missing.")
             sys.exit(1)
             
        resp.raise_for_status()
        data = resp.json()
        token = data["token"]
        print(f"[+] Token generated: {token[:20]}...")
        return token
    except Exception as e:
        print(f"[-] Failed to get token: {e}")
        sys.exit(1)

def run_agent_registration(token):
    print("[*] Running agent.py with --token...")
    agent_script = os.path.join("backend", "client_dist", "agent.py")
    
    # We need to run it in a way that it registers and then exits or we kill it?
    # agent.py runs in a loop by default unless --setup is used?
    # Wait, --setup triggers register() and then exits?
    # Looking at agent.py:
    # if args.setup:
    #    if agent.register(...):
    #        print("Setup complete...")
    # else:
    #    agent.run()
    
    cmd = [
        sys.executable, agent_script,
        "--setup",
        "--server", BASE_URL,
        "--token", token,
        "--group", "test-verification"
    ]
    
    try:
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=10)
        print("[*] Agent Output:")
        print(result.stdout)
        
        if result.returncode != 0:
            print("[!] Agent failed with error:")
            print(result.stderr)
            sys.exit(1)
            
        print("[+] Agent registration command executed.")
        
        # Parse output or config to get agent_id?
        # agent.py saves to agent_config.json
        if os.path.exists("agent_config.json"):
             with open("agent_config.json", "r") as f:
                 config = json.load(f)
                 return config.get("agent_id")
        return None
        
    except Exception as e:
        print(f"[-] Failed to run agent: {e}")
        sys.exit(1)

def verify_agent_status(auth_token, agent_id, expected_status):
    print(f"[*] Verifying Agent {agent_id} status is '{expected_status}'...")
    headers = {"Authorization": f"Bearer {auth_token}"}
    try:
        resp = requests.get(f"{BASE_URL}/api/agents/{agent_id}", headers=headers)
        resp.raise_for_status()
        data = resp.json()
        status = data["status"]
        
        if status == expected_status:
            print(f"[+] Verified: Status is {status}")
            return True
        else:
            print(f"[-] Mismatch: Expected {expected_status}, got {status}")
            return False
            
    except Exception as e:
        print(f"[-] Verification failed: {e}")
        return False

def approve_agent(auth_token, agent_id):
    print(f"[*] Approving Agent {agent_id}...")
    headers = {"Authorization": f"Bearer {auth_token}"}
    try:
        resp = requests.post(
            f"{BASE_URL}/api/agents/{agent_id}/approve", 
            params={"action": "approve"},
            headers=headers
        )
        resp.raise_for_status()
        print("[+] Agent approved.")
    except Exception as e:
        print(f"[-] Approval failed: {e}")
        sys.exit(1)

def cleanup():
    if os.path.exists("agent_config.json"):
        os.remove("agent_config.json")
        print("[*] Cleaned up agent_config.json")

def main():
    try:
        # 0. Cleanup
        cleanup()
        
        # 1. Login
        auth_token = login()
        
        # 2. Get Token
        reg_token = get_registration_token(auth_token)
        
        # 3. Register Agent
        agent_id = run_agent_registration(reg_token)
        if not agent_id:
            print("[-] Could not determine Agent ID from registration.")
            sys.exit(1)
            
        print(f"[*] Agent ID: {agent_id}")
        
        # 4. Verify Pending
        if not verify_agent_status(auth_token, agent_id, "pending_approval"):
            sys.exit(1)
            
        # 5. Approve
        approve_agent(auth_token, agent_id)
        
        # 6. Verify Active
        if not verify_agent_status(auth_token, agent_id, "active"):
            sys.exit(1)
            
        print("\n[SUCCESS] Secure Registration Flow Verified!")
        
    finally:
        cleanup()

if __name__ == "__main__":
    main()
