"""Servicio de autenticación con roles (Admin Ecopetrol / Bodega Red Econova)."""
from __future__ import annotations

import base64
from datetime import datetime, timezone
import hashlib
import hmac
import os
import secrets
import sqlite3
from typing import Any

_AUTH_SECRET = os.environ.get("AUTH_SECRET", "repuestos-a-tiempo-ecopetrol-econova-2026")

USERS_DB: dict[str, dict[str, str]] = {
    "admin": {
        "password": "12345678",
        "username": "admin",
        "role": "admin",
        "display_name": "Planificador MRO · Ecopetrol",
        "theme": "ecopetrol",
    },
    "usuario": {
        "password": "12345678",
        "username": "usuario",
        "role": "warehouse",
        "display_name": "Encargado de Bodega · Red Econova",
        "theme": "econova",
    },
}


def _profile_for_user(user: dict[str, str]) -> dict[str, str]:
    return {
        "username": user["username"],
        "role": user["role"],
        "display_name": user["display_name"],
        "theme": user["theme"],
    }


def _sign_token(username: str) -> str:
    payload_raw = f"{username}|{secrets.token_urlsafe(18)}".encode("utf-8")
    payload_b64 = base64.urlsafe_b64encode(payload_raw).decode("ascii").rstrip("=")
    sig = hmac.new(
        _AUTH_SECRET.encode("utf-8"), payload_b64.encode("ascii"), hashlib.sha256
    ).hexdigest()[:32]
    return f"{payload_b64}.{sig}"


def _verify_signed_token(token: str) -> str | None:
    parts = token.strip().split(".")
    if len(parts) != 2:
        return None
    payload_b64, sig = parts
    if not payload_b64 or not sig:
        return None
    expected_sig = hmac.new(
        _AUTH_SECRET.encode("utf-8"), payload_b64.encode("ascii"), hashlib.sha256
    ).hexdigest()[:32]
    if not hmac.compare_digest(sig, expected_sig):
        return None
    padded = payload_b64 + "=" * (-len(payload_b64) % 4)
    try:
        decoded = base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8")
    except Exception:
        return None
    username = decoded.split("|", 1)[0]
    if username in USERS_DB:
        return username
    return None


def ensure_sessions_table(conn: sqlite3.Connection) -> None:
    if getattr(conn, "is_postgres", False):
        from app.db_pg import is_schema_initialized

        if is_schema_initialized():
            return
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS sessions (
            token TEXT PRIMARY KEY,
            username TEXT NOT NULL,
            role TEXT NOT NULL,
            display_name TEXT NOT NULL,
            theme TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS revoked_tokens (
            token TEXT PRIMARY KEY,
            revoked_at TEXT NOT NULL
        );
        """
    )
    conn.commit()


def authenticate_user(
    conn: sqlite3.Connection, username: str, password: str
) -> dict[str, Any] | None:
    ensure_sessions_table(conn)
    clean_user = (username or "").strip().lower()
    user = USERS_DB.get(clean_user)
    if not user or password != user["password"]:
        return None

    token = _sign_token(user["username"])
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    with conn:
        conn.execute(
            """
            INSERT INTO sessions (token, username, role, display_name, theme, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                token,
                user["username"],
                user["role"],
                user["display_name"],
                user["theme"],
                now_iso,
            ),
        )
    return {
        "token": token,
        **_profile_for_user(user),
    }


def get_user_by_token(conn: sqlite3.Connection, token: str | None) -> dict[str, Any] | None:
    if not token:
        return None
    clean = token.strip()
    if not clean:
        return None
    ensure_sessions_table(conn)
    revoked = conn.execute(
        "SELECT 1 FROM revoked_tokens WHERE token = ?",
        (clean,),
    ).fetchone()
    if revoked:
        return None
    row = conn.execute(
        "SELECT username, role, display_name, theme FROM sessions WHERE token = ?",
        (clean,),
    ).fetchone()
    if row:
        return {
            "username": str(row["username"]),
            "role": str(row["role"]),
            "display_name": str(row["display_name"]),
            "theme": str(row["theme"]),
        }
    signed_user = _verify_signed_token(clean)
    if signed_user:
        return _profile_for_user(USERS_DB[signed_user])
    return None


def revoke_token(conn: sqlite3.Connection, token: str | None) -> bool:
    if not token:
        return False
    clean = token.strip()
    if not clean:
        return False
    ensure_sessions_table(conn)
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    with conn:
        cur = conn.execute("DELETE FROM sessions WHERE token = ?", (clean,))
        conn.execute(
            "INSERT OR IGNORE INTO revoked_tokens (token, revoked_at) VALUES (?, ?)",
            (clean, now_iso),
        )
    return cur.rowcount > 0 or (_verify_signed_token(clean) is not None)


def extract_token_from_headers(
    authorization: str | None, x_session_token: str | None
) -> str | None:
    if x_session_token and x_session_token.strip():
        return x_session_token.strip()
    if authorization:
        parts = authorization.strip().split(None, 1)
        if len(parts) == 2 and parts[0].lower() == "bearer" and parts[1].strip():
            return parts[1].strip()
    return None
