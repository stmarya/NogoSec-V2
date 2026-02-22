# backend/app/models/agent.py
from sqlalchemy import (
    Column, Integer, String, Text, Boolean, TIMESTAMP, ForeignKey, Float
)
from sqlalchemy.dialects.postgresql import UUID, INET, JSONB
from sqlalchemy.orm import relationship
from sqlalchemy.sql import text
from app.database import Base

class Agent(Base):
    __tablename__ = "agents"

    id = Column(Integer, primary_key=True)
    agent_id = Column(UUID(as_uuid=True), unique=True, nullable=False)
    hostname = Column(String(255), nullable=False)
    ip_address = Column(INET)
    os_type = Column(String(50))
    os_version = Column(String(100))
    platform = Column(String(50))
    agent_version = Column(String(20))
    
    # Status
    status = Column(String(20), server_default='pending', nullable=False)
    last_seen = Column(TIMESTAMP)
    
    # Security
    registration_key = Column(String(255))
    api_token = Column(Text)
    
    # Organization
    tenant_id = Column(Integer, ForeignKey("tenants.id", ondelete="RESTRICT"), nullable=False)
    group_name = Column(String(100))
    tags = Column(JSONB)
    
    # Timestamps
    registered_at = Column(TIMESTAMP, server_default=text("now()"), nullable=False)
    updated_at = Column(TIMESTAMP, server_default=text("now()"), nullable=False)
    
    # Metadata
    metadata_ = Column("metadata", JSONB) # 'metadata' is reserved in SQLAlchemy Base

    # Relationships
    heartbeats = relationship("AgentHeartbeat", back_populates="agent", cascade="all, delete-orphan")
    inventory = relationship("AgentInventory", back_populates="agent", cascade="all, delete-orphan")


class AgentHeartbeat(Base):
    __tablename__ = "agent_heartbeats"

    id = Column(Integer, primary_key=True)
    agent_id = Column(UUID(as_uuid=True), ForeignKey("agents.agent_id", ondelete="CASCADE"), nullable=False)
    timestamp = Column(TIMESTAMP, server_default=text("now()"), nullable=False)
    
    status = Column(String(20))
    cpu_percent = Column(Float)
    memory_percent = Column(Float)
    disk_percent = Column(Float)
    metrics = Column(JSONB)

    # Relationships
    agent = relationship("Agent", back_populates="heartbeats")


class AgentInventory(Base):
    __tablename__ = "agent_inventory"

    id = Column(Integer, primary_key=True)
    agent_id = Column(UUID(as_uuid=True), ForeignKey("agents.agent_id", ondelete="CASCADE"), nullable=False)
    collected_at = Column(TIMESTAMP, server_default=text("now()"), nullable=False)
    
    inventory_type = Column(String(50), nullable=False) # software, hardware, etc.
    data = Column(JSONB, nullable=False)

    # Relationships
    agent = relationship("Agent", back_populates="inventory")


class AgentSoftware(Base):
    __tablename__ = "agent_software"

    id = Column(Integer, primary_key=True)
    agent_id = Column(UUID(as_uuid=True), ForeignKey("agents.agent_id", ondelete="CASCADE"), nullable=False, index=True)
    collected_at = Column(TIMESTAMP, server_default=text("now()"), nullable=False)
    
    name = Column(String(255), nullable=False, index=True)
    version = Column(String(255))
    vendor = Column(String(255), index=True)

    # Relationships
    agent = relationship("Agent")


class AgentNetwork(Base):
    __tablename__ = "agent_network"

    id = Column(Integer, primary_key=True)
    agent_id = Column(UUID(as_uuid=True), ForeignKey("agents.agent_id", ondelete="CASCADE"), nullable=False, index=True)
    collected_at = Column(TIMESTAMP, server_default=text("now()"), nullable=False)
    
    interface = Column(String(255))
    ip_address = Column(String(255))
    mac_address = Column(String(255))
    family = Column(String(50))

    # Relationships
    agent = relationship("Agent")



class AgentCommand(Base):
    """Queue for commands to be sent to agents."""
    __tablename__ = "agent_commands"

    id = Column(Integer, primary_key=True)
    agent_id = Column(UUID(as_uuid=True), ForeignKey("agents.agent_id", ondelete="CASCADE"), nullable=False)
    command_type = Column(String(50), nullable=False)  # restart, refresh_inventory, update, etc.
    parameters = Column(JSONB)  # Optional parameters for the command
    
    status = Column(String(20), server_default='pending', nullable=False)  # pending, sent, completed, failed
    created_at = Column(TIMESTAMP, server_default=text("now()"), nullable=False)
    sent_at = Column(TIMESTAMP)
    completed_at = Column(TIMESTAMP)
    error_message = Column(Text)

