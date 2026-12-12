"""Adaptador PostgreSQL (Neon / Vercel) compatible con la interfaz SQLite del proyecto."""
from __future__ import annotations

import os
import re
import time
from typing import Any

_AUTO_PK_BY_TABLE: dict[str, str] = {
    "datasets": "id",
    "movements": "id",
    "alerts": "id",
    "asset_dependencies": "dep_id",
    "part_asset_links": "link_id",
    "maintenance_schedules": "sched_id",
    "environmental_open_data": "reg_id",
    "simulation_audit_log": "sim_id",
    "material_correlations": "corr_id",
}

_SCHEMA_INITIALIZED: bool = False
_LAST_PG_LOCK_ID = 948271


class PgRow(dict):
    """Fila compatible tanto con row['col'] como con row[0] y dict(row)."""

    def __init__(self, mapping: dict[str, Any]):
        super().__init__(mapping)
        self._values = list(mapping.values())

    def __getitem__(self, key: str | int) -> Any:
        if isinstance(key, int):
            return self._values[key]
        return super().__getitem__(key)


def get_postgres_dsn() -> str:
    """Retorna el DSN de PostgreSQL si está configurado y no es un test unitario SQLite."""
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return os.environ.get("TEST_POSTGRES_URL", "").strip()
    for var in ("DATABASE_URL", "POSTGRES_URL"):
        val = os.environ.get(var, "").strip()
        if val.startswith(("postgres://", "postgresql://")):
            return val
    return ""


def is_postgres_enabled() -> bool:
    return bool(get_postgres_dsn())


def _replace_qmarks_outside_quotes(sql: str, has_params: bool = True) -> str:
    """Reemplaza ? por %s fuera de literales y escapa % literal cuando hay parámetros."""
    out: list[str] = []
    in_quote = False
    i = 0
    n = len(sql)
    while i < n:
        ch = sql[i]
        if ch == "'":
            out.append(ch)
            if in_quote and i + 1 < n and sql[i + 1] == "'":
                out.append("'")
                i += 2
                continue
            in_quote = not in_quote
        elif ch == "?" and not in_quote:
            out.append("%s")
        elif ch == "%" and has_params:
            out.append("%%")
        else:
            out.append(ch)
        i += 1
    return "".join(out)


def _split_sql_statements(script: str) -> list[str]:
    """Divide un script SQL por ';' respetando literales entre comillas simples."""
    stmts: list[str] = []
    buf: list[str] = []
    in_quote = False
    i = 0
    n = len(script)
    while i < n:
        ch = script[i]
        if ch == "'":
            buf.append(ch)
            if in_quote and i + 1 < n and script[i + 1] == "'":
                buf.append("'")
                i += 2
                continue
            in_quote = not in_quote
        elif ch == ";" and not in_quote:
            stmt = "".join(buf).strip()
            if stmt:
                stmts.append(stmt)
            buf = []
        else:
            buf.append(ch)
        i += 1
    tail = "".join(buf).strip()
    if tail:
        stmts.append(tail)
    return stmts


def translate_sqlite_sql_to_pg(sql: str, has_params: bool = True) -> tuple[str, bool]:
    """Convierte sentencias SQLite habituales del proyecto a SQL PostgreSQL válido.

    Retorna `(sql_pg, expects_returning_id)`.
    """
    raw = sql.strip()
    if not raw:
        return "", False

    pragma_match = re.match(
        r"^PRAGMA\s+table_info\(\s*([A-Za-z0-9_]+)\s*\)\s*;?$",
        raw,
        flags=re.IGNORECASE,
    )
    if pragma_match:
        tbl = pragma_match.group(1).lower()
        return (
            "SELECT column_name AS name FROM information_schema.columns "
            f"WHERE table_schema = 'public' AND table_name = '{tbl}' "
            "ORDER BY ordinal_position",
            False,
        )

    translated = raw
    # DDL translations
    translated = re.sub(
        r"\bINTEGER\s+PRIMARY\s+KEY\s+AUTOINCREMENT\b",
        "SERIAL PRIMARY KEY",
        translated,
        flags=re.IGNORECASE,
    )
    if re.match(r"^(CREATE|ALTER)\s+TABLE\b", translated, flags=re.IGNORECASE):
        translated = re.sub(
            r"\bREAL\b",
            "DOUBLE PRECISION",
            translated,
            flags=re.IGNORECASE,
        )

    # INSERT OR IGNORE -> INSERT ... ON CONFLICT DO NOTHING
    is_insert_or_ignore = bool(
        re.match(r"^INSERT\s+OR\s+IGNORE\s+INTO\b", translated, flags=re.IGNORECASE)
    )
    if is_insert_or_ignore:
        translated = re.sub(
            r"^INSERT\s+OR\s+IGNORE\s+INTO\b",
            "INSERT INTO",
            translated,
            count=1,
            flags=re.IGNORECASE,
        )
        translated = translated.rstrip("; \n\t") + " ON CONFLICT DO NOTHING"

    expects_returning = False
    if not is_insert_or_ignore and not re.search(
        r"\b(RETURNING|ON\s+CONFLICT)\b", translated, flags=re.IGNORECASE
    ):
        ins_match = re.match(
            r"^INSERT\s+INTO\s+([A-Za-z0-9_]+)\b",
            translated,
            flags=re.IGNORECASE,
        )
        if ins_match:
            tbl_name = ins_match.group(1).lower()
            pk_col = _AUTO_PK_BY_TABLE.get(tbl_name)
            if pk_col:
                translated = translated.rstrip("; \n\t") + f" RETURNING {pk_col}"
                expects_returning = True

    translated = _replace_qmarks_outside_quotes(translated, has_params=has_params)
    return translated, expects_returning


