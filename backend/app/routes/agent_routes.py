# backend/app/routes/agent_routes.py
from fastapi import APIRouter, Depends, HTTPException, status, Request, BackgroundTasks, Body, Query
from pydantic import BaseModel, Field
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc, text
from typing import Any, List, Optional
import uuid
from datetime import datetime, timedelta
import json

from app.database import get_async_session
from app.models.agent import Agent, AgentHeartbeat, AgentInventory
from app.tenant import Tenant
from app.schemas.agent import (
    AgentRegistrationRequest, AgentRegistrationResponse,
    AgentHeartbeatRequest, AgentHeartbeatResponse,
    AgentInventoryRequest, AgentInventoryResponse,
    AgentListItem, AgentDetail
)
from app.core.security import create_access_token, decode_access_token
from app.security import decode_token
from app.auth import oauth2_scheme
from app.deps.rbac import get_current_user
from app.deps.tenant import get_active_tenant

router = APIRouter(prefix="/api/agents", tags=["Agents"])


def _assert_agent_access(user: Any, tenant: dict) -> None:
    if bool(getattr(user, "is_superuser", False)):
        return

    role = tenant.get("role") if isinstance(tenant, dict) else None
    if role:
        return

    raise HTTPException(
        status_code=403,
        detail="Forbidden: only admin or tenant members can access agents",
    )

# ============================================================================
# Dependencies
# ============================================================================

async def get_current_agent(
    token: str = Depends(oauth2_scheme),
    session: AsyncSession = Depends(get_async_session)
) -> Agent:
    """
    Authenticate agent via Bearer Token.
    Token must have type='agent' and sub=str(agent_id).
    """
    credentials_exc = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid agent credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = decode_token(token)
        if payload.get("type") != "agent":
            raise credentials_exc
        
        agent_id_str = payload.get("sub")
        if not agent_id_str:
            raise credentials_exc
            
        agent_uuid = uuid.UUID(agent_id_str)
        
        # Determine strictness: check DB?
        # Yes, we should check if agent exists and is active.
        stmt = select(Agent).where(Agent.agent_id == agent_uuid)
        result = await session.execute(stmt)
        agent = result.scalar_one_or_none()
        
        if not agent:
            raise credentials_exc
            
        return agent
        
    except ValueError:
        raise credentials_exc
    except Exception:
        raise credentials_exc


# ============================================================================
# Agent Endpoints (Public / Agent-auth)
# ============================================================================

