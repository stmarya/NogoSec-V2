import requests

def test_monitoring():
    # 1. Login
    login_resp = requests.post("http://127.0.0.1:8000/api/auth/login", data={"username": "test", "password": "password"})
    if login_resp.status_code != 200:
        print("Login failed:", login_resp.text)
        return
        
    token = login_resp.json().get("access_token")
    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    
    # 2. Add Monitor
    monitor_resp = requests.post("http://127.0.0.1:8000/api/inventory/monitor", json={"vendor": "Nginx", "product": "Nginx"}, headers=headers)
    print("Monitor Add Response:", monitor_resp.status_code, monitor_resp.text)
    
    # 3. Check Assets List for Monitored Assets
    assets_resp = requests.get("http://127.0.0.1:8000/api/assets?monitored_only=true", headers=headers)
    print("Assets List Response:", assets_resp.status_code)

    try:
        print(assets_resp.json())
    except Exception as e:
        print("Failed to parse assets response:", e)

if __name__ == "__main__":
    test_monitoring()
