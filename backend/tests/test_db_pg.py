"""Pruebas del adaptador PostgreSQL (traducción SQLite -> Postgres y compatibilidad de cursor/filas)."""
from __future__ import annotations

from app.db_pg import (
    PgCompatConnection,
    PgRow,
    _split_sql_statements,
    translate_sqlite_sql_to_pg,
)


def test_sql_translation_ddl_dml_and_placeholders():
    # PRAGMA table_info -> information_schema
    pg_sql, ret = translate_sqlite_sql_to_pg("PRAGMA table_info(materials)")
    assert "information_schema.columns" in pg_sql
    assert "table_name = 'materials'" in pg_sql
    assert ret is False

    # CREATE TABLE AUTOINCREMENT & REAL
    ddl = """
    CREATE TABLE IF NOT EXISTS datasets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        on_time_delivery_pct REAL NOT NULL DEFAULT 0.0
    );
    """
    pg_ddl, ret = translate_sqlite_sql_to_pg(ddl, has_params=False)
    assert "SERIAL PRIMARY KEY" in pg_ddl
    assert "DOUBLE PRECISION" in pg_ddl
    assert ret is False

    # INSERT OR IGNORE -> ON CONFLICT DO NOTHING
    ins_ign, ret = translate_sqlite_sql_to_pg(
        "INSERT OR IGNORE INTO revoked_tokens (token, revoked_at) VALUES (?, ?)"
    )
    assert ins_ign == "INSERT INTO revoked_tokens (token, revoked_at) VALUES (%s, %s) ON CONFLICT DO NOTHING"
    assert ret is False

    # INSERT con PK autoincrement -> RETURNING
    ins_ret, ret = translate_sqlite_sql_to_pg(
        "INSERT INTO movements (material_id, quantity) VALUES (?, ?)"
    )
    assert ins_ret.endswith("RETURNING id")
    assert "%s, %s" in ins_ret
    assert ret is True

    # '?' dentro de comillas simples no debe convertirse en %s, pero '%' con params sí
    q_lit, _ = translate_sqlite_sql_to_pg(
        "SELECT * FROM materials WHERE url != 'https://x.com?a=1' AND LOWER(nombre) LIKE ?",
        has_params=True,
    )
    assert "'https://x.com?a=1'" in q_lit
    assert "LIKE %s" in q_lit

    q_pct, _ = translate_sqlite_sql_to_pg(
        "SELECT * FROM materials WHERE nombre LIKE '%valvula%' AND bodega = ?",
        has_params=True,
    )
    assert "'%%valvula%%'" in q_pct
    assert "bodega = %s" in q_pct


def test_split_statements_and_pg_row_dual_access():
    stmts = _split_sql_statements(
        "CREATE TABLE a (x TEXT DEFAULT 'a;b'); CREATE TABLE b (id INTEGER);"
    )
    assert len(stmts) == 2
    assert "'a;b'" in stmts[0]

    row = PgRow({"material_id": "MAT-1", "total": 42})
    assert row["material_id"] == "MAT-1"
    assert row[0] == "MAT-1"
    assert row[1] == 42
    assert dict(row) == {"material_id": "MAT-1", "total": 42}


def test_pg_compat_connection_context_manager_does_not_close(monkeypatch):
    import psycopg

    events: list[str] = []

    class _FakeCursor:
        description = [("id",)]
        rowcount = 1

        def execute(self, sql, params=None):
            events.append(f"exec:{sql}")

        def executemany(self, sql, seq):
            events.append(f"execmany:{sql}:{len(seq)}")

        def fetchall(self):
            return [{"id": 7}]

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    class _FakeRawConn:
        def cursor(self):
            return _FakeCursor()

        def commit(self):
            events.append("commit")

        def rollback(self):
            events.append("rollback")

        def close(self):
            events.append("close")

    monkeypatch.setattr(psycopg, "connect", lambda *a, **kw: _FakeRawConn())
    conn = PgCompatConnection("postgresql://user:pass@localhost/db")
    with conn:
        cur = conn.execute("INSERT INTO datasets (name) VALUES (?)", ("Test",))
        assert cur.lastrowid == 7
        conn.executemany(
            "INSERT OR IGNORE INTO material_correlations (source_sku, target_sku, relation_type, required_qty, note, is_manual, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)",
            [("A", "B", "MONTAJE_CONJUNTO", 1.0, "n", "now")],
        )
    assert any(e.startswith("execmany:") and "ON CONFLICT DO NOTHING" in e for e in events)
    assert "commit" in events
    assert "close" not in events
    conn.close()
    assert "close" in events