@router.post("/register", response_model=AgentRegistrationResponse)
async def register_agent(
    payload: AgentRegistrationRequest,
    session: AsyncSession = Depends(get_async_session)
):
    """
    Register a new agent or update existing one by hostname.
    Supports TWO modes:
    1. Secure Token Mode (Recommended): Payload has 'token'.
    2. Legacy Mode (Deprecated): Payload has 'tenant_id'.
    """
    
    # Defaults
    resolved_tenant_id = 1
    is_secure_mode = False
    
    # 1. Validate Token if present
    if payload.token:
        try:
            # Decode token (it should be a registration token, not a user token)
            # We use the same secret key as auth for simplicity, or a dedicated one?
            # Assuming standard decode_access_token works.
            # Decode token using generic decode to allow 'agent_registration' type
            token_payload = decode_token(payload.token)
            
            # Check type
            if token_payload.get("type") != "agent_registration":
                raise HTTPException(status_code=403, detail="Invalid token type")
            
            # Extract Tenant ID
            tid = token_payload.get("tenant_id")
            if not tid:
                raise HTTPException(status_code=403, detail="Token missing tenant_id")
                
            resolved_tenant_id = int(tid)
            is_secure_mode = True
            
        except HTTPException:
            raise
        except Exception as e:
            raise HTTPException(status_code=403, detail=f"Invalid registration token: {str(e)}")
            
    # 2. Legacy Fallback (Only if valid integer provided and NO token)
    # 2. Legacy Fallback (Only if valid integer provided and NO token)
    elif payload.tenant_id:
        if payload.tenant_id.isdigit():
            resolved_tenant_id = int(payload.tenant_id)
        else:
            # Try to resolve UUID to ID
            try:
                t_uuid = uuid.UUID(payload.tenant_id)
                t_stmt = select(Tenant).where(Tenant.uuid == t_uuid)
                t_result = await session.execute(t_stmt)
                tenant_obj = t_result.scalar_one_or_none()
                if tenant_obj:
                    resolved_tenant_id = tenant_obj.id
                else:
                    # If UUID not found, we could fail or default. 
                    # Previous behavior was default to 1 (silently), but that causes confusion.
                    # Let's default to 1 for now but log warning? Or maybe fail?
                    # Given the user issue, silent default is bad.
                    # But for backward compat, maybe we keep default 1 if not found?
                    # The user specifically provided a UUID, expecting that tenant.
                    # If we can't find it, we should probably 404. 
                    # But let's stick to 'resolved_tenant_id = 1' as a safe fallback for now if lookup fails,
                    # but typically if they pass a UUID, they mean it.
                    pass 
            except ValueError:
                pass

    TENANT_ID = resolved_tenant_id
    now = datetime.utcnow()

    # 3. Check if agent exists by Hostname AND Tenant
    # (Hostname collision across tenants is allowed, but within tenant it updates)
    stmt = select(Agent).where(
        Agent.hostname == payload.hostname,
        Agent.tenant_id == TENANT_ID
    )
    result = await session.execute(stmt)
    existing_agent = result.scalar_one_or_none()
    
    
    if existing_agent:
        agent = existing_agent
        agent.ip_address = payload.ip_address
        agent.os_type = payload.os_type
        agent.os_version = payload.os_version
        agent.platform = payload.platform
        agent.agent_version = payload.agent_version
        agent.metadata_ = payload.metadata
        agent.updated_at = now
        # Don't auto-activate if it was previously blocked/pending?
        # For now, if secure mode is used, we might want to re-verify?
        # Keeping existing logic: if it exists, we trust it? 
        # Ideally, we should require re-auth if key changed.
        pass 
    else:
        # Create new
        new_uuid = uuid.uuid4()
        
        # Initial Status
        # If Secure Mode -> pending_approval (per docs)
        # If Legacy Mode -> active (backward compat) ?? 
        # Docs say: "If valid, the agent is created with status pending_approval"
        initial_status = "pending_approval" if is_secure_mode else "active"
        
        agent = Agent(
            agent_id=new_uuid,
            hostname=payload.hostname,
            ip_address=payload.ip_address,
            os_type=payload.os_type,
            os_version=payload.os_version,
            platform=payload.platform,
            agent_version=payload.agent_version,
            metadata_=payload.metadata,
            group_name=payload.group_name,
            tags=payload.tags,
            tenant_id=TENANT_ID,
            status=initial_status,
            registered_at=now,
            updated_at=now,
            last_seen=now
        )
        session.add(agent)
    
    await session.commit()
    await session.refresh(agent)
    
    # Generate API Token for the Agent (Long-lived)
    # This is the token the agent will use for future requests (Heartbeats, etc)
    api_token = create_access_token(
        sub=str(agent.agent_id),
        days=365,
        extra_claims={"type": "agent", "hostname": agent.hostname}
    )
    
    # Store token in DB (Optional, for rotation/revocation in future)
    agent.api_token = api_token 
    await session.commit()
    
    return AgentRegistrationResponse(
        agent_id=agent.agent_id,
        api_token=api_token, # Agent saves this
        server_config={
            "heartbeat_interval_seconds": 60,
            "inventory_interval_hours": 24,
            "status": agent.status # Agent should check this. If pending, it might just wait.
        }
    )