class PgCompatCursor:
    """Envoltorio de cursor PostgreSQL compatible con sqlite3.Cursor."""

    def __init__(
        self,
        rows: list[PgRow],
        rowcount: int,
        lastrowid: int | None = None,
    ) -> None:
        self._rows = rows
        self._idx = 0
        self.rowcount = rowcount
        self.lastrowid = lastrowid

    def fetchone(self) -> PgRow | None:
        if self._idx >= len(self._rows):
            return None
        row = self._rows[self._idx]
        self._idx += 1
        return row

    def fetchall(self) -> list[PgRow]:
        rest = self._rows[self._idx :]
        self._idx = len(self._rows)
        return rest


class PgCompatConnection:
    """Conexión PostgreSQL con la misma semántica de `sqlite3.Connection` (incluyendo `with conn:`)."""

    is_postgres = True

    def __init__(self, dsn: str) -> None:
        import psycopg
        from psycopg.rows import dict_row

        self._dsn = dsn
        self._conn = psycopg.connect(
            dsn,
            row_factory=dict_row,
            prepare_threshold=None,
            connect_timeout=10,
        )
        self._closed = False

    def __enter__(self) -> "PgCompatConnection":
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        if self._closed:
            return
        if exc_type is None:
            self.commit()
        else:
            self.rollback()

    def execute(self, sql: str, params: Any = ()) -> PgCompatCursor:
        param_tuple = tuple(params) if params is not None else ()
        pg_sql, expects_returning = translate_sqlite_sql_to_pg(
            sql, has_params=bool(param_tuple)
        )
        if not pg_sql:
            return PgCompatCursor([], 0, None)
        with self._conn.cursor() as cur:
            cur.execute(pg_sql, param_tuple if param_tuple else None)
            lastrowid: int | None = None
            rows: list[PgRow] = []
            if cur.description is not None:
                fetched = cur.fetchall()
                rows = [PgRow(r) for r in fetched]
                if expects_returning and rows:
                    try:
                        lastrowid = int(rows[0][0])
                    except Exception:
                        lastrowid = None
            return PgCompatCursor(rows=rows, rowcount=cur.rowcount, lastrowid=lastrowid)

    def executemany(self, sql: str, seq_of_params: Any) -> PgCompatCursor:
        items = [tuple(p) for p in seq_of_params]
        if not items:
            return PgCompatCursor([], 0, None)
        pg_sql, _ = translate_sqlite_sql_to_pg(sql, has_params=True)
        pg_sql = re.sub(
            r"\s+RETURNING\s+[A-Za-z0-9_]+\s*$", "", pg_sql, flags=re.IGNORECASE
        )
        with self._conn.cursor() as cur:
            cur.executemany(pg_sql, items)
            return PgCompatCursor(rows=[], rowcount=cur.rowcount, lastrowid=None)

    def executescript(self, script: str) -> None:
        for stmt in _split_sql_statements(script):
            self.execute(stmt)

    def commit(self) -> None:
        if not self._closed:
            self._conn.commit()

    def rollback(self) -> None:
        if not self._closed:
            self._conn.rollback()

    def close(self) -> None:
        if not self._closed:
            self._closed = True
            self._conn.close()


def get_pg_connection() -> PgCompatConnection:
    """Abre conexión PostgreSQL (con reintento breve si Neon está despertando del suspend)."""
    dsn = get_postgres_dsn()
    last_exc: Exception | None = None
    for attempt in range(2):
        try:
            return PgCompatConnection(dsn)
        except Exception as exc:
            last_exc = exc
            if attempt == 0:
                time.sleep(0.4)
    assert last_exc is not None
    raise last_exc


def is_schema_initialized() -> bool:
    return _SCHEMA_INITIALIZED


def mark_schema_initialized(ready: bool = True) -> None:
    global _SCHEMA_INITIALIZED
    _SCHEMA_INITIALIZED = ready
