# app/schemas/asset.py
from pydantic import BaseModel, ConfigDict
from typing import Optional

class AssetCreateSchema(BaseModel):
    client: Optional[str] = None
    category: Optional[str] = None
    name: str
    version: Optional[str] = None
    vendor: Optional[str] = None
    product: Optional[str] = None
    description: Optional[str] = None
    # Add other fields used by frontend if needed, but for now just fix the required ones
    environment: Optional[str] = None
    criticality: Optional[str] = None
    internet_facing: Optional[bool] = None
    owner: Optional[str] = None
    identifiers: Optional[list] = None # Allow identifiers input
    
    # EOL Fields
    eol_status: Optional[str] = None
    eol_date: Optional[str] = None  # Date string
    eol_manual: Optional[bool] = None

    model_config = ConfigDict(from_attributes=True)


