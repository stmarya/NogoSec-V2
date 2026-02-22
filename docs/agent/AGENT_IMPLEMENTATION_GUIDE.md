# Agent System Implementation Guide

This guide provides a comprehensive reference for implementing the Secure Agent System in a new project. It covers database schema, backend API routes, client-side script logic, and frontend integration.

## 1. System Architecture

The Agent System consists of three main components:
1.  **Central Server (Backend)**: Manages agents, issues registration tokens, and stores data.
2.  **Agent Client (Python Script)**: Runs on target machines, collects data, and communicates with the server.
3.  **Dashboard (Frontend)**: UI for generating tokens, approving agents, and viewing data.

### Communication Flow
1.  **Admin** generates a signed **JWT Registration Token** from the Backend.
2.  **Admin** installs `agent.py` on the target machine with the token.
3.  **Agent** registers with the Backend using the token.
4.  **Backend** validates the token and creates an agent in `pending` state.
5.  **Admin** approves the agent.
6.  **Agent** sends **Heartbeats** (every 60s) and **Inventory** (every 7 days or on change).

---

## 2. Database Schema

The core module is the `Agent`. Below is the recommended SQL/SQLAlchemy schema.

```python
# backend/app/models/agent.py
from sqlalchemy import Column, String, DateTime, Boolean, JSON, Enum
from app.db.base_class import Base
from datetime import datetime
import enum

class AgentStatus(str, enum.Enum):
    PENDING = "pending"
    ACTIVE = "active"
    REJECTED = "rejected"
    OFFLINE = "offline"  # Computed state, not stored in DB usually

class Agent(Base):
    __tablename__ = "agents"

    id = Column(String, primary_key=True, index=True) # UUID
    hostname = Column(String, index=True)
    platform = Column(String) # e.g., "linux", "windows"
    os_version = Column(String)
    
    # Network Info
    ip_address = Column(String)
    mac_address = Column(String)
    
    # Status & Tracking
    status = Column(Enum(AgentStatus), default=AgentStatus.PENDING)
    last_seen = Column(DateTime, default=datetime.utcnow)
    version = Column(String) # Agent script version
    
    # Security
    tenant_id = Column(String, index=True) # Multitenancy support
    
    # Data Storage (JSONB for flexibility)
    system_info = Column(JSON) # CPU, RAM, Disk details
    inventory = Column(JSON)   # Installed software list
```

---

## 3. Backend Implementation (FastAPI)

### Dependencies
-   `python-jose`: For JWT token handling.
-   `pydantic`: For data validation.

### Key API Endpoints

#### A. Generate Registration Token (`GET /api/agents/token`)
Generates a short-lived JWT containing the `tenant_id`.

```python
@router.get("/token")
def get_registration_token(
    current_user: User = Depends(get_current_active_user)
):
    payload = {
        "type": "agent_registration",
        "tenant_id": current_user.tenant_id,
        "exp": datetime.utcnow() + timedelta(hours=1)
    }
    token = jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)
    return {"token": token}
```

#### B. Register Agent (`POST /api/agents/register`)
Validates the token and creates the agent.

```python
@router.post("/register")
def register_agent(
    agent_in: AgentRegistrationSchema,
    db: Session = Depends(get_db)
):
    # 1. Decode & Validate Token
    try:
        payload = jwt.decode(agent_in.token, SECRET_KEY, algorithms=[ALGORITHM])
        if payload["type"] != "agent_registration":
            raise HTTPException(400, "Invalid token type")
    except JWTError:
        raise HTTPException(401, "Invalid or expired token")

    # 2. Create Agent
    db_agent = Agent(
        id=str(uuid.uuid4()),
        hostname=agent_in.hostname,
        tenant_id=payload["tenant_id"],
        status=AgentStatus.PENDING,
        last_seen=datetime.utcnow()
    )
    db.add(db_agent)
    db.commit()
    
    return {"id": db_agent.id, "status": "pending"}
```

#### C. Heartbeat & Inventory (`POST /api/agents/heartbeat`)
Receives status updates and inventory data.

```python
@router.post("/heartbeat")
async def agent_heartbeat(
    data: AgentHeartbeatSchema,
    agent: Agent = Depends(get_current_agent) # Validates Agent ID/Token
):
    agent.last_seen = datetime.utcnow()
    
    # Update inventory if provided
    if data.inventory:
        agent.inventory = data.inventory
        
    db.commit()
    return {"status": "ok"}
```

