from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time


def _b64encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64decode(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=64)
    return "scrypt$16384$8$1${}${}".format(_b64encode(salt), _b64encode(derived))


def verify_password(password: str, encoded: str) -> bool:
    try:
        algorithm, n, r, p, salt_text, hash_text = encoded.split("$", 5)
        if algorithm != "scrypt":
            return False
        salt, expected = _b64decode(salt_text), _b64decode(hash_text)
        actual = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=int(n), r=int(r), p=int(p), dklen=len(expected))
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError, UnicodeError):
        return False


def create_token(user, config, now: int | None = None, *, purpose: str = "access", ttl_seconds: int | None = None) -> str:
    timestamp = int(now if now is not None else time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": user["id"],
        "role": user["role"],
        "iss": config.jwt_issuer,
        "aud": config.jwt_audience,
        "iat": timestamp,
        "exp": timestamp + config.jwt_ttl_seconds,
        "purpose": purpose,
    }
    if ttl_seconds is not None:
        payload["exp"] = timestamp + ttl_seconds
    signing_input = f"{_b64encode(json.dumps(header, separators=(',', ':')).encode())}.{_b64encode(json.dumps(payload, separators=(',', ':')).encode())}"
    signature = hmac.new(config.jwt_secret.encode(), signing_input.encode(), hashlib.sha256).digest()
    return f"{signing_input}.{_b64encode(signature)}"


def verify_token(token: str, config, now: int | None = None, *, purpose: str = "access") -> dict:
    try:
        head, payload, signature = token.split(".")
        expected = hmac.new(config.jwt_secret.encode(), f"{head}.{payload}".encode(), hashlib.sha256).digest()
        if not hmac.compare_digest(expected, _b64decode(signature)):
            raise ValueError("signature")
        header_data = json.loads(_b64decode(head))
        claims = json.loads(_b64decode(payload))
        timestamp = int(now if now is not None else time.time())
        if header_data.get("alg") != "HS256" or header_data.get("typ") != "JWT":
            raise ValueError("algorithm")
        if claims.get("iss") != config.jwt_issuer or claims.get("aud") != config.jwt_audience:
            raise ValueError("issuer/audience")
        if claims.get("purpose", "access") != purpose:
            raise ValueError("purpose")
        if not isinstance(claims.get("exp"), int) or claims["exp"] <= timestamp:
            raise ValueError("expired")
        if not isinstance(claims.get("sub"), str) or not isinstance(claims.get("role"), str):
            raise ValueError("subject")
        return claims
    except (ValueError, KeyError, json.JSONDecodeError, UnicodeError) as error:
        raise ValueError("Invalid or expired access token") from error
