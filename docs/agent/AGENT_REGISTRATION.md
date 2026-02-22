# Secure Agent Registration & Management

This document details the secure, token-based agent registration flow implemented in NogoSec CTI. This system replaces the legacy Tenant ID-based registration with a more secure, verifiable, and manageable process.

## 1. Overview

The Secure Agent Registration system ensures that:
- Agents are cryptographically bound to a specific tenant via a signed JWT.
- Unauthorized agents cannot simply "guess" a Tenant ID to register.
- Administrators have full control over new agent onboarding via an Approval Workflow.
- The registration token is short-lived (1 hour) to minimize exposure risk.

## 2. Architecture

### Registration Flow
1.  **Token Generation**: An Admin generates a Registration Token from the Web UI. This token contains the Tenant ID and is signed by the backend.
2.  **Agent Setup**: The token is passed to the agent script: `python agent.py --token <JWT_TOKEN>`.
3.  **Registration Request**: The agent sends the token to `POST /api/agents/register`.
4.  **Validation**: The backend verifies the token signature and expiration.
5.  **Pending State**: If valid, the agent is created with status `pending_approval`.
6.  **Approval**: An Admin reviews the agent in the UI and approves it.
7.  **Active State**: The agent status becomes `active`, allowing it to send/receive commands.

```mermaid
sequenceDiagram
    participant Admin
    participant Backend
    participant Agent

    Admin->>Backend: GET /api/agents/token
    Backend-->>Admin: Returns JWT (expires 1h)
    Admin->>Agent: Runs agent.py --token <JWT>
    Agent->>Backend: POST /api/agents/register {token: <JWT>}
    Backend-->>Agent: 200 OK (Status: pending_approval)
    Note over Agent: Agent waits for approval
    
    Admin->>Backend: POST /api/agents/{id}/approve
    Backend-->>Agent: (Next Heartbeat) Status: active
```

## 3. Usage Guide

### For Administrators

#### Deploying a New Agent
1.  Navigate to the **Agents** page in the CTI Dashboard.
2.  Click the **Deploy Agent** button.
3.  The "Registration Token" field will automatically populate with a fresh token.
4.  Copy the generated command (e.g., `python agent.py --server ... --token ...`).
5.  Run this command on the target machine.

#### Approving an Agent
1.  After the agent registers, it will appear in the **Agents** list with an **Orange** status dot (Pending Approval).
2.  Click the **Actions** menu (three vertical dots) on the agent row.
3.  Select **Approve Agent**.
4.  The status dot will turn **Green** (Online/Active), indicating the agent is fully authorized.

### For Developers / CLI Users

#### `agent.py` Arguments
The agent script has been updated to support the `--token` argument.

```bash
# Secure Registration (Recommended)
python agent.py --server http://localhost:8000 --token <YOUR_JWT_TOKEN>

# Legacy Registration (Deprecated)
python agent.py --server http://localhost:8000 --tenant <TENANT_ID>
```

> **Note**: If both `--token` and `--tenant` are provided, `--token` takes precedence. The Tenant ID inside the token is authoritative.

## 4. API Reference

### 1. Identify Registration Token
-   **Endpoint**: `GET /api/agents/token`
-   **Access**: Admin only.
-   **Response**:
    ```json
    {
      "token": "eyJh...",
      "expires_at": "2023-10-27T10:00:00Z"
    }
    ```

### 2. Register Agent
-   **Endpoint**: `POST /api/agents/register`
-   **Payload**:
    ```json
    {
      "hostname": "server-01",
      "platform": "linux",
      "token": "eyJh..." 
    }
    ```
-   **Behavior**:
    -   Validates Token signature.
    -   Extracts Tenant ID from Token.
    -   Sets status to `pending_approval`.

### 3. Approve Agent
-   **Endpoint**: `POST /api/agents/{agent_id}/approve`
-   **Query Params**: `action=approve` or `action=reject`
-   **Access**: Admin only.
-   **Behavior**: Updates agent status to `active` or `rejected`.

## 5. Security Considerations

-   **Token Expiry**: Registration tokens expire after 1 hour. Administrators must generate a new token for each batch of deployments if the time window elapses.
-   **Least Privilege**: `pending_approval` agents **cannot** report command status or receive sensitive task data until approved.
-   **Tenant Isolation**: The token ensures that an agent is always registered to the correct tenant, preventing accidental (or malicious) cross-tenant registration.
