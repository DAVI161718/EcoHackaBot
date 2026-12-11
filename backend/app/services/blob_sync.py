"""Sincronización automática de SQLite con Vercel Blob (almacén privado compartido) para serverless."""
from __future__ import annotations

import os
from pathlib import Path
import sqlite3
import time
from urllib import error as urlerror
from urllib import request as urlrequest

BLOB_PATHNAME = "kronos-repuestos.db"
BLOB_API_URL = "https://blob.vercel-storage.com"
_LAST_ETAG: str = ""
_LAST_PULL_TS: float = 0.0
_PULL_COOLDOWN_SECONDS = 1.0


def _blob_token() -> str:
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return ""
    return os.environ.get("BLOB_READ_WRITE_TOKEN", "").strip()


def _store_id_from_token(token: str) -> str:
    # Formato estándar Vercel Blob: vercel_blob_rw_<storeId>_<secret>
    parts = token.split("_")
    if len(parts) >= 5 and parts[0] == "vercel" and parts[1] == "blob":
        return parts[3]
    return ""


def _private_blob_url(token: str) -> str:
    store_id = _store_id_from_token(token)
    if store_id:
        return f"https://{store_id.lower()}.private.blob.vercel-storage.com/{BLOB_PATHNAME}"
    return ""


def is_blob_sync_enabled() -> bool:
    return bool(_blob_token() and (os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV") or os.environ.get("ENABLE_BLOB_SYNC")))


def pull_db_from_blob(db_path: Path, force: bool = False) -> bool:
    """Descarga la BD compartida desde Vercel Blob si cambió (vía ETag). Retorna True si actualizó."""
    global _LAST_ETAG, _LAST_PULL_TS
    if not is_blob_sync_enabled():
        return False
    now = time.monotonic()
    if not force and db_path.exists() and (now - _LAST_PULL_TS) < _PULL_COOLDOWN_SECONDS:
        return False

    token = _blob_token()
    blob_url = _private_blob_url(token)
    if not blob_url:
        return False

    headers = {
        "Authorization": f"Bearer {token}",
        "x-api-version": "13",
    }
    if _LAST_ETAG and db_path.exists() and not force:
        headers["If-None-Match"] = _LAST_ETAG

    req = urlrequest.Request(blob_url, headers=headers, method="GET")
    try:
        with urlrequest.urlopen(req, timeout=8.0) as resp:
            data = resp.read()
            etag = str(resp.headers.get("ETag") or "").strip()
            if data and len(data) > 4096 and data.startswith(b"SQLite format 3"):
                db_path.parent.mkdir(parents=True, exist_ok=True)
                tmp_path = db_path.with_suffix(".db.dl")
                tmp_path.write_bytes(data)
                os.replace(tmp_path, db_path)
                _LAST_ETAG = etag
                _LAST_PULL_TS = time.monotonic()
                return True
    except urlerror.HTTPError as exc:
        if exc.code == 304:
            _LAST_PULL_TS = time.monotonic()
            return False
        if exc.code == 404:
            _LAST_PULL_TS = time.monotonic()
            return False
    except Exception:
        return False
    return False


def push_db_to_blob(db_path: Path) -> bool:
    """Crea una copia consistente de SQLite y la sube al almacén privado de Vercel Blob."""
    global _LAST_ETAG, _LAST_PULL_TS
    if not is_blob_sync_enabled() or not db_path.exists():
        return False

    token = _blob_token()
    tmp_backup = db_path.with_suffix(".db.up")
    try:
        src = sqlite3.connect(str(db_path))
        dst = sqlite3.connect(str(tmp_backup))
        try:
            src.backup(dst)
        finally:
            dst.close()
            src.close()
        payload = tmp_backup.read_bytes()
    except Exception:
        return False
    finally:
        if tmp_backup.exists():
            try:
                tmp_backup.unlink()
            except Exception:
                pass

    put_url = f"{BLOB_API_URL}/?pathname={BLOB_PATHNAME}"
    req = urlrequest.Request(
        put_url,
        data=payload,
        headers={
            "Authorization": f"Bearer {token}",
            "x-api-version": "13",
            "x-access": "private",
            "x-add-random-suffix": "0",
            "x-allow-overwrite": "1",
            "x-content-type": "application/octet-stream",
            "Content-Type": "application/octet-stream",
        },
        method="PUT",
    )
    try:
        with urlrequest.urlopen(req, timeout=12.0) as resp:
            _LAST_ETAG = str(resp.headers.get("ETag") or "").strip() or _LAST_ETAG
            _LAST_PULL_TS = time.monotonic()
            return True
    except Exception:
        return False