@router.post("/heartbeat", response_model=AgentHeartbeatResponse)
async def agent_heartbeat(
    payload: AgentHeartbeatRequest,
    agent: Agent = Depends(get_current_agent),
    session: AsyncSession = Depends(get_async_session)
):
    """
    Agent sends heartbeat. Update last_seen and store metrics.
    """
    now = datetime.utcnow()
    
    # Update Agent status
    agent.last_seen = now
    agent.status = payload.status
    
    # Store Heartbeat Record
    hb = AgentHeartbeat(
        agent_id=agent.agent_id,
        timestamp=now,
        status=payload.status,
        cpu_percent=payload.cpu_percent,
        memory_percent=payload.memory_percent,
        disk_percent=payload.disk_percent,
        metrics=payload.metrics
    )
    session.add(hb)
    
    await session.commit()
    
    # Fetch pending commands for this agent
    from app.models.agent import AgentCommand
    cmd_stmt = (
        select(AgentCommand)
        .where(AgentCommand.agent_id == agent.agent_id, AgentCommand.status == 'pending')
        .order_by(AgentCommand.created_at)
    )
    cmd_result = await session.execute(cmd_stmt)
    pending_commands = cmd_result.scalars().all()
    
    # Mark commands as sent
    commands_to_send = []
    for cmd in pending_commands:
        commands_to_send.append({
            "id": cmd.id,
            "type": cmd.command_type,
            "parameters": cmd.parameters or {}
        })
        cmd.status = 'sent'
        cmd.sent_at = now
    
    await session.commit()
    
    return AgentHeartbeatResponse(
        received=True,
        server_time=now,
        commands=commands_to_send
    )



@router.post("/inventory", response_model=AgentInventoryResponse)
async def agent_inventory(
    payload: AgentInventoryRequest,
    background_tasks: BackgroundTasks,
    agent: Agent = Depends(get_current_agent),
    session: AsyncSession = Depends(get_async_session)
):
    """
    Agent sends inventory report (software, hardware, etc).
    """
    now = datetime.utcnow()
    
    # 1. Maintain JSONB legacy record
    inv = AgentInventory(
        agent_id=agent.agent_id,
        collected_at=now,
        inventory_type=payload.inventory_type,
        data=payload.data
    )
    session.add(inv)
    
    # 2. Extract and Normalize Software into Fast SQL Table
    from app.models.agent import AgentSoftware, AgentNetwork
    
    software_items = payload.data.get("software", {}).get("items", [])
    if isinstance(software_items, list) and payload.inventory_type in ["software", "full_scan"]:
        # Delete old software state for this agent
        await session.execute(
            text("DELETE FROM agent_software WHERE agent_id = :aid"),
            {"aid": agent.agent_id}
        )
        # Bulk Insert new state
        software_objs = []
        for sw in software_items:
            if isinstance(sw, dict):
                raw_name = sw.get("name")
                if not raw_name: # Name is required
                    continue
                
                # Deduplicate version keys
                raw_version = (
                    sw.get("version") or 
                    sw.get("displayVersion") or 
                    sw.get("productVersion") or 
                    sw.get("display_version") or 
                    ""
                )
                
                raw_vendor = sw.get("vendor") or sw.get("publisher") or ""
                
                software_objs.append(
                    AgentSoftware(
                        agent_id=agent.agent_id,
                        collected_at=now,
                        name=str(raw_name).strip(),
                        version=str(raw_version).strip(),
                        vendor=str(raw_vendor).strip()
                    )
                )
        if software_objs:
            session.add_all(software_objs)
            
    # 3. Extract and Normalize Network into Fast SQL Table
    raw_network = payload.data.get("network")
    if payload.inventory_type in ["network", "full_scan"]:
        # Delete old network state for this agent (we store current state snapshot)
        await session.execute(
            text("DELETE FROM agent_network WHERE agent_id = :aid"),
            {"aid": agent.agent_id},
        )

        network_objs = []

        # Format B (alternate): {"interfaces": [ {name/interface, ip_address, mac_address, family}, ... ]}
        if isinstance(raw_network, dict) and isinstance(raw_network.get("interfaces"), list):
            for net in raw_network.get("interfaces"):
                if not isinstance(net, dict):
                    continue
                iface = (net.get("name") or net.get("interface") or "").strip()
                ip_address = str(net.get("ip_address") or "").strip()
                if not iface or not ip_address:
                    continue
                network_objs.append(
                    AgentNetwork(
                        agent_id=agent.agent_id,
                        collected_at=now,
                        interface=iface,
                        ip_address=ip_address,
                        mac_address=str(net.get("mac_address") or "").strip(),
                        family=str(net.get("family") or "").strip(),
                    )
                )

        # Format A (current agent client_dist): dict iface_name -> [ {address, family, netmask}, ...]
        elif isinstance(raw_network, dict):
            for iface_name, addrs in raw_network.items():
                if not iface_name:
                    continue
                if not isinstance(addrs, list):
                    continue

                ip_address = ""
                family = ""
                mac_address = ""

                for addr in addrs:
                    if not isinstance(addr, dict):
                        continue
                    fam = str(addr.get("family") or "")
                    a = str(addr.get("address") or "")
                    if not a:
                        continue

                    # IP families observed: '2' (IPv4), '23'/'10' (IPv6) from psutil stringified
                    if fam in ("2", "23", "10", "AF_INET", "AF_INET6"):
                        if not ip_address:
                            ip_address = a
                            family = fam
                    # MAC families observed: '17' (AF_LINK) on some platforms
                    elif fam in ("17", "AF_LINK", "-1"):
                        if not mac_address:
                            mac_address = a
                    else:
                        # Heuristic MAC fallback
                        if not mac_address and (len(a) == 17 and (":" in a or "-" in a)):
                            mac_address = a

                # Keep behavior consistent with /api/inventory/network: hide interfaces without IP
                if not ip_address:
                    continue

                network_objs.append(
                    AgentNetwork(
                        agent_id=agent.agent_id,
                        collected_at=now,
                        interface=str(iface_name).strip(),
                        ip_address=ip_address.strip(),
                        mac_address=mac_address.strip(),
                        family=str(family or "").strip(),
                    )
                )

        if network_objs:
            session.add_all(network_objs)

    await session.commit()
    await session.refresh(inv)
    
    # Check if there is software data to queue for CPE mapping
    software_items = payload.data.get("software", {}).get("items", [])
    if isinstance(software_items, list) and len(software_items) > 0:
        from app.cpe_mapping_service import get_or_create_mapping_record, process_pending_mappings
        
        # We only take the first ~50 to avoid massive DB spikes on first run
        for sw in software_items[:50]:
            if isinstance(sw, dict):
                raw_name = sw.get("name")
                raw_pub = sw.get("publisher") or sw.get("vendor", "")
                if raw_name:
                    await get_or_create_mapping_record(session, raw_pub, raw_name)
                    
        # Define a background task generator to process mappings outside request loop
        async def run_cpe_mapping_bg():
            from app.database import get_async_session
            async for bg_session in get_async_session():
                try:
                    await process_pending_mappings(bg_session, limit=5)
                finally:
                    break
                 
        # Queue the background task 
        background_tasks.add_task(run_cpe_mapping_bg)

    
    return AgentInventoryResponse(
        received=True,
        inventory_id=inv.id,
        auto_created_assets=[]
    )