---

## 4. Client Script Implementation (`agent.py`)

The agent is a standalone Python script designed to run without external dependencies (mostly standard library, `requests`, and `psutil`).

### Core Logic Structure

```python
import time
import requests
import psutil
import platform

SERVER_URL = "http://localhost:8000"
AGENT_ID = None
TOKEN = None

def collect_inventory():
    # 1. System Info
    sys_info = {
        "cpu": platform.processor(),
        "ram_total": psutil.virtual_memory().total,
        "os": platform.system()
    }
    
    # 2. Software (Example for Linux)
    # Use 'subprocess' to run 'dpkg -l' or 'rpm -qa'
    software = [] 
    
    return {"system": sys_info, "software": software}

def main():
    # 1. Registration
    if not AGENT_ID:
        register_agent() # Uses --token to call /register
        
    # 2. Main Loop
    while True:
        try:
            data = {
                "agent_id": AGENT_ID,
                "inventory": collect_inventory() # Only send if changed/interval
            }
            requests.post(f"{SERVER_URL}/api/agents/heartbeat", json=data)
        except Exception as e:
            print(f"Connection failed: {e}")
            
        time.sleep(60)

if __name__ == "__main__":
    main()
```

---

## 5. Frontend Implementation (React)

### Inventory Table with CVE Integration
Displaying the software inventory with actionable insights.

**Component:** `AgentSoftwareTable.jsx`

1.  **Data Source**: Parse `agent.inventory.software` array.
2.  **EOL Check**: Use `endoflife.date` API (or internal service) to check `row.name` and `row.version`.
3.  **CVE Check**:
    -   Add a "Check" button.
    -   On click, call backend: `GET /api/cves/count?product={name}&version={version}`.
    -   Display count in a badge linking to `/dashboard?q={name}`.

```jsx
// Simplified CVE Check Logic
const handleCheckCve = async (row) => {
    const res = await api.get("/api/cves/count", { 
        params: { product: row.name, version: row.version } 
    });
    setCveCounts(prev => ({ ...prev, [row.name]: res.count }));
};
```

---

## 6. Security Best Practices

1.  **Token Expiry**: Set registration tokens to expire quickly (e.g., 1 hour).
2.  **Approval Workflow**: Never auto-accept agents unless in a trusted, isolated network.
3.  **TLS/SSL**: Always use HTTPS for Agent <-> Server communication.
4.  **Input Validation**: Strict validation on the `inventory` JSON to prevent DB injection or excessive payload attacks.

---

## 7. Advanced: Operational & Production

For a production-grade deployment, you should not run the agent manually.

### A. Packaging as a Binary
To avoid installing Python on every client machine, package the script using `PyInstaller`.

```bash
# Install PyInstaller
pip install pyinstaller

# Build single-file executable
pyinstaller --onefile --name nogo-agent agent.py
```
This generates a distinct binary acting as a standalone agent (`dist/nogo-agent` or `dist/nogo-agent.exe`).

### B. Persistence (Running as a Service)

#### Linux (Systemd)
Create `/etc/systemd/system/nogo-agent.service`:

```ini
[Unit]
Description=NogoSec Agent
After=network.target

[Service]
ExecStart=/opt/nogo-agent/nogo-agent
Restart=always
User=root
Environment="AGENT_SERVER_URL=https://api.yourdomain.com"

[Install]
WantedBy=multi-user.target
```
Enable and start:
```bash
sudo systemctl enable nogo-agent
sudo systemctl start nogo-agent
```

#### Windows (NSSM or Service)
The easiest way is using **NSSM** (Non-Sucking Service Manager).
```powershell
nssm install NogoAgent "C:\Program Files\NogoSec\nogo-agent.exe"
nssm set NogoAgent CustomEnvironmentExtra "AGENT_SERVER_URL=https://api.yourdomain.com"
nssm start NogoAgent
```

### C. Troubleshooting

| Issue | Check | Resolution |
| :--- | :--- | :--- |
| **Agent not appearing** | Check Agent Logs | Ensure `SERVER_URL` is reachable from the client. |
| **Status stuck in "Pending"** | Dashboard | Admin must approve the agent in the "Agents" list. |
| **"Unauthorized" (401)** | Token / Time | Check if the Registration Token has expired (default 1h). Ensure system time is correct. |
| **Missing Inventory** | Frequency | Inventory is only sent every 7 days or on change. Force run with `--inventory`. |

---
