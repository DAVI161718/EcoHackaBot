"""Servicio de alertas automáticas de stock bajo hacia Bot de Telegram."""
from __future__ import annotations

from datetime import datetime, timezone
import html
import json
import os
import sqlite3
from typing import Any
from urllib import error as urlerror
from urllib import request as urlrequest


def ensure_telegram_table(conn: sqlite3.Connection) -> None:
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS telegram_config (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            bot_token TEXT NOT NULL DEFAULT '',
            chat_id TEXT NOT NULL DEFAULT '',
            enabled INTEGER NOT NULL DEFAULT 1,
            notify_on_warning INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL DEFAULT ''
        );
        """
    )
    conn.commit()


def _mask_token(token: str) -> str:
    clean = token.strip()
    if not clean:
        return ""
    if len(clean) <= 10:
        return "*" * len(clean)
    return f"{clean[:6]}...{clean[-4:]}"


def _fmt_money(amount: float, currency: str = "COP") -> str:
    if currency == "USD":
        return f"${amount:,.0f} USD"
    if amount >= 1_000_000_000:
        return f"${amount / 1_000_000_000:.2f}B COP"
    if amount >= 1_000_000:
        return f"${amount / 1_000_000:.1f}M COP"
    return f"${amount:,.0f} COP".replace(",", ".")


def get_telegram_settings(
    conn: sqlite3.Connection, include_secret: bool = False
) -> dict[str, Any]:
    ensure_telegram_table(conn)
    row = conn.execute(
        "SELECT bot_token, chat_id, enabled, notify_on_warning, updated_at FROM telegram_config WHERE id = 1"
    ).fetchone()

    db_token = str(row["bot_token"]).strip() if row else ""
    db_chat = str(row["chat_id"]).strip() if row else ""
    enabled = bool(row["enabled"]) if row else True
    notify_on_warning = bool(row["notify_on_warning"]) if row else True

    env_token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    env_chat = os.environ.get("TELEGRAM_CHAT_ID", "").strip()
    bot_username = os.environ.get("TELEGRAM_BOT_USERNAME", "ecopetrol_hackabot").strip().lstrip("@")

    effective_token = db_token or env_token
    effective_chat = db_chat or env_chat

    if db_token and db_chat:
        source = "db"
    elif effective_token and effective_chat:
        source = "env"
    elif effective_token:
        source = "env" if env_token and not db_token else "db"
    else:
        source = "none"

    data: dict[str, Any] = {
        "configured": bool(effective_token and effective_chat),
        "token_ready": bool(effective_token),
        "bot_username": bot_username or "ecopetrol_hackabot",
        "enabled": enabled,
        "notify_on_warning": notify_on_warning,
        "chat_id": effective_chat,
        "masked_token": _mask_token(effective_token),
        "source": source,
    }
    if include_secret:
        data["bot_token"] = effective_token
    return data


def save_telegram_settings(
    conn: sqlite3.Connection,
    bot_token: str = "",
    chat_id: str = "",
    enabled: bool = True,
    notify_on_warning: bool = True,
) -> dict[str, Any]:
    ensure_telegram_table(conn)
    existing = conn.execute(
        "SELECT bot_token, chat_id FROM telegram_config WHERE id = 1"
    ).fetchone()
    prev_token = str(existing["bot_token"]).strip() if existing else ""
    prev_chat = str(existing["chat_id"]).strip() if existing else ""

    final_token = (bot_token or "").strip() or prev_token
    final_chat = (chat_id or "").strip() or prev_chat
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")

    with conn:
        conn.execute(
            """
            INSERT INTO telegram_config (id, bot_token, chat_id, enabled, notify_on_warning, updated_at)
            VALUES (1, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                bot_token = excluded.bot_token,
                chat_id = excluded.chat_id,
                enabled = excluded.enabled,
                notify_on_warning = excluded.notify_on_warning,
                updated_at = excluded.updated_at
            """,
            (
                final_token,
                final_chat,
                1 if enabled else 0,
                1 if notify_on_warning else 0,
                now_iso,
            ),
        )
    return get_telegram_settings(conn, include_secret=False)


def send_telegram_message(
    bot_token: str, chat_id: str, text_html: str, timeout: float = 8.0
) -> dict[str, Any]:
    clean_token = bot_token.strip()
    clean_chat = chat_id.strip()
    if not clean_token or not clean_chat:
        return {"ok": False, "error": "Falta Bot Token o Chat ID de Telegram."}

    url = f"https://api.telegram.org/bot{clean_token}/sendMessage"
    payload = json.dumps(
        {
            "chat_id": clean_chat,
            "text": text_html,
            "parse_mode": "HTML",
            "disable_web_page_preview": True,
        }
    ).encode("utf-8")
    req = urlrequest.Request(
        url,
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urlrequest.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
            data = json.loads(raw) if raw else {}
            if data.get("ok"):
                msg_id = (data.get("result") or {}).get("message_id")
                return {"ok": True, "message_id": msg_id}
            return {"ok": False, "error": str(data.get("description") or "Error de Telegram API.")}
    except urlerror.HTTPError as exc:
        err_body = ""
        try:
            err_body = exc.read().decode("utf-8")
            parsed = json.loads(err_body)
            desc = parsed.get("description") or err_body
        except Exception:
            desc = err_body or str(exc)
        return {"ok": False, "error": f"HTTP {exc.code}: {desc}"}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def detect_telegram_chat_id(bot_token: str, timeout: float = 8.0) -> dict[str, Any]:
    clean_token = bot_token.strip()
    if not clean_token:
        return {"ok": False, "error": "Ingresa primero el Bot Token para detectar el Chat ID."}

    url = f"https://api.telegram.org/bot{clean_token}/getUpdates?limit=10"
    req = urlrequest.Request(url, method="GET")
    try:
        with urlrequest.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        return {"ok": False, "error": f"No se pudo consultar Telegram getUpdates: {exc}"}

    if not data.get("ok"):
        return {"ok": False, "error": str(data.get("description") or "Token inválido en Telegram.")}

    updates = data.get("result") or []
    for upd in reversed(updates):
        chat = (
            (upd.get("message") or {}).get("chat")
            or (upd.get("edited_message") or {}).get("chat")
            or (upd.get("channel_post") or {}).get("chat")
            or (upd.get("my_chat_member") or {}).get("chat")
        )
        if chat and chat.get("id") is not None:
            cid = str(chat["id"])
            label = (
                chat.get("title")
                or " ".join(
                    p for p in [chat.get("first_name", ""), chat.get("last_name", "")] if p
                ).strip()
                or (f"@{chat['username']}" if chat.get("username") else cid)
            )
            return {"ok": True, "chat_id": cid, "chat_label": label}

    return {
        "ok": False,
        "error": "No se encontraron mensajes recientes. Envía /start o 'Hola' a tu bot en Telegram y vuelve a pulsar Detectar.",
    }


def format_low_stock_message(
    material: dict[str, Any],
    alert: dict[str, Any] | None = None,
    movement: dict[str, Any] | None = None,
    currency: str = "COP",
) -> str:
    is_critical = material.get("status") == "critical"
    header = (
        "🚨 <b>ALERTA CRÍTICA · STOCK BAJO (KRONOS MRO)</b>"
        if is_critical
        else "⚠️ <b>ADVERTENCIA · STOCK BAJO (KRONOS MRO)</b>"
    )
    sku = html.escape(str(material.get("material_id", "")))
    nombre = html.escape(str(material.get("nombre", "")))
    bodega = html.escape(str(material.get("bodega", "")))
    ubicacion = html.escape(str(material.get("ubicacion", "")))
    unidad = html.escape(str(material.get("unidad_medida", "UND")))
    deadline = html.escape(str(material.get("deadline_label", "Inmediato")))

    stock = int(material.get("stock_actual", 0))
    transito = int(material.get("stock_transito", 0))
    rop = int(material.get("rop", 0))
    safety = int(material.get("safety_stock", 0))
    order_qty = int(material.get("order_qty", 0))
    order_cost = float(material.get("estimated_order_cost", 0.0))

    lines = [
        header,
        "",
        f"🔩 <b>{nombre}</b> (<code>{sku}</code>)",
        f"🏭 <b>Bodega:</b> {bodega} · <code>{ubicacion}</code>",
        f"📦 <b>Stock físico:</b> {stock} {unidad} (+{transito} tránsito)",
        f"🎯 <b>ROP / Stock Seguro:</b> {rop} / {safety} {unidad}",
    ]
    if order_qty > 0:
        lines.append(
            f"🛒 <b>Pedido sugerido:</b> {order_qty} {unidad} ({_fmt_money(order_cost, currency)}) · Plazo: <b>{deadline}</b>"
        )
    if movement:
        ot = html.escape(str(movement.get("work_order") or "N/A"))
        op = html.escape(str(movement.get("operator") or "Operario"))
        qty_m = int(movement.get("quantity", 1))
        lines.append(f"👷 <b>Último retiro:</b> -{qty_m} {unidad} · OT {ot} · {op}")
    elif alert and alert.get("message"):
        lines.append(f"📝 {html.escape(str(alert['message']))}")

    return "\n".join(lines)


def format_critical_summary_message(
    materials: list[dict[str, Any]],
    warehouse: str = "ALL",
    currency: str = "COP",
) -> str:
    low_items = [m for m in materials if m.get("status") in ("critical", "warning")]
    low_items.sort(
        key=lambda x: (x.get("status") != "critical", -int(x.get("risk_index", 0))),
    )
    scope = "Todas las bodegas" if warehouse == "ALL" else html.escape(warehouse)
    if not low_items:
        return (
            f"✅ <b>KRONOS MRO · {scope}</b>\n"
            "No hay materiales con advertencia o stock bajo en este momento."
        )

    crit_count = sum(1 for m in low_items if m.get("status") == "critical")
    warn_count = sum(1 for m in low_items if m.get("status") == "warning")
    total_buy = sum(float(m.get("estimated_order_cost", 0.0)) for m in low_items if int(m.get("order_qty", 0)) > 0)

    lines = [
        f"⚠️ <b>ADVERTENCIA DE STOCK BAJO · KRONOS MRO ({scope})</b>",
        f"🚨 Críticos: <b>{crit_count}</b> · ⚠️ Preventivos: <b>{warn_count}</b> · Compra sugerida: <b>{_fmt_money(total_buy, currency)}</b>",
        "",
    ]
    for m in low_items[:8]:
        icon = "🚨" if m.get("status") == "critical" else "⚠️"
        sku = html.escape(str(m.get("material_id", "")))
        nombre = html.escape(str(m.get("nombre", ""))[:36])
        lines.append(
            f"{icon} <code>{sku}</code> {nombre} — Stock: <b>{m.get('stock_actual', 0)}</b> / ROP {m.get('rop', 0)} (Pedir {m.get('order_qty', 0)})"
        )
    return "\n".join(lines)


def try_auto_resolve_chat_id(conn: sqlite3.Connection) -> dict[str, Any]:
    cfg = get_telegram_settings(conn, include_secret=True)
    if cfg["configured"] or not cfg.get("token_ready"):
        return cfg
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return cfg
    det = detect_telegram_chat_id(cfg["bot_token"], timeout=5.0)
    if det.get("ok") and det.get("chat_id"):
        save_telegram_settings(
            conn,
            bot_token=cfg["bot_token"],
            chat_id=det["chat_id"],
            enabled=cfg["enabled"],
            notify_on_warning=cfg["notify_on_warning"],
        )
        return get_telegram_settings(conn, include_secret=True)
    return cfg


def notify_low_stock_telegram(
    conn: sqlite3.Connection,
    material: dict[str, Any],
    alert: dict[str, Any] | None = None,
    movement: dict[str, Any] | None = None,
    currency: str = "COP",
) -> dict[str, Any]:
    cfg = get_telegram_settings(conn, include_secret=True)
    if not cfg["enabled"]:
        return {"sent": False, "detail": "Telegram desactivado."}
    if not cfg["configured"] and cfg.get("token_ready"):
        cfg = try_auto_resolve_chat_id(conn)
    if not cfg["configured"]:
        return {"sent": False, "detail": "Telegram pendiente de Chat ID (envía /start al bot)."}

    status = str(material.get("status", ""))
    should_notify = (
        alert is not None
        or status == "critical"
        or (cfg["notify_on_warning"] and status == "warning")
    )
    if not should_notify:
        return {"sent": False, "detail": "Stock dentro de niveles óptimos."}

    msg = format_low_stock_message(
        material,
        alert=alert,
        movement=movement,
        currency=currency,
    )
    res = send_telegram_message(cfg["bot_token"], cfg["chat_id"], msg)
    if res["ok"]:
        return {"sent": True, "detail": "Advertencia enviada al bot de Telegram."}
    return {"sent": False, "detail": str(res.get("error") or "Error enviando a Telegram.")}
