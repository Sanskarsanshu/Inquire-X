import hmac
import threading
import time
from collections import deque
from typing import Deque, Dict

from fastapi import Header, HTTPException, Request, status

from app.config import get_settings

_RATE_LOCK = threading.Lock()
_RATE_BUCKETS: Dict[str, Deque[float]] = {}


def _prune_rate_buckets(now: float, max_clients: int) -> None:
    cutoff = now - 60.0
    stale_keys = [
        ip for ip, dq in _RATE_BUCKETS.items() if not dq or dq[-1] < cutoff
    ]
    for k in stale_keys:
        _RATE_BUCKETS.pop(k, None)
    # Hard cap to prevent unbounded memory growth under IP-spoofing floods
    if len(_RATE_BUCKETS) > max_clients:
        overflow = len(_RATE_BUCKETS) - max_clients
        for k in list(_RATE_BUCKETS.keys())[:overflow]:
            _RATE_BUCKETS.pop(k, None)


def verify_internal_auth(
    request: Request,
    authorization: str | None = Header(default=None),
    x_api_key: str | None = Header(default=None, alias="X-API-Key"),
) -> None:
    """
    Enforces service-to-service authentication + bounded sliding-window rate limiting.
    Fails CLOSED in production (or when REQUIRE_AUTH=true) if EMBEDDING_SERVICE_API_KEY is unset.
    """
    settings = get_settings()
    expected = settings.embedding_service_api_key.strip()
    must_authenticate = (
        settings.require_auth
        or settings.environment.strip().lower() == "production"
        or bool(expected)
    )

    if must_authenticate:
        if not expected:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail={
                    "code": "SERVICE_AUTH_MISCONFIGURED",
                    "message": "Embedding service authentication key is not configured.",
                },
            )

        provided = ""
        if authorization and authorization.lower().startswith("bearer "):
            provided = authorization[7:].strip()
        elif x_api_key:
            provided = x_api_key.strip()

        if not provided or not hmac.compare_digest(provided, expected):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={
                    "code": "INVALID_SERVICE_CREDENTIALS",
                    "message": "Invalid or missing internal service authentication token.",
                },
            )

    # Bounded per-client sliding-window rate limiter
    client_ip = request.client.host if request.client else "internal"
    now = time.monotonic()
    cutoff = now - 60.0
    with _RATE_LOCK:
        if len(_RATE_BUCKETS) > settings.rate_limit_max_clients:
            _prune_rate_buckets(now, settings.rate_limit_max_clients)
        bucket = _RATE_BUCKETS.setdefault(client_ip, deque())
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= settings.rate_limit_per_minute:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail={
                    "code": "RATE_LIMIT_EXCEEDED",
                    "message": "Embedding service rate limit exceeded. Retry shortly.",
                },
            )
        bucket.append(now)