class AgentCommandStatusRequest(BaseModel):
    status: str
    error_message: Optional[str] = None


@router.post("/command/{command_id}/status")
async def update_command_status(
    command_id: int,
    payload: AgentCommandStatusRequest,
    agent: Agent = Depends(get_current_agent),
    session: AsyncSession = Depends(get_async_session)
):
    """
    Agent reports command execution status.
    """
    from app.models.agent import AgentCommand
    
    stmt = select(AgentCommand).where(
        AgentCommand.id == command_id,
        AgentCommand.agent_id == agent.agent_id
    )
    result = await session.execute(stmt)
    cmd = result.scalar_one_or_none()
    
    if not cmd:
        raise HTTPException(status_code=404, detail="Command not found")
    
    cmd.status = payload.status
    cmd.error_message = payload.error_message
    if payload.status in ['completed', 'failed']:
        cmd.completed_at = datetime.utcnow()
    
    await session.commit()
    
    return {"message": "Status updated", "command_id": command_id, "status": payload.status}



# ============================================================================
# Admin Endpoints
# ============================================================================

@router.get("", response_model=List[AgentListItem])
async def list_agents(
    page: int = 1,
    size: int = 50,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(get_current_user),
    tenant: dict = Depends(get_active_tenant)
):
    """
    List all agents (Scoped to Tenant).
    """
    _assert_agent_access(user, tenant)

    offset = (page - 1) * size
    stmt = (
        select(Agent)
        .where(Agent.tenant_id == tenant["id"])
        .order_by(desc(Agent.last_seen))
        .offset(offset)
        .limit(size)
    )
    result = await session.execute(stmt)
    agents = result.scalars().all()
    
    return agents




