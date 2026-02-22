# backend/app/schemas/agent.py
"""
Pydantic schemas for Agent system.
"""
from pydantic import BaseModel, Field, ConfigDict
from typing import Optional, Dict, Any, List
from datetime import datetime
from uuid import UUID
from ipaddress import IPv4Address, IPv6Address
from typing import Optional, Dict, Any, List, Union


# ============================================================================
# Agent Registration
# ============================================================================

class AgentRegistrationRequest(BaseModel):
    """Agent self-registration payload"""
    hostname: str = Field(..., max_length=255, description="Hostname of the machine")
    ip_address: Optional[str] = Field(None, description="IP address (optional)")
    os_type: str = Field(..., max_length=50, description="windows, linux, darwin, docker")
    os_version: Optional[str] = Field(None, max_length=100, description="OS version string")
    platform: Optional[str] = Field(None, max_length=50, description="x86_64, arm64, etc.")
    agent_version: str = Field(..., max_length=20, description="CTI agent version")
    metadata: Optional[Dict[str, Any]] = Field(None, description="Additional metadata (CPU, RAM, etc.)")
    group_name: Optional[str] = Field(None, max_length=100, description="Agent group/environment")
    tags: Optional[Dict[str, Any]] = Field(None, description="Custom tags")
    tenant_id: Optional[str] = Field(None, description="Tenant UUID (preferred) or ID")
    token: Optional[str] = Field(None, description="Registration Token (JWT)")

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "hostname": "WORKSTATION-01",
                "ip_address": "192.168.1.100",
                "os_type": "windows",
                "os_version": "Windows 10 Pro 22H2",
                "platform": "x86_64",
                "agent_version": "1.0.0",
                "group_name": "production",
                "metadata": {
                    "cpu_cores": 8,
                    "total_memory_gb": 16,
                    "total_disk_gb": 512
                }
            }
        }
    )


class AgentRegistrationResponse(BaseModel):
    """Response after successful agent registration"""
    agent_id: UUID = Field(..., description="Unique agent identifier")
    api_token: str = Field(..., description="JWT token for authenticated API calls")
    server_config: Dict[str, Any] = Field(default_factory=dict, description="Server configuration")
    
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "agent_id": "550e8400-e29b-41d4-a716-446655440000",
                "api_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
                "server_config": {
                    "heartbeat_interval_seconds": 60,
                    "inventory_interval_hours": 6,
                    "collect_software": True,
                    "collect_hardware": True
                }
            }
        }
    )


# ============================================================================
# Heartbeat
# ============================================================================

class AgentHeartbeatRequest(BaseModel):
    """Periodic heartbeat from agent"""
    agent_id: UUID = Field(..., description="Agent identifier")
    status: str = Field("healthy", max_length=20, description="healthy, degraded, error")
    cpu_percent: Optional[float] = Field(None, ge=0, le=100, description="CPU usage percentage")
    memory_percent: Optional[float] = Field(None, ge=0, le=100, description="Memory usage percentage")
    disk_percent: Optional[float] = Field(None, ge=0, le=100, description="Disk usage percentage")
    metrics: Optional[Dict[str, Any]] = Field(None, description="Additional metrics")

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "agent_id": "550e8400-e29b-41d4-a716-446655440000",
                "status": "healthy",
                "cpu_percent": 35.2,
                "memory_percent": 68.5,
                "disk_percent": 42.1,
                "metrics": {
                    "network_in_mbps": 10.5,
                    "network_out_mbps": 2.3
                }
            }
        }
    )


class AgentHeartbeatResponse(BaseModel):
    """Response to heartbeat"""
    received: bool = True
    server_time: datetime = Field(default_factory=datetime.utcnow)
    commands: List[Dict[str, Any]] = Field(default_factory=list, description="Pending commands for agent")


# ============================================================================
# Inventory
# ============================================================================

class SoftwareItem(BaseModel):
    """Single software/application entry"""
    name: str
    version: Optional[str] = None
    vendor: Optional[str] = None
    install_date: Optional[str] = None
    install_location: Optional[str] = None


class HardwareInfo(BaseModel):
    """Hardware information"""
    cpu_model: Optional[str] = None
    cpu_cores: Optional[int] = None
    total_memory_gb: Optional[float] = None
    disks: Optional[List[Dict[str, Any]]] = None
    network_interfaces: Optional[List[Dict[str, Any]]] = None


class AgentInventoryRequest(BaseModel):
    """Agent submits collected inventory"""
    agent_id: UUID = Field(..., description="Agent identifier")
    inventory_type: str = Field(..., max_length=50, description="software, hardware, network, vulnerabilities")
    data: Dict[str, Any] = Field(..., description="Inventory payload")

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "agent_id": "550e8400-e29b-41d4-a716-446655440000",
                "inventory_type": "software",
                "data": {
                    "software_list": [
                        {
                            "name": "Google Chrome",
                            "version": "120.0.6099.130",
                            "vendor": "Google LLC",
                            "install_date": "2024-01-15"
                        }
                    ]
                }
            }
        }
    )


class AgentInventoryResponse(BaseModel):
    """Response after inventory submission"""
    received: bool = True
    inventory_id: int
    auto_created_assets: Optional[List[int]] = Field(None, description="Asset IDs auto-created from inventory")


# ============================================================================
# Agent List & Details (Admin UI)
# ============================================================================

class AgentListItem(BaseModel):
    """Agent list item for admin UI"""
    id: int
    agent_id: UUID
    hostname: str
    ip_address: Optional[Union[str, IPv4Address, IPv6Address]] = None
    os_type: Optional[str] = None
    os_version: Optional[str] = None
    platform: Optional[str] = None
    agent_version: Optional[str] = None
    status: str
    last_seen: Optional[datetime] = None
    group_name: Optional[str] = None
    registered_at: datetime
    
    model_config = ConfigDict(from_attributes=True)


class AgentDetail(BaseModel):
    """Detailed agent information"""
    id: int
    agent_id: UUID
    hostname: str
    ip_address: Optional[Union[str, IPv4Address, IPv6Address]] = None
    os_type: Optional[str] = None
    os_version: Optional[str] = None
    platform: Optional[str] = None
    agent_version: Optional[str] = None
    status: str
    last_seen: Optional[datetime] = None
    group_name: Optional[str] = None
    tags: Optional[Dict[str, Any]] = None
    metadata: Optional[Dict[str, Any]] = None
    registered_at: datetime
    updated_at: datetime
    
    # Recent metrics
    recent_heartbeats: Optional[List[Dict[str, Any]]] = None
    recent_inventory: Optional[List[Dict[str, Any]]] = None
    
    model_config = ConfigDict(from_attributes=True)


# ============================================================================
# Registration Key Management
# ============================================================================

class RegistrationKeyRequest(BaseModel):
    """Request to create a new registration key"""
    description: Optional[str] = Field(None, description="Description of this key")
    expires_hours: int = Field(24, ge=1, le=8760, description="Expiration in hours (default 24)")
    max_uses: Optional[int] = Field(None, ge=1, description="Maximum uses (None = unlimited)")
    group_name: Optional[str] = Field(None, description="Auto-assign agents to this group")


class RegistrationKeyResponse(BaseModel):
    """Registration key details"""
    registration_key: str
    created_at: datetime
    expires_at: datetime
    max_uses: Optional[int] = None
    current_uses: int = 0
