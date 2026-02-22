# app/crypto.py
from cryptography.fernet import Fernet, InvalidToken
import os

FERNET_KEY = os.environ["FERNET_KEY"]  # generate sekali
fernet = Fernet(FERNET_KEY.encode() if isinstance(FERNET_KEY, str) else FERNET_KEY)

def enc(s: str | None) -> bytes | None:
    if not s: return None
    return fernet.encrypt(s.encode())

def dec(b: bytes | None) -> str | None:
    if not b: return None
    try: return fernet.decrypt(b).decode()
    except InvalidToken: return None