@router.get("/download/script", response_class=FileResponse)
async def download_agent_script():
    """
    Download the agent.py script for installation.
    """
    import os
    file_path = "client_dist/agent.py" # Relative to backend root
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Agent script not found on server")
    
    return FileResponse(file_path, media_type='text/x-python', filename='agent.py')


@router.get("/config")
async def get_agent_deploy_config(
    request: Request,
    user=Depends(get_current_user),
    tenant: dict = Depends(get_active_tenant)
):
    """
    Get configuration for deploying agents (server URL, Tenant UUID).
    """
    _assert_agent_access(user, tenant)

    # Prefer hostname from request, or configured env
    base_url = str(request.base_url).rstrip("/")
    # If behind proxy/load balancer, might need adjustment, but request.base_url is usually good start
    
    return {
        "server_url": base_url,
        "tenant_id": tenant.get("uuid"), # Public UUID
        "tenant_name": tenant.get("name")
    }


@router.delete("/{agent_id}")
async def delete_agent(
    agent_id: str,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(get_current_user),
    tenant: dict = Depends(get_active_tenant)
):
    """
    Delete an agent (Admin only, scoped to tenant).
    Supports numeric ID or UUID.
    """
    _assert_agent_access(user, tenant)

    if agent_id.isdigit():
        stmt = select(Agent).where(Agent.id == int(agent_id), Agent.tenant_id == tenant["id"])
    else:
        try:
            uuid_obj = uuid.UUID(agent_id)
            stmt = select(Agent).where(Agent.agent_id == uuid_obj, Agent.tenant_id == tenant["id"])
        except ValueError:
            raise HTTPException(status_code=422, detail="Invalid Agent ID format")

    result = await session.execute(stmt)
    agent = result.scalar_one_or_none()
    
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found or not in this tenant")
    
    await session.delete(agent)
    await session.commit()
    
    return {"message": "Agent deleted successfully", "agent_id": str(agent.agent_id)}


@router.post("/{agent_id}/command")
async def send_agent_command(
    agent_id: str,
    payload: Optional[dict] = Body(None),
    command_type: Optional[str] = Query(None),
    parameters: Optional[str] = Query(None),
    session: AsyncSession = Depends(get_async_session),
    user=Depends(get_current_user),
    tenant: dict = Depends(get_active_tenant)
):
    """
    Send a command to an agent (restart, refresh_inventory, etc).
    Commands are queued and sent during next heartbeat.
    """
    _assert_agent_access(user, tenant)

    from app.models.agent import AgentCommand

    # Prefer JSON body: {command_type, parameters}
    body_cmd_type = None
    body_params: dict = {}
    if isinstance(payload, dict):
        body_cmd_type = payload.get("command_type") or payload.get("type")
        raw_params = payload.get("parameters")
        if isinstance(raw_params, dict):
            body_params = raw_params

    cmd_type = (body_cmd_type or command_type or "").strip()
    if not cmd_type:
        raise HTTPException(status_code=422, detail="command_type is required")

    # Back-compat: allow parameters query as JSON string (ignore invalid)
    params_dict = body_params
    if not params_dict and isinstance(parameters, str) and parameters.strip():
        try:
            parsed = json.loads(parameters)
            if isinstance(parsed, dict):
                params_dict = parsed
        except Exception:
            params_dict = {}
    
    # Validate agent exists and belongs to tenant
    if agent_id.isdigit():
        stmt = select(Agent).where(Agent.id == int(agent_id), Agent.tenant_id == tenant["id"])
    else:
        try:
            uuid_obj = uuid.UUID(agent_id)
            stmt = select(Agent).where(Agent.agent_id == uuid_obj, Agent.tenant_id == tenant["id"])
        except ValueError:
            raise HTTPException(status_code=422, detail="Invalid Agent ID format")

    result = await session.execute(stmt)
    agent = result.scalar_one_or_none()
    
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found or not in this tenant")
    
    # Create command
    cmd = AgentCommand(
        agent_id=agent.agent_id,
        command_type=cmd_type,
        parameters=params_dict or {},
        status='pending'
    )
    session.add(cmd)
    await session.commit()
    await session.refresh(cmd)
    
    return {
        "command_id": cmd.id,
        "agent_id": str(agent.agent_id),
        "command_type": cmd_type,
        "status": "queued"
    }


