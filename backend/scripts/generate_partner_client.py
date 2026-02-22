import argparse
import hashlib
import json
import secrets
import sys
from typing import List


def parse_tenant_ids(raw: str) -> List[int]:
    out: List[int] = []
    for part in (raw or "").split(","):
        item = part.strip()
        if not item:
            continue
        try:
            value = int(item)
            if value < 0:
                raise ValueError()
            out.append(value)
        except Exception:
            raise ValueError(f"Invalid tenant id: {item}")
    return sorted(set(out))


def parse_scopes(raw: str) -> List[str]:
    supported = {"cve:read", "asset:read", "report:read"}
    scopes = [s.strip() for s in (raw or "").replace(",", " ").split() if s.strip()]
    if not scopes:
        raise ValueError("At least one scope is required")
    for scope in scopes:
        if scope not in supported:
            raise ValueError(f"Unsupported scope: {scope}")
    return sorted(set(scopes))


def secret_sha256_hex(secret: str) -> str:
    return hashlib.sha256(secret.encode("utf-8")).hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Generate secure partner API client config snippet (client_secret + sha256 + JSON)"
    )
    parser.add_argument("--client-id", required=True, help="Partner client ID, e.g. team-alpha")
    parser.add_argument(
        "--scopes",
        default="cve:read asset:read report:read",
        help="Scopes separated by comma or space",
    )
    parser.add_argument(
        "--tenant-ids",
        default="",
        help="Tenant IDs separated by comma, e.g. 12,16",
    )
    parser.add_argument(
        "--client-secret",
        default="",
        help="Optional explicit client secret (if omitted, auto-generated)",
    )
    parser.add_argument(
        "--secret-bytes",
        type=int,
        default=48,
        help="Secret random bytes length when auto-generating",
    )
    args = parser.parse_args()

    client_id = str(args.client_id or "").strip()
    if not client_id:
        print("ERROR: --client-id is required", file=sys.stderr)
        return 1

    try:
        scopes = parse_scopes(args.scopes)
        tenant_ids = parse_tenant_ids(args.tenant_ids)
    except ValueError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    if args.client_secret:
        client_secret = str(args.client_secret)
    else:
        size = max(16, int(args.secret_bytes))
        client_secret = secrets.token_urlsafe(size)

    entry = {
        "client_id": client_id,
        "client_secret_sha256": secret_sha256_hex(client_secret),
        "scopes": scopes,
        "tenant_ids": tenant_ids,
        "active": True,
    }

    clients_json = json.dumps([entry], separators=(",", ":"), ensure_ascii=False)

    print("=== Partner Client Generated ===")
    print(f"client_id: {client_id}")
    print(f"client_secret: {client_secret}")
    print(f"client_secret_sha256: {entry['client_secret_sha256']}")
    print(f"scopes: {' '.join(scopes)}")
    print(f"tenant_ids: {tenant_ids}")
    print()
    print(".env snippet:")
    print(f"PARTNER_API_CLIENTS_JSON='{clients_json}'")
    print()
    print("Keep the client_secret in your secure vault; do not store it in git.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
