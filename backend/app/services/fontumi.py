"""Integración bidireccional MCP con Fontumi Agents AI de Voz (llamadas de alerta crítica)."""
from __future__ import annotations

from datetime import datetime, timezone
import glob
import json
import os
import re
import sqlite3
from typing import Any
from urllib import error as urlerror
from urllib import parse as urlparse
from urllib import request as urlrequest

from app.db import get_material, list_materials

DEFAULT_FONTUMI_MCP_URL = "https://agents.fontumi.ai/mcp"
DEFAULT_FONTUMI_TOKEN_URL = "https://agents.fontumi.ai/oauth/token"
DEFAULT_FONTUMI_ASSISTANT_ID = 24573
DEFAULT_FONTUMI_ASSISTANT_NAME = "Kronos assistant"
DEFAULT_FONTUMI_TARGET_PHONE = "+573245032286"
DEFAULT_FONTUMI_ADVISOR_PHONE = "+573016342812"
_CLASS_PRIORITY = {"B": 0, "A": 1, "C": 2, "D": 3, "E": 4}


def ensure_fontumi_table(conn: sqlite3.Connection) -> None:
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS fontumi_config (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            mcp_url TEXT NOT NULL DEFAULT 'https://agents.fontumi.ai/mcp',
            access_token TEXT NOT NULL DEFAULT '',
            refresh_token TEXT NOT NULL DEFAULT '',
            client_id TEXT NOT NULL DEFAULT '',
            assistant_id INTEGER NOT NULL DEFAULT 24573,
            assistant_name TEXT NOT NULL DEFAULT 'Kronos assistant',
            target_phone TEXT NOT NULL DEFAULT '+573245032286',
            advisor_phone TEXT NOT NULL DEFAULT '+573016342812',
            enabled INTEGER NOT NULL DEFAULT 1,
            auto_call_on_critical INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL DEFAULT ''
        );
        """
    )
    existing_cols = {
        str(r["name"]) for r in conn.execute("PRAGMA table_info(fontumi_config)").fetchall()
    }
    if "mcp_url" not in existing_cols:
        conn.execute(
            "ALTER TABLE fontumi_config ADD COLUMN mcp_url TEXT NOT NULL DEFAULT 'https://agents.fontumi.ai/mcp'"
        )
    if "advisor_phone" not in existing_cols:
        conn.execute(
            "ALTER TABLE fontumi_config ADD COLUMN advisor_phone TEXT NOT NULL DEFAULT '+573016342812'"
        )
    conn.commit()


def _mask_token(token: str) -> str:
    clean = token.strip()
    if not clean:
        return ""
    if len(clean) <= 10:
        return "*" * len(clean)
    return f"{clean[:6]}...{clean[-4:]}"


def normalize_phone_e164(phone: str) -> str:
    raw = (phone or "").strip()
    if not raw:
        return ""
    digits = re.sub(r"[^\d+]", "", raw)
    if digits.startswith("00"):
        digits = "+" + digits[2:]
    if not digits.startswith("+"):
        only_nums = re.sub(r"\D", "", digits)
        # Convenio práctico: celulares Colombia de 10 dígitos iniciados en 3
        if len(only_nums) == 10 and only_nums.startswith("3"):
            return f"+57{only_nums}"
        if len(only_nums) >= 10:
            return f"+{only_nums}"
        return ""
    clean = "+" + re.sub(r"\D", "", digits[1:])
    return clean if len(clean) >= 9 else ""


def _read_local_mcp_auth_tokens() -> dict[str, str]:
    """Lee tokens cacheados localmente por mcp-remote (~/.mcp-auth) si existen."""
    home_patterns = [
        os.path.expanduser("~/.mcp-auth/mcp-remote-*/*_tokens.json"),
        os.path.expanduser("~/.mcp-auth/*/*_tokens.json"),
    ]
    for pattern in home_patterns:
        for path in sorted(glob.glob(pattern)):
            try:
                with open(path, encoding="utf-8") as fh:
                    tok_data = json.load(fh)
                access = str(tok_data.get("access_token") or "").strip()
                refresh = str(tok_data.get("refresh_token") or "").strip()
                if not access and not refresh:
                    continue
                client_id = ""
                client_path = path.replace("_tokens.json", "_client_info.json")
                if os.path.exists(client_path):
                    with open(client_path, encoding="utf-8") as cfh:
                        cinfo = json.load(cfh)
                        client_id = str(cinfo.get("client_id") or "").strip()
                return {
                    "access_token": access,
                    "refresh_token": refresh,
                    "client_id": client_id,
                }
            except Exception:
                continue
    return {}


def get_fontumi_settings(
    conn: sqlite3.Connection, include_secret: bool = False
) -> dict[str, Any]:
    ensure_fontumi_table(conn)
    row = conn.execute(
        """
        SELECT mcp_url, access_token, refresh_token, client_id, assistant_id, assistant_name,
               target_phone, advisor_phone, enabled, auto_call_on_critical, updated_at
        FROM fontumi_config
        WHERE id = 1
        """
    ).fetchone()

    db_mcp_url = str(row["mcp_url"]).strip() if row and row["mcp_url"] else ""
    db_access = str(row["access_token"]).strip() if row else ""
    db_refresh = str(row["refresh_token"]).strip() if row else ""
    db_client_id = str(row["client_id"]).strip() if row else ""
    db_asst_id = int(row["assistant_id"]) if row and row["assistant_id"] else 0
    db_asst_name = str(row["assistant_name"]).strip() if row else ""
    db_phone = str(row["target_phone"]).strip() if row else ""
    db_advisor = str(row["advisor_phone"]).strip() if row and row["advisor_phone"] else ""
    enabled = bool(row["enabled"]) if row else True
    auto_call = bool(row["auto_call_on_critical"]) if row else True

    env_access = (
        os.environ.get("FONTUMI_ACCESS_TOKEN", "").strip()
        or os.environ.get("FONTUMI_API_TOKEN", "").strip()
    )
    env_refresh = os.environ.get("FONTUMI_REFRESH_TOKEN", "").strip()
    env_client_id = os.environ.get("FONTUMI_CLIENT_ID", "").strip()
    env_phone = os.environ.get("FONTUMI_PHONE_NUMBER", "").strip()
    env_advisor = os.environ.get("FONTUMI_ADVISOR_PHONE", "").strip()
    env_asst_raw = os.environ.get("FONTUMI_ASSISTANT_ID", "").strip()
    env_asst_id = int(env_asst_raw) if env_asst_raw.isdigit() else 0

    local_cache = _read_local_mcp_auth_tokens()
    local_available = bool(local_cache.get("access_token") or local_cache.get("refresh_token"))

    eff_access = db_access or env_access or local_cache.get("access_token", "")
    eff_refresh = db_refresh or env_refresh or local_cache.get("refresh_token", "")
    eff_client_id = db_client_id or env_client_id or local_cache.get("client_id", "")
    eff_asst_id = db_asst_id or env_asst_id or DEFAULT_FONTUMI_ASSISTANT_ID
    eff_asst_name = db_asst_name or DEFAULT_FONTUMI_ASSISTANT_NAME
    eff_phone = (
        normalize_phone_e164(db_phone or env_phone or DEFAULT_FONTUMI_TARGET_PHONE)
        or DEFAULT_FONTUMI_TARGET_PHONE
    )
    eff_advisor = (
        normalize_phone_e164(db_advisor or env_advisor or DEFAULT_FONTUMI_ADVISOR_PHONE)
        or DEFAULT_FONTUMI_ADVISOR_PHONE
    )
    eff_mcp_url = (
        db_mcp_url
        or os.environ.get("FONTUMI_MCP_URL", DEFAULT_FONTUMI_MCP_URL).strip()
        or DEFAULT_FONTUMI_MCP_URL
    )

    if db_access or db_refresh:
        source = "db"
    elif env_access or env_refresh:
        source = "env"
    elif local_available:
        source = "mcp_oauth_local"
    else:
        source = "none"

    token_ready = bool(eff_access or eff_refresh)
    configured = bool(token_ready and eff_asst_id > 0 and eff_phone)

    data: dict[str, Any] = {
        "configured": configured,
        "token_ready": token_ready,
        "local_oauth_available": local_available,
        "mcp_url": eff_mcp_url,
        "assistant_id": eff_asst_id,
        "assistant_name": eff_asst_name,
        "target_phone": eff_phone,
        "advisor_phone": eff_advisor,
        "enabled": enabled,
        "auto_call_on_critical": auto_call,
        "masked_token": _mask_token(eff_access or eff_refresh),
        "source": source,
    }
    if include_secret:
        data["access_token"] = eff_access
        data["refresh_token"] = eff_refresh
        data["client_id"] = eff_client_id
    return data


def save_fontumi_settings(
    conn: sqlite3.Connection,
    mcp_url: str = "",
    access_token: str = "",
    refresh_token: str = "",
    client_id: str = "",
    assistant_id: int | None = None,
    assistant_name: str = "",
    target_phone: str = "",
    advisor_phone: str = "",
    enabled: bool = True,
    auto_call_on_critical: bool = False,
    import_local_oauth: bool = False,
) -> dict[str, Any]:
    ensure_fontumi_table(conn)
    existing = conn.execute(
        """
        SELECT mcp_url, access_token, refresh_token, client_id, assistant_id, assistant_name, target_phone, advisor_phone
        FROM fontumi_config WHERE id = 1
        """
    ).fetchone()

    prev_mcp_url = str(existing["mcp_url"]).strip() if existing and existing["mcp_url"] else DEFAULT_FONTUMI_MCP_URL
    prev_access = str(existing["access_token"]).strip() if existing else ""
    prev_refresh = str(existing["refresh_token"]).strip() if existing else ""
    prev_client = str(existing["client_id"]).strip() if existing else ""
    prev_asst_id = int(existing["assistant_id"]) if existing and existing["assistant_id"] else DEFAULT_FONTUMI_ASSISTANT_ID
    prev_asst_name = str(existing["assistant_name"]).strip() if existing else DEFAULT_FONTUMI_ASSISTANT_NAME
    prev_phone = str(existing["target_phone"]).strip() if existing else ""
    prev_advisor = str(existing["advisor_phone"]).strip() if existing and existing["advisor_phone"] else DEFAULT_FONTUMI_ADVISOR_PHONE

    if import_local_oauth:
        local = _read_local_mcp_auth_tokens()
        if not local:
            raise ValueError(
                "No se encontró sesión OAuth local de Fontumi en ~/.mcp-auth."
            )
        final_access = local.get("access_token", "") or prev_access
        final_refresh = local.get("refresh_token", "") or prev_refresh
        final_client = local.get("client_id", "") or prev_client
    else:
        final_access = (access_token or "").strip() or prev_access
        final_refresh = (refresh_token or "").strip() or prev_refresh
        final_client = (client_id or "").strip() or prev_client

    final_mcp_url = (mcp_url or "").strip() or prev_mcp_url
    final_asst_id = int(assistant_id) if assistant_id and assistant_id > 0 else prev_asst_id
    final_asst_name = (assistant_name or "").strip() or prev_asst_name
    cleaned_phone = (target_phone or "").strip()
    if cleaned_phone:
        normalized = normalize_phone_e164(cleaned_phone)
        if not normalized:
            raise ValueError(
                "Ingresa un teléfono válido en formato internacional (ej. +573001234567)."
            )
        final_phone = normalized
    else:
        final_phone = prev_phone

    cleaned_advisor = (advisor_phone or "").strip()
    if cleaned_advisor:
        normalized_adv = normalize_phone_e164(cleaned_advisor)
        if not normalized_adv:
            raise ValueError("Ingresa un teléfono asesor válido en formato internacional.")
        final_advisor = normalized_adv
    else:
        final_advisor = prev_advisor

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    with conn:
        conn.execute(
            """
            INSERT INTO fontumi_config (
                id, mcp_url, access_token, refresh_token, client_id, assistant_id,
                assistant_name, target_phone, advisor_phone, enabled, auto_call_on_critical, updated_at
            )
            VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                mcp_url = excluded.mcp_url,
                access_token = excluded.access_token,
                refresh_token = excluded.refresh_token,
                client_id = excluded.client_id,
                assistant_id = excluded.assistant_id,
                assistant_name = excluded.assistant_name,
                target_phone = excluded.target_phone,
                advisor_phone = excluded.advisor_phone,
                enabled = excluded.enabled,
                auto_call_on_critical = excluded.auto_call_on_critical,
                updated_at = excluded.updated_at
            """,
            (
                final_mcp_url,
                final_access,
                final_refresh,
                final_client,
                final_asst_id,
                final_asst_name,
                final_phone,
                final_advisor,
                1 if enabled else 0,
                1 if auto_call_on_critical else 0,
                now_iso,
            ),
        )
    return get_fontumi_settings(conn, include_secret=False)


def _refresh_oauth_token(
    conn: sqlite3.Connection, refresh_token: str, client_id: str, timeout: float = 10.0
) -> str | None:
    if not refresh_token or not client_id:
        return None
    token_url = os.environ.get("FONTUMI_TOKEN_URL", DEFAULT_FONTUMI_TOKEN_URL).strip() or DEFAULT_FONTUMI_TOKEN_URL
    body = urlparse.urlencode(
        {
            "grant_type": "refresh_token",
            "refresh_token": refresh_token,
            "client_id": client_id,
        }
    ).encode("utf-8")
    req = urlrequest.Request(
        token_url,
        data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"},
        method="POST",
    )
    try:
        with urlrequest.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8", "replace"))
        new_access = str(data.get("access_token") or "").strip()
        new_refresh = str(data.get("refresh_token") or refresh_token).strip()
        if new_access:
            save_fontumi_settings(
                conn,
                access_token=new_access,
                refresh_token=new_refresh,
                client_id=client_id,
            )
            return new_access
    except Exception:
        return None
    return None


def _parse_mcp_response(raw_text: str) -> dict[str, Any]:
    text = raw_text.strip()
    if not text:
        return {}
    if text.startswith("{"):
        return json.loads(text)
    # Soporte Streamable HTTP SSE ("data: {...}")
    for line in reversed(text.splitlines()):
        clean = line.strip()
        if clean.startswith("data:"):
            payload = clean[5:].strip()
            if payload.startswith("{"):
                return json.loads(payload)
    return {}


def _unwrap_mcp_tool_content(rpc_json: dict[str, Any]) -> Any:
    if "error" in rpc_json:
        err = rpc_json["error"]
        msg = err.get("message") if isinstance(err, dict) else str(err)
        raise RuntimeError(msg or "Error devuelto por Fontumi MCP.")
    result = rpc_json.get("result") or {}
    is_error = bool(result.get("isError"))
    content = result.get("content") or []
    texts = [
        str(block.get("text") or "")
        for block in content
        if isinstance(block, dict) and block.get("type") == "text"
    ]
    joined = "\n".join(t for t in texts if t).strip()
    if is_error:
        raise RuntimeError(joined or "La herramienta de Fontumi devolvió un error.")
    if joined.startswith("{") or joined.startswith("["):
        try:
            return json.loads(joined)
        except Exception:
            return joined
    return joined or result


def call_fontumi_mcp_tool(
    conn: sqlite3.Connection,
    tool_name: str,
    arguments: dict[str, Any] | None = None,
    timeout: float = 15.0,
) -> Any:
    cfg = get_fontumi_settings(conn, include_secret=True)
    token = str(cfg.get("access_token") or "").strip()
    refresh_tok = str(cfg.get("refresh_token") or "").strip()
    client_id = str(cfg.get("client_id") or "").strip()
    mcp_url = str(cfg.get("mcp_url") or DEFAULT_FONTUMI_MCP_URL)

    if not token and refresh_tok and client_id:
        token = _refresh_oauth_token(conn, refresh_tok, client_id, timeout=timeout) or ""
    if not token:
        raise RuntimeError(
            "Falta token de acceso de Fontumi MCP. Autoriza Fontumi vía OAuth o pega un token en la configuración."
        )

    def _post(bearer: str) -> dict[str, Any]:
        payload = {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": {"name": tool_name, "arguments": arguments or {}},
        }
        req = urlrequest.Request(
            mcp_url,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Authorization": f"Bearer {bearer}",
                "Content-Type": "application/json",
                "Accept": "application/json, text/event-stream",
            },
            method="POST",
        )
        with urlrequest.urlopen(req, timeout=timeout) as resp:
            return _parse_mcp_response(resp.read().decode("utf-8", "replace"))

    try:
        rpc_res = _post(token)
    except urlerror.HTTPError as exc:
        if exc.code == 401 and refresh_tok and client_id:
            refreshed = _refresh_oauth_token(conn, refresh_tok, client_id, timeout=timeout)
            if refreshed:
                rpc_res = _post(refreshed)
            else:
                raise RuntimeError("Sesión OAuth de Fontumi expirada (401). Reautoriza o actualiza el token.") from exc
        else:
            detail = exc.read().decode("utf-8", "replace")[:300]
            raise RuntimeError(f"Fontumi HTTP {exc.code}: {detail}") from exc
    except Exception as exc:
        raise RuntimeError(f"Error de red conectando con Fontumi MCP: {exc}") from exc

    return _unwrap_mcp_tool_content(rpc_res)


def fetch_fontumi_assistants(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    data = call_fontumi_mcp_tool(
        conn, "list-assistants", {"type": "outbound", "per_page": 50}
    )
    items = data.get("data", []) if isinstance(data, dict) else []
    result: list[dict[str, Any]] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        result.append(
            {
                "id": int(item.get("id") or 0),
                "name": str(item.get("name") or f"Asistente #{item.get('id')}"),
                "type": str(item.get("type") or "outbound"),
                "mode": str(item.get("mode") or ""),
                "phone_number_id": item.get("phone_number_id"),
            }
        )
    return result


def fetch_fontumi_calls(conn: sqlite3.Connection, per_page: int = 10) -> list[dict[str, Any]]:
    data = call_fontumi_mcp_tool(conn, "list-calls", {"per_page": per_page})
    items = data.get("data", []) if isinstance(data, dict) else (data if isinstance(data, list) else [])
    result: list[dict[str, Any]] = []
    for item in items[:per_page]:
        if not isinstance(item, dict):
            continue
        result.append(
            {
                "id": int(item.get("id") or 0),
                "status": str(item.get("status") or ""),
                "phone_number": str(item.get("phone_number") or item.get("to_number") or ""),
                "assistant_id": item.get("assistant_id"),
                "duration": item.get("duration"),
                "created_at": str(item.get("created_at") or ""),
                "summary": str(item.get("summary") or ""),
            }
        )
    return result


def build_call_variables(
    conn: sqlite3.Connection,
    material: dict[str, Any] | None = None,
    warehouse: str = "ALL",
    movement: dict[str, Any] | None = None,
    currency: str = "COP",
) -> dict[str, str]:
    all_mats = list_materials(conn, warehouse=warehouse if warehouse != "ALL" else None)
    critical = [m for m in all_mats if m.get("status") == "critical"]
    if not critical:
        critical = [m for m in all_mats if m.get("status") == "warning"]

    critical.sort(
        key=lambda m: (
            _CLASS_PRIORITY.get(str(m.get("ecopetrol_class") or "C").upper(), 5),
            -float(m.get("risk_index") or 0),
        )
    )

    focus = material or (critical[0] if critical else (all_mats[0] if all_mats else None))
    top_lines: list[str] = []
    for item in critical[:5]:
        cls_code = item.get("ecopetrol_class") or "C"
        top_lines.append(
            f"{item['material_id']} ({item['nombre']}, Clase {cls_code}, "
            f"stock {item['stock_actual']} de ROP {item['rop']} {item['unidad_medida']} "
            f"en {item['bodega']} {item['ubicacion']}, pedir {item.get('order_qty', 0)})"
        )

    mov_text = "Sin movimiento reciente"
    if movement:
        mov_text = (
            f"{movement.get('movement_type', 'out').upper()} de {movement.get('quantity', 0)} uds "
            f"por {movement.get('operator', 'Bodega')} (OT {movement.get('work_order') or 'N/A'})"
        )

    if not focus:
        return {
            "sku": "SIN-CRITICOS",
            "material_nombre": "Sin materiales críticos activos",
            "clase_ecopetrol": "N/A",
            "criticidad": "Normal",
            "bodega": warehouse,
            "ubicacion": "General",
            "stock_actual": "0",
            "punto_pedido": "0",
            "cantidad_sugerida": "0",
            "lead_time_dias": "0",
            "equipo_critico": "N/A",
            "ultimo_movimiento": mov_text,
            "total_criticos": "0",
            "resumen_criticos": "No hay repuestos críticos por reportar.",
            "moneda": currency,
        }

    cls_raw = str(focus.get("ecopetrol_class") or "C").upper()
    raw_name = str(focus.get("nombre") or "")
    spoken_name = re.sub(r"\s*\([^)]*\)", "", raw_name).strip() or raw_name
    raw_eq = str(focus.get("tag_equipo") or focus.get("area_operativa") or focus.get("categoria") or "la máquina")
    spoken_eq = raw_eq.split("·")[-1].strip() if "·" in raw_eq else raw_eq
    return {
        "sku": str(focus.get("material_id") or ""),
        "material_nombre": spoken_name,
        "clase_ecopetrol": str(focus.get("ecopetrol_class_label") or f"Clase {cls_raw}"),
        "criticidad": str(focus.get("ved_class") or "Esencial"),
        "bodega": str(focus.get("bodega") or ""),
        "ubicacion": str(focus.get("ubicacion") or ""),
        "stock_actual": f"{focus.get('stock_actual', 0)} {focus.get('unidad_medida', 'UND')}",
        "punto_pedido": f"{focus.get('rop', 0)} {focus.get('unidad_medida', 'UND')}",
        "cantidad_sugerida": f"{focus.get('order_qty', 0)} {focus.get('unidad_medida', 'UND')}",
        "lead_time_dias": str(focus.get("lead_time_dias", 15)),
        "equipo_critico": spoken_eq,
        "ultimo_movimiento": mov_text,
        "total_criticos": str(len(critical)),
        "resumen_criticos": " | ".join(top_lines) if top_lines else spoken_name,
        "tecnico_telefono": DEFAULT_FONTUMI_TARGET_PHONE,
        "asesor_telefono": DEFAULT_FONTUMI_ADVISOR_PHONE,
        "moneda": currency,
    }


def trigger_fontumi_call(
    conn: sqlite3.Connection,
    phone_number: str = "",
    material: dict[str, Any] | None = None,
    assistant_id: int | None = None,
    warehouse: str = "ALL",
    movement: dict[str, Any] | None = None,
    currency: str = "COP",
) -> dict[str, Any]:
    cfg = get_fontumi_settings(conn, include_secret=True)
    target = normalize_phone_e164(phone_number or cfg.get("target_phone", ""))
    if not target:
        return {
            "ok": False,
            "detail": "Falta el número de teléfono destino en formato internacional (ej. +573001234567).",
            "call_id": None,
            "assistant_id": int(cfg.get("assistant_id") or DEFAULT_FONTUMI_ASSISTANT_ID),
            "phone_number": "",
        }
    asst_id = int(assistant_id or cfg.get("assistant_id") or DEFAULT_FONTUMI_ASSISTANT_ID)
    variables = build_call_variables(
        conn,
        material=material,
        warehouse=warehouse,
        movement=movement,
        currency=currency,
    )
    try:
        res = call_fontumi_mcp_tool(
            conn,
            "make-call",
            {
                "assistant_id": asst_id,
                "phone_number": target,
                "variables": variables,
            },
            timeout=18.0,
        )
        call_id = None
        if isinstance(res, dict):
            call_id = res.get("id") or res.get("call_id") or (res.get("call") or {}).get("id")
        return {
            "ok": True,
            "detail": (
                f"Llamada iniciada con Fontumi ({cfg.get('assistant_name') or DEFAULT_FONTUMI_ASSISTANT_NAME}) "
                f"al {target} sobre {variables['sku']}."
            ),
            "call_id": int(call_id) if str(call_id).isdigit() else None,
            "assistant_id": asst_id,
            "phone_number": target,
            "variables": variables,
        }
    except Exception as exc:
        return {
            "ok": False,
            "detail": str(exc),
            "call_id": None,
            "assistant_id": asst_id,
            "phone_number": target,
        }


def notify_critical_call_fontumi(
    conn: sqlite3.Connection,
    material: dict[str, Any],
    alert: dict[str, Any] | None = None,
    movement: dict[str, Any] | None = None,
    currency: str = "COP",
) -> dict[str, Any]:
    cfg = get_fontumi_settings(conn, include_secret=True)
    if not cfg.get("enabled") or not cfg.get("auto_call_on_critical"):
        return {"called": False, "detail": ""}
    if not cfg.get("configured"):
        return {"called": False, "detail": ""}
    if material.get("status") != "critical" and not (alert and alert.get("severity") == "critical"):
        return {"called": False, "detail": ""}

    res = trigger_fontumi_call(
        conn,
        phone_number=str(cfg.get("target_phone") or ""),
        material=material,
        assistant_id=int(cfg.get("assistant_id") or DEFAULT_FONTUMI_ASSISTANT_ID),
        movement=movement,
        currency=currency,
    )
    return {
        "called": bool(res.get("ok")),
        "detail": str(res.get("detail") or ""),
    }


def handle_kronos_mcp_request(
    conn: sqlite3.Connection, body: dict[str, Any]
) -> dict[str, Any]:
    """Servidor MCP JSON-RPC 2.0 ligero para que Fontumi consulte KRONOS MRO durante la llamada."""
    req_id = body.get("id")
    method = str(body.get("method") or "")
    params = body.get("params") or {}

    if method == "initialize":
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "protocolVersion": "2024-11-05",
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "KRONOS MRO Ecopetrol", "version": "2.0.0"},
            },
        }
    if method == "notifications/initialized":
        return {"jsonrpc": "2.0", "id": req_id, "result": {}}
    if method == "ping":
        return {"jsonrpc": "2.0", "id": req_id, "result": {}}
    if method == "tools/list":
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "tools": [
                    {
                        "name": "get-critical-materials",
                        "description": "Lista materiales en estado crítico o sin inventario ordenados por prioridad Ecopetrol (B seguridad > A operativo > C).",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "warehouse": {"type": "string", "description": "Nombre de bodega opcional."},
                                "limit": {"type": "integer", "description": "Máximo de materiales a devolver (default 10)."},
                            },
                        },
                    },
                    {
                        "name": "get-material-detail",
                        "description": "Consulta detalle completo, stock, ubicación física y recomendación de compra de un material por SKU.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "material_id": {"type": "string", "description": "Código SKU del material, ej. MAT-097."}
                            },
                            "required": ["material_id"],
                        },
                    },
                    {
                        "name": "acknowledge-alert",
                        "description": "Marca como atendida o revisada una alerta crítica de bodega tras confirmarse en la llamada.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "material_id": {"type": "string", "description": "SKU cuyas alertas activas se marcarán atendidas."},
                            },
                            "required": ["material_id"],
                        },
                    },
                ]
            },
        }
    if method == "tools/call":
        t_name = str(params.get("name") or "")
        args = params.get("arguments") or {}
        if t_name == "get-critical-materials":
            wh = str(args.get("warehouse") or "").strip()
            limit = max(1, min(25, int(args.get("limit") or 10)))
            mats = list_materials(conn, warehouse=wh if wh and wh != "ALL" else None)
            crit = [m for m in mats if m.get("status") in ("critical", "warning")]
            crit.sort(
                key=lambda m: (
                    0 if m.get("status") == "critical" else 1,
                    _CLASS_PRIORITY.get(str(m.get("ecopetrol_class") or "C").upper(), 5),
                    -float(m.get("risk_index") or 0),
                )
            )
            payload = [
                {
                    "material_id": m["material_id"],
                    "nombre": m["nombre"],
                    "clase_ecopetrol": m.get("ecopetrol_class"),
                    "criticidad": m.get("ved_class"),
                    "bodega": m["bodega"],
                    "ubicacion": m["ubicacion"],
                    "stock_actual": m["stock_actual"],
                    "punto_pedido": m["rop"],
                    "cantidad_sugerida": m.get("order_qty", 0),
                    "unidad": m["unidad_medida"],
                    "lead_time_days": m.get("lead_time_dias", 15),
                    "equipo_critico": m.get("tag_equipo") or m.get("area_operativa") or m.get("categoria"),
                    "estado": m.get("status_label"),
                }
                for m in crit[:limit]
            ]
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "content": [{"type": "text", "text": json.dumps(payload, ensure_ascii=False)}],
                    "isError": False,
                },
            }
        if t_name == "get-material-detail":
            sku = str(args.get("material_id") or "").strip().upper()
            mat = get_material(conn, sku)
            if not mat:
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "content": [{"type": "text", "text": f"Material {sku} no encontrado."}],
                        "isError": True,
                    },
                }
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "content": [{"type": "text", "text": json.dumps(mat, ensure_ascii=False)}],
                    "isError": False,
                },
            }
        if t_name == "acknowledge-alert":
            sku = str(args.get("material_id") or "").strip().upper()
            with conn:
                cur = conn.execute(
                    "UPDATE alerts SET acknowledged = 1 WHERE UPPER(material_id) = ? AND acknowledged = 0",
                    (sku,),
                )
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "content": [
                        {
                            "type": "text",
                            "text": json.dumps(
                                {"ok": True, "material_id": sku, "alerts_acknowledged": cur.rowcount},
                                ensure_ascii=False,
                            ),
                        }
                    ],
                    "isError": False,
                },
            }

    return {
        "jsonrpc": "2.0",
        "id": req_id,
        "error": {"code": -32601, "message": f"Método MCP no soportado: {method}"},
    }
