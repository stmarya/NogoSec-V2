import logging
from typing import Tuple, Dict, Any, Optional
from jwcrypto import jwk, jwe, common
import json

logger = logging.getLogger(__name__)

from pathlib import Path

# Global variable to hold the server's Key Pair (Private + Public)
_SERVER_KEY_PAIR: Optional[jwk.JWK] = None

# Calculate absolute path: app/core/encryption.py -> (parent x3) -> backend/ -> certs/server_key.json
BASE_DIR = Path(__file__).resolve().parent.parent.parent
KEY_FILE_PATH = BASE_DIR / "certs" / "server_key.json"

def get_key_pair() -> jwk.JWK:
    """
    Returns the global server key pair.
    Tries to load from disk first. If missing, generates new and saves it.
    """
    global _SERVER_KEY_PAIR
    if _SERVER_KEY_PAIR is not None:
        return _SERVER_KEY_PAIR

    import os
    if os.path.exists(KEY_FILE_PATH):
        try:
            with open(KEY_FILE_PATH, "r") as f:
                data = f.read()
                _SERVER_KEY_PAIR = jwk.JWK.from_json(data)
                logger.info(f"Loaded existing RSA key pair from {KEY_FILE_PATH}")
                return _SERVER_KEY_PAIR
        except Exception as e:
            logger.warning(f"Failed to load existing key from {KEY_FILE_PATH}: {e}")

    logger.info("Generating new RSA key pair for request decryption...")
    # Generate RSA 2048 key
    _SERVER_KEY_PAIR = jwk.JWK.generate(kty='RSA', size=2048, alg='RSA-OAEP-256')
    
    # Save to disk
    try:
        os.makedirs(os.path.dirname(KEY_FILE_PATH), exist_ok=True)
        with open(KEY_FILE_PATH, "w") as f:
            f.write(_SERVER_KEY_PAIR.export(private_key=True))
        logger.info(f"RSA key pair saved to {KEY_FILE_PATH}")
    except Exception as e:
        logger.warning(f"Failed to save key pair to disk: {e}")

    logger.info("RSA key pair generated successfully.")
    return _SERVER_KEY_PAIR

def get_public_key_pem() -> str:
    """
    Export public key in PEM format.
    """
    kp = get_key_pair()
    return kp.export_to_pem(private_key=False, password=None).decode('utf-8')

def get_public_key_dict() -> Dict[str, Any]:
    """
    Export public key as JWK dict (safe for public distribution).
    """
    kp = get_key_pair()
    return kp.export_public(as_dict=True)

def decrypt_jwe(encrypted_data: str) -> Dict[str, Any]:
    """
    Decrypts a JWE string using the server's private key.
    Expected format: Compact JWE string.
    """
    try:
        kp = get_key_pair()
        jwetoken = jwe.JWE()
        jwetoken.deserialize(encrypted_data, key=kp)
        payload = jwetoken.payload
        return json.loads(payload)
    except Exception as e:
        logger.error(f"Failed to decrypt JWE: {str(e)}")
        raise ValueError("Invalid encrypted payload")

def ensure_keys_loaded():
    """To be called on startup"""
    get_key_pair()
