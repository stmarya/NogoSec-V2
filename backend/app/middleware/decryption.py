import json
import logging
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.encryption import decrypt_jwe

logger = logging.getLogger(__name__)

class DecryptionMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        # Only check encryption for methods with body
        if request.method not in ("POST", "PUT", "PATCH", "DELETE"):
            return await call_next(request)
        
        # Check Content-Type (optional, but good practice to use specific type)
        # We'll allow standard application/json too if the body structure matches, 
        # but ideally we use application/jose+json
        # content_type = request.headers.get("content-type", "")
        # if "application/jose" not in content_type and "application/json" not in content_type:
        #    return await call_next(request)

        # We must read the body to check it
        try:
            body_bytes = await request.body()
            if not body_bytes:
                return await call_next(request)
                
            # Heuristic: Check if it looks like JWE (roughly) or if we decide ALL requests are encrypted?
            # The plan was "Global".
            # If we enforce global, we assume it's encrypted.
            # However, for backward compatibility or mixed mode, we should try-decrypt or check format.
            # JWE Compact Serialization has 5 parts separated by dots.
            body_str = body_bytes.decode("utf-8")
            
            is_encrypted = False
            # Simple check for Compact Serialization (xxxxx.yyyyy.zzzzz.aaaaa.bbbbb)
            if body_str.count(".") == 4:
                is_encrypted = True
            elif body_str.strip().startswith('{') and '"enc":' in body_str:
                 # Flattened JSON Serialization or our Wrapper { "enc": "..." }
                 try:
                     wrapper = json.loads(body_str)
                     if "enc" in wrapper and isinstance(wrapper["enc"], str):
                         body_str = wrapper["enc"]
                         is_encrypted = True
                 except:
                     pass

            if is_encrypted:
                try:
                    decrypted_payload = decrypt_jwe(body_str)
                    # Replace body with decrypted bytes
                    new_body = json.dumps(decrypted_payload).encode("utf-8")
                    
                    # Updates request._body for internal usage
                    # Note: We must also update receive() if we want full compat, 
                    # but manipulating request._body matches Starlette behavior for .body() calls.
                    # We might need to adjust Content-Length header?
                    # FastAPI/Starlette ignores Content-Length mismatch mostly, but let's be safe inside app.
                    
                    # Inject new body
                    # We have to hack the request scope or use a wrapper?
                    # BaseHTTPMiddleware `dispatch` passes a `request` object but `call_next` uses the original scope.
                    # So modifying `request` here doesn't affect `call_next`.
                    # We MUST use the Pure ASGI Middleware approach for modifying body effectively.
                    pass 
                except Exception as e:
                    logger.warning(f"Decryption failed for request: {e}")
                    # Decide: Reject or pass-through?
                    # If we expect encryption, we might want to reject. 
                    # But if we support mixed, maybe pass-through if it wasn't JWE.
                    # If it looked like JWE but failed, we should probably error.
                    # For now, let's log and pass original (maybe it wasn't encrypted).
                    pass
            
            # Re-implementation using proper ASGI wrapper below because BaseHTTPMiddleware is limited for body modification.
            
        except Exception:
            pass

        return await call_next(request)

# Better ASGI Middleware for Body Replacement
class RequestDecryptionMiddleware:
    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        if scope["type"] != "http" or scope["method"] not in ("POST", "PUT", "PATCH", "DELETE"):
            await self.app(scope, receive, send)
            return

        # 1. Read the entire body
        body = b""
        try:
            # We must consume the body to check it.
            # We'll buffer it all in memory (be careful with huge files, but for API JSON it's fine)
            more_body = True
            while more_body:
                message = await receive()
                chunk = message.get("body", b"")
                body += chunk
                more_body = message.get("more_body", False)
            
            # 2. Attempt Decryption
            decrypted_body = body
            try:
                body_str = body.decode("utf-8")
                # Check for { "enc": "..." } wrapper
                if body_str.strip().startswith("{") and '"enc":' in body_str:
                    wrapper = json.loads(body_str)
                    if "enc" in wrapper:
                        # Decrypt
                        decrypted_data = decrypt_jwe(wrapper["enc"])
                        # If it returns a dict/list, dump it back to JSON
                        if isinstance(decrypted_data, (dict, list)):
                            decrypted_body = json.dumps(decrypted_data).encode("utf-8")
                        elif isinstance(decrypted_data, str):
                             decrypted_body = decrypted_data.encode("utf-8")
                        else:
                             # Should not happen if decrypt_jwe returns correct types
                             decrypted_body = str(decrypted_data).encode("utf-8")
                             
                        logger.debug("Request body decrypted successfully")
            except Exception:
                # Not encrypted or failed, pass through original body
                pass
            
            # 3. Create new receive callable for the app to read the (potentially decrypted) body
            # We need to simulate the ASGI receive stream
            
            # We'll use a simple iterator/state approach
            # The app might call receive() multiple times.
            # We send the whole body in one go (or chunk it if we wanted, but one go is simpler)
            
            # Use a list to hold the message to send, and pop it when called
            messages = [{"type": "http.request", "body": decrypted_body, "more_body": False}]
            
            async def new_receive():
                if messages:
                    return messages.pop(0)
                # If called again after empty, just hang or return empty? 
                # Starlette typically expects more_body=False to end it.
                # If we already sent more_body=False, we shouldn't be called again usually,
                # but if we are, return disconnect or empty?
                return {"type": "http.disconnect"}

            await self.app(scope, new_receive, send)
            
        except Exception as e:
            logger.error(f"Middleware error: {e}")
            # If we fail, we try to pass control back? or just error out?
            # Likely safest to error out or let the app handle an empty body if we consumed it.
            raise e

