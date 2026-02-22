"""create_agent_tables

Revision ID: 95f7b2ea2ab4
Revises: e9994c851727
Create Date: 2026-01-29 05:59:19.258785

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = '95f7b2ea2ab4'
down_revision: Union[str, None] = 'e9994c851727'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Create agents table
    op.create_table(
        'agents',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('agent_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('hostname', sa.String(length=255), nullable=False),
        sa.Column('ip_address', postgresql.INET(), nullable=True),
        sa.Column('os_type', sa.String(length=50), nullable=True),
        sa.Column('os_version', sa.String(length=100), nullable=True),
        sa.Column('platform', sa.String(length=50), nullable=True),
        sa.Column('agent_version', sa.String(length=20), nullable=True),
        
        # Status
        sa.Column('status', sa.String(length=20), server_default='pending', nullable=False),
        sa.Column('last_seen', sa.TIMESTAMP(), nullable=True),
        
        # Security
        sa.Column('registration_key', sa.String(length=255), nullable=True),
        sa.Column('api_token', sa.Text(), nullable=True),
        
        # Organization
        sa.Column('tenant_id', sa.Integer(), nullable=False),
        sa.Column('group_name', sa.String(length=100), nullable=True),
        sa.Column('tags', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        
        # Timestamps
        sa.Column('registered_at', sa.TIMESTAMP(), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.TIMESTAMP(), server_default=sa.text('now()'), nullable=False),
        
        # Metadata
        sa.Column('metadata', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('agent_id'),
        sa.ForeignKeyConstraint(['tenant_id'], ['tenants.id'], ondelete='RESTRICT')
    )
    
    # Create indexes for agents
    op.create_index('idx_agents_status', 'agents', ['status', 'last_seen'])
    op.create_index('idx_agents_tenant', 'agents', ['tenant_id'])
    op.create_index('idx_agents_agent_id', 'agents', ['agent_id'])
    
    # Create agent_heartbeats table
    op.create_table(
        'agent_heartbeats',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('agent_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('timestamp', sa.TIMESTAMP(), server_default=sa.text('now()'), nullable=False),
        sa.Column('status', sa.String(length=20), nullable=True),
        sa.Column('cpu_percent', sa.Float(), nullable=True),
        sa.Column('memory_percent', sa.Float(), nullable=True),
        sa.Column('disk_percent', sa.Float(), nullable=True),
        sa.Column('metrics', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        
        sa.PrimaryKeyConstraint('id'),
        sa.ForeignKeyConstraint(['agent_id'], ['agents.agent_id'], ondelete='CASCADE')
    )
    
    # Create indexes for heartbeats  
    op.create_index('idx_heartbeats_agent', 'agent_heartbeats', ['agent_id', sa.text('timestamp DESC')])
    
    # Create agent_inventory table
    op.create_table(
        'agent_inventory',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('agent_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('collected_at', sa.TIMESTAMP(), server_default=sa.text('now()'), nullable=False),
        sa.Column('inventory_type', sa.String(length=50), nullable=False),
        sa.Column('data', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        
        sa.PrimaryKeyConstraint('id'),
        sa.ForeignKeyConstraint(['agent_id'], ['agents.agent_id'], ondelete='CASCADE')
    )
    
    # Create indexes for inventory
    op.create_index('idx_inventory_agent', 'agent_inventory', ['agent_id', sa.text('collected_at DESC')])
    op.create_index('idx_inventory_type', 'agent_inventory', ['inventory_type'])


def downgrade() -> None:
    """Downgrade schema."""
    # Drop indexes first
    op.drop_index('idx_inventory_type', 'agent_inventory')
    op.drop_index('idx_inventory_agent', 'agent_inventory')
    op.drop_index('idx_heartbeats_agent', 'agent_heartbeats')
    op.drop_index('idx_agents_agent_id', 'agents')
    op.drop_index('idx_agents_tenant', 'agents')
    op.drop_index('idx_agents_status', 'agents')
    
    # Drop tables
    op.drop_table('agent_inventory')
    op.drop_table('agent_heartbeats')
    op.drop_table('agents')