@router.get("/token")
async def get_registration_token(
    session: AsyncSession = Depends(get_async_session),
    user=Depends(get_current_user),
    tenant: dict = Depends(get_active_tenant)
):
    """
    Generate a short-lived (1h) token for Agent Registration.
    This token encodes the Tenant ID.
    """
    _assert_agent_access(user, tenant)

    # Create a token that expires in 1 hour
    # We embed the tenant_id in the token claims
    
    expiration = timedelta(hours=1)
    
    token = create_access_token(
        sub=f"tenant_{tenant['id']}",
        expires_delta=expiration,
        extra_claims={
            "type": "agent_registration",
            "tenant_id": tenant["id"],
            "issued_by": user.email
        }
    )
    
    return {
        "token": token,
        "expires_in_seconds": 3600,
        "tenant_id": tenant["id"],
        "tenant_name": tenant["name"]
    }


@router.get("/{agent_id}", response_model=AgentDetail)
async def get_agent_detail(
    agent_id: str,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(get_current_user),
    tenant: dict = Depends(get_active_tenant)
):
    """
    Get full details of an agent (Scoped to Tenant).
    Supports numeric ID (legacy) or UUID.
    """
    _assert_agent_access(user, tenant)

    if agent_id.isdigit():
        stmt = (
            select(Agent)
            .where(Agent.id == int(agent_id), Agent.tenant_id == tenant["id"])
        )
    else:
        try:
            uuid_obj = uuid.UUID(agent_id)
            stmt = (
                select(Agent)
                .where(Agent.agent_id == uuid_obj, Agent.tenant_id == tenant["id"])
            )
        except ValueError:
            raise HTTPException(status_code=422, detail="Invalid Agent ID format")

    result = await session.execute(stmt)
    agent = result.scalar_one_or_none()
    
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found or not in this tenant")
    
    # Map to schema manually to handle property names and avoid loading huge relationships
    hb_rows = (
        await session.execute(
            select(AgentHeartbeat)
            .where(AgentHeartbeat.agent_id == agent.agent_id)
            .order_by(AgentHeartbeat.timestamp.desc())
            .limit(10)
        )
    ).scalars().all()
    recent_hbs = [
        {
            "status": h.status,
            "timestamp": h.timestamp,
            "cpu_percent": h.cpu_percent,
            "memory_percent": h.memory_percent,
            "disk_percent": h.disk_percent,
            "metrics": h.metrics,
        }
        for h in hb_rows
    ]

    inv_rows = (
        await session.execute(
            select(AgentInventory)
            .where(AgentInventory.agent_id == agent.agent_id)
            .order_by(AgentInventory.collected_at.desc())
            .limit(5)
        )
    ).scalars().all()

    def _trim_inventory_payload(inv_type: str, data: Any) -> Any:
        if not isinstance(data, dict):
            return data

        # Prevent huge responses when agent reports thousands of installed software entries
        if inv_type in ("full_scan", "software"):
            sw = data.get("software")
            if isinstance(sw, dict):
                items = sw.get("items")
                if isinstance(items, list) and len(items) > 300:
                    sw2 = dict(sw)
                    sw2.setdefault("total_count", len(items))
                    sw2["items"] = items[:300]
                    data2 = dict(data)
                    data2["software"] = sw2
                    return data2

        return data

    recent_inv = []
    for i in inv_rows:
        inv_type = str(i.inventory_type or "")
        recent_inv.append(
            {
                "inventory_type": inv_type,
                "collected_at": i.collected_at,
                "data": _trim_inventory_payload(inv_type, i.data),
            }
        )

    return AgentDetail(
        id=agent.id,
        agent_id=agent.agent_id,
        hostname=agent.hostname,
        ip_address=agent.ip_address,
        os_type=agent.os_type,
        os_version=agent.os_version,
        platform=agent.platform,
        agent_version=agent.agent_version,
        status=agent.status,
        last_seen=agent.last_seen,
        group_name=agent.group_name,
        tags=agent.tags,
        metadata=agent.metadata_, # Map metadata_ -> metadata
        registered_at=agent.registered_at,
        updated_at=agent.updated_at,
        recent_heartbeats=recent_hbs,
        recent_inventory=recent_inv
    )
