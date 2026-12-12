"""Sincronización automática de SQLite con Vercel Blob (almacén privado compartido) para serverless."""
from __future__ import annotations

import contextvars
import json
import os
from pathlib import Path
import sqlite3
import sys
import time
from urllib import error as urlerror
from urllib import request as urlrequest

BLOB_PATHNAME = "kronos-repuestos.db"
BLOB_API_URL = "https://vercel.com/api/blob"
BLOB_API_VERSION = "13"
_LAST_ETAG: str = ""
_LAST_PULL_TS: float = 0.0
_LAST_BLOB_MISSING: bool = False
_REQUEST_PULLED: contextvars.ContextVar[bool] = contextvars.ContextVar(
    "_kronos_blob_pulled_in_request", default=False
)


def begin_request_sync_scope() -> contextvars.Token[bool]:
    """Inicia un alcance por petición HTTP para sincronizar una sola vez por request."""
    return _REQUEST_PULLED.set(False)


def end_request_sync_scope(token: contextvars.Token[bool]) -> None:
    """Restaura el alcance de sincronización al finalizar la petición HTTP."""
    _REQUEST_PULLED.reset(token)


def last_pull_confirmed_missing() -> bool:
    """Indica si la última consulta a Blob confirmó HTTP 404 (aún no existe DB en Blob)."""
    return _LAST_BLOB_MISSING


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
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return False
    # Si hay PostgreSQL remoto configurado (Neon/Vercel Postgres), no se sincroniza archivo SQLite por Blob
    for var in ("DATABASE_URL", "POSTGRES_URL"):
        val = os.environ.get(var, "").strip()
        if val.startswith(("postgres://", "postgresql://")):
            return False
    return bool(
        _blob_token()
        and (
            os.environ.get("VERCEL")
            or os.environ.get("VERCEL_ENV")
            or os.environ.get("ENABLE_BLOB_SYNC")
        )
    )


def pull_db_from_blob(db_path: Path, force: bool = False) -> bool:
    """Descarga la BD compartida desde Vercel Blob si cambió (vía ETag). Retorna True si actualizó."""
    global _LAST_ETAG, _LAST_PULL_TS, _LAST_BLOB_MISSING
    if not is_blob_sync_enabled():
        return False
    if not force and db_path.exists() and _REQUEST_PULLED.get():
        return False

    token = _blob_token()
    blob_url = _private_blob_url(token)
    if not blob_url:
        return False

    fetch_url = f"{blob_url}?cache=0"
    headers = {
        "Authorization": f"Bearer {token}",
    }
    if _LAST_ETAG and db_path.exists() and not force:
        headers["If-None-Match"] = _LAST_ETAG

    req = urlrequest.Request(fetch_url, headers=headers, method="GET")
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
                _LAST_BLOB_MISSING = False
                _REQUEST_PULLED.set(True)
                return True
    except urlerror.HTTPError as exc:
        if exc.code == 304:
            _LAST_PULL_TS = time.monotonic()
            _LAST_BLOB_MISSING = False
            _REQUEST_PULLED.set(True)
            return False
        if exc.code == 404:
            _LAST_PULL_TS = time.monotonic()
            _LAST_BLOB_MISSING = True
            _REQUEST_PULLED.set(True)
            return False
        err_body = ""
        try:
            err_body = exc.read().decode("utf-8", errors="replace")[:300]
        except Exception:
            pass
        print(f"[blob_sync] pull HTTPError {exc.code}: {exc.reason} {err_body}", file=sys.stderr)
        _LAST_BLOB_MISSING = False
        return False
    except Exception as exc:
        print(f"[blob_sync] pull error: {exc}", file=sys.stderr)
        _LAST_BLOB_MISSING = False
        return False
    return False


def push_db_to_blob(db_path: Path) -> bool:
    """Crea una copia consistente de SQLite y la sube al almacén privado de Vercel Blob."""
    global _LAST_ETAG, _LAST_PULL_TS, _LAST_BLOB_MISSING
    if not is_blob_sync_enabled() or not db_path.exists():
        return False

    token = _blob_token()
    store_id = _store_id_from_token(token)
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
    except Exception as exc:
        print(f"[blob_sync] backup error: {exc}", file=sys.stderr)
        return False
    finally:
        if tmp_backup.exists():
            try:
                tmp_backup.unlink()
            except Exception:
                pass

    put_url = f"{BLOB_API_URL}/?pathname={BLOB_PATHNAME}"
    headers = {
        "Authorization": f"Bearer {token}",
        "x-api-version": BLOB_API_VERSION,
        "x-vercel-blob-access": "private",
        "x-add-random-suffix": "0",
        "x-allow-overwrite": "1",
        "x-content-type": "application/octet-stream",
        "Content-Type": "application/octet-stream",
    }
    if store_id:
        headers["x-vercel-blob-store-id"] = store_id

    for attempt in range(2):
        req = urlrequest.Request(
            put_url,
            data=payload,
            headers=headers,
            method="PUT",
        )
        try:
            with urlrequest.urlopen(req, timeout=12.0) as resp:
                raw_body = resp.read().decode("utf-8", errors="replace").strip()
                etag = str(resp.headers.get("ETag") or "").strip()
                if not etag and raw_body.startswith("{"):
                    try:
                        parsed = json.loads(raw_body)
                        etag = str(parsed.get("etag") or "").strip()
                    except Exception:
                        pass
                _LAST_ETAG = etag
                _LAST_PULL_TS = time.monotonic()
                _LAST_BLOB_MISSING = False
                _REQUEST_PULLED.set(True)
                return True
        except urlerror.HTTPError as exc:
            err_body = ""
            try:
                err_body = exc.read().decode("utf-8", errors="replace")[:300]
            except Exception:
                pass
            print(
                f"[blob_sync] push attempt {attempt + 1} HTTPError {exc.code}: {exc.reason} {err_body}",
                file=sys.stderr,
            )
        except Exception as exc:
            print(
                f"[blob_sync] push attempt {attempt + 1} error: {exc}",
                file=sys.stderr,
            )
    return False
