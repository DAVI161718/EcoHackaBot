"""Asistente conversacional IA local (NLU grounded en SQLite + soporte automático Ollama)."""
from __future__ import annotations

import json
import os
import re
import sqlite3
import time
import unicodedata
from typing import Any
from urllib import request as urlrequest

from app.db import (
    compute_kpis,
    get_active_dataset,
    list_alerts,
    list_materials,
)
from app.services.optimizer import evaluate_movement_impact

_LLM_CACHE: dict[str, Any] = {"ts": 0.0, "provider": None, "model": None}

_GREETING_RE = re.compile(
    r"^(?:hola+|buenas?(?:\s+(?:dias|tardes|noches))?|buen\s+dia|hey+|saludos+|que\s+tal|quiubo)\b[,!.\s]*",
    re.IGNORECASE,
)

_HOW_ARE_YOU_RE = re.compile(
    r"^(?:como\s+(?:estas|esta|te\s+va|andamos|vas)|todo\s+bien|que\s+hay(?:\s+de\s+nuevo)?)\??$",
    re.IGNORECASE,
)

_CONVERSATIONAL_STOPWORDS = {
    "hola", "buenas", "buenos", "dias", "tardes", "noches", "buen", "dia", "hey", "saludos",
    "como", "esta", "estan", "estas", "estamos", "andamos", "todo", "algo", "eso", "esa", "ese",
    "esto", "este", "aqui", "alla", "ahi", "por", "que", "con", "sin", "del", "las", "los",
    "una", "uno", "unos", "unas", "mas", "menos", "muy", "bien", "mal", "hay", "son", "tiene",
    "tienen", "puede", "pueden", "decir", "dar", "ver", "pedirlo", "sacarlo", "llevarlo",
    "retirarlo", "traerlo", "verlo", "ubicado", "ubicacion", "bodega", "bodegas", "resumen",
    "estado", "panorama", "situacion", "reporte", "diagnostico", "dime", "cuentame", "hablame",
    "favor", "quiero", "saber", "puedes", "puedo", "ayuda", "gracias", "muchas", "genial",
    "perfecto", "excelente", "chao", "adios", "luego", "vemos", "quien", "eres", "hoy", "ahora",
    "actual", "general", "salud", "donde", "cual", "cuales", "cuanto", "cuantas", "cuantos",
    "quedan", "queda", "pasa", "llevo", "retiro", "saco", "pedir", "recomiendas", "porque",
    "para", "sobre", "repuesto", "repuestos", "material", "materiales", "fila", "estante",
    "pasillo", "stock", "unidad", "unidades", "critico", "criticos", "clase", "clases", "plan",
    "planes", "parada", "proveedor", "proveedores", "entrega", "entregas", "tiempo", "alerta",
    "alertas", "movimiento", "movimientos", "inventario", "inventarios", "sobrestock", "exceso",
    "oculto", "modelo", "precision", "agotado", "agotados", "nuevo", "nuevos", "caro",
    "costoso", "valor",
}


def _norm(text: str) -> str:
    no_acc = "".join(
        ch for ch in unicodedata.normalize("NFKD", text.lower()) if not unicodedata.combining(ch)
    )
    return re.sub(r"\s+", " ", no_acc).strip()


def _fmt_money(amount: float, currency: str = "COP") -> str:
    if currency == "USD":
        return f"${amount:,.0f} USD"
    if amount >= 1_000_000_000:
        return f"${amount / 1_000_000_000:.2f}B COP"
    if amount >= 1_000_000:
        return f"${amount / 1_000_000:.1f}M COP"
    return f"${amount:,.0f} COP".replace(",", ".")


def _detect_local_llm() -> tuple[str | None, str | None]:
    if (os.environ.get("VERCEL") or os.environ.get("PYTEST_CURRENT_TEST")) and (
        os.environ.get("FORCE_LOCAL_LLM") != "1"
    ):
        return None, None
    now = time.monotonic()
    if now - float(_LLM_CACHE.get("ts", 0.0)) < 30.0:
        return _LLM_CACHE.get("provider"), _LLM_CACHE.get("model")

    preferred = os.environ.get("LOCAL_LLM_MODEL", "").strip()
    provider: str | None = None
    model: str | None = None

    # 1. Intentar Ollama (http://127.0.0.1:11434)
    ollama_url = os.environ.get("LOCAL_LLM_URL", "http://127.0.0.1:11434").rstrip("/")
    try:
        req = urlrequest.Request(f"{ollama_url}/api/tags", method="GET")
        with urlrequest.urlopen(req, timeout=0.35) as resp:
            if resp.status == 200:
                payload = json.loads(resp.read().decode("utf-8"))
                names = [str(m.get("name", "")) for m in payload.get("models", []) if m.get("name")]
                if names:
                    provider = "ollama"
                    model = preferred if (preferred and preferred in names) else names[0]
    except Exception:
        pass

    # 2. Fallback: LM Studio u otro servidor OpenAI-compatible local (http://127.0.0.1:1234/v1)
    if not provider:
        oai_url = os.environ.get("LOCAL_OPENAI_URL", "http://127.0.0.1:1234/v1").rstrip("/")
        try:
            req = urlrequest.Request(f"{oai_url}/models", method="GET")
            with urlrequest.urlopen(req, timeout=0.35) as resp:
                if resp.status == 200:
                    payload = json.loads(resp.read().decode("utf-8"))
                    names = [str(m.get("id", "")) for m in payload.get("data", []) if m.get("id")]
                    if names:
                        provider = "lmstudio"
                        model = preferred if (preferred and preferred in names) else names[0]
        except Exception:
            pass

    _LLM_CACHE["ts"] = now
    _LLM_CACHE["provider"] = provider
    _LLM_CACHE["model"] = model
    return provider, model


def get_assistant_status() -> dict[str, Any]:
    provider, model = _detect_local_llm()
    if provider == "ollama" and model:
        label = f"Ollama Local ({model})"
        engine = f"ollama:{model}"
    elif provider == "lmstudio" and model:
        label = f"LLM Local ({model})"
        engine = f"lmstudio:{model}"
    else:
        label = "IA Local KRONOS · SQLite en vivo"
        engine = "kronos-local-ai"
    return {
        "engine": engine,
        "label": label,
        "ollama_available": bool(provider),
        "model": model,
    }


def _strip_greeting_prefix(q_norm: str) -> tuple[bool, str]:
    match = _GREETING_RE.match(q_norm)
    if not match:
        return False, q_norm
    remainder = q_norm[match.end() :].strip(" ?!.,;:")
    return True, remainder


def _find_matching_materials(
    question: str, materials: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    q_norm = _norm(question)
    sku_hits = [m for m in materials if _norm(m["material_id"]) in q_norm]
    if sku_hits:
        return sku_hits[:3]

    tokens = [
        t
        for t in re.findall(r"[a-z0-9]{3,}", q_norm)
        if t not in _CONVERSATIONAL_STOPWORDS
    ]
    if not tokens:
        return []

    scored: list[tuple[int, dict[str, Any]]] = []
    for m in materials:
        haystack = _norm(
            f"{m['nombre']} {m['categoria']} {m['area_operativa']} {m.get('tag_equipo', '')}"
        )
        score = sum(1 for tok in tokens if tok in haystack)
        if score > 0:
            scored.append((score, m))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [m for _, m in scored[:3]]


def _list_warehouse_movements(
    conn: sqlite3.Connection, warehouse: str | None = None, limit: int = 5
) -> list[dict[str, Any]]:
    if warehouse and warehouse != "ALL":
        rows = conn.execute(
            """
            SELECT mv.* FROM movements mv
            JOIN materials m ON m.material_id = mv.material_id
            WHERE m.bodega = ?
            ORDER BY mv.id DESC LIMIT ?
            """,
            (warehouse, limit),
        ).fetchall()
    else:
        rows = conn.execute(
            "SELECT * FROM movements ORDER BY id DESC LIMIT ?",
            (limit,),
        ).fetchall()
    return [dict(r) for r in rows]


def _extract_sku_from_history(
    history: list[dict[str, str]] | None, materials: list[dict[str, Any]]
) -> dict[str, Any] | None:
    if not history:
        return None
    by_norm_id = {_norm(m["material_id"]): m for m in materials}
    for msg in reversed(history):
        txt_norm = _norm(msg.get("text", ""))
        for sku_norm, mat in by_norm_id.items():
            if sku_norm in txt_norm:
                return mat
    return None


def _build_local_response(
    conn: sqlite3.Connection,
    question: str,
    warehouse: str | None,
    history: list[dict[str, str]] | None,
    user_role: str | None,
) -> dict[str, Any]:
    materials = list_materials(conn, warehouse=warehouse)
    if not materials:
        return {
            "answer": "No hay materiales cargados en la bodega seleccionada.",
            "bullets": [],
            "referenced_skus": [],
            "suggested_followups": ["Carga un archivo CSV/Excel o restaura la base oficial."],
            "engine": "kronos-local-ai",
            "intent": "empty",
        }

    ds = get_active_dataset(conn)
    currency = ds.get("currency", "COP") if ds else "COP"
    q_norm = _norm(question)
    has_greeting, q_body = _strip_greeting_prefix(q_norm)
    greet_prefix = "¡Hola! " if has_greeting else ""
    active_query = q_body if (has_greeting and q_body) else q_norm

    kpis = compute_kpis(materials, currency=currency)
    alerts = list_alerts(conn, warehouse=warehouse)
    recent_moves = _list_warehouse_movements(conn, warehouse=warehouse, limit=5)

    class_counts = kpis.get("class_counts") or {}
    on_time_pct = float(ds.get("on_time_delivery_pct", 0.0) if ds else kpis.get("on_time_delivery_pct", 0.0))
    pending_plans = int(ds.get("pending_plans_count", 0) if ds else kpis.get("pending_plans_count", 0))
    bodegas_count = len({m["bodega"] for m in materials if m.get("bodega")})

    # 1. Saludo puro ("Hola", "Buenas tardes, ¿cómo estás?")
    if has_greeting and (not q_body or _HOW_ARE_YOU_RE.match(q_body)):
        role_hint = (
            "Estoy listo para ayudarte en piso con ubicaciones, retiros y stock."
            if user_role == "warehouse"
            else "Estoy conectado en vivo al inventario y al motor KRONOS MRO."
        )
        semaphore = (
            f"tenemos {kpis['critical_count']} SKUs en riesgo crítico"
            if kpis["critical_count"] > 0
            else "la operación está sin quiebres críticos activos"
        )
        bullets = [
            f"Portafolio monitoreado: {kpis['total_skus']} SKUs en {bodegas_count} bodega(s) activas.",
            f"Estado actual: {kpis['critical_count']} críticos, {kpis['warning_count']} preventivos y {kpis['overstock_count']} en sobrestock.",
            f"Alertas activas de bodega: {len(alerts)} · Planes D/E pendientes: {pending_plans}.",
        ]
        return {
            "answer": f"¡Hola! Qué gusto saludarte. {role_hint} Ahora mismo {semaphore}. ¿Qué quieres revisar?",
            "bullets": bullets,
            "referenced_skus": [m["material_id"] for m in materials[:2]],
            "suggested_followups": [
                "¿Cómo va la bodega hoy?",
                "¿Qué repuestos están críticos o sin stock?",
                "¿Qué materiales tienen sobrestock?",
            ],
            "engine": "kronos-local-ai",
            "intent": "greeting",
        }

    # 2. Agradecimientos y despedidas
    if any(k in active_query for k in ("gracias", "muchas gracias", "chao", "adios", "hasta luego", "nos vemos")):
        return {
            "answer": "¡Con gusto! Aquí sigo conectado en vivo a la bodega para cuando necesites revisar cualquier repuesto, ubicación o compra.",
            "bullets": [
                f"Resumen rápido: {kpis['critical_count']} SKUs críticos y {len(alerts)} alerta(s) activa(s).",
            ],
            "referenced_skus": [],
            "suggested_followups": [
                "¿Cómo va la bodega hoy?",
                "¿Qué alertas o movimientos recientes hay?",
            ],
            "engine": "kronos-local-ai",
            "intent": "thanks_farewell",
        }

    # 3. Identidad / ayuda ("¿Quién eres?", "¿Qué puedes hacer?")
    if any(k in active_query for k in ("quien eres", "que eres", "que puedes hacer", "que sabes hacer", "como funcionas", "ayuda")):
        sample_sku = materials[0]["material_id"]
        return {
            "answer": (
                f"{greet_prefix}Soy tu Asistente IA local de Repuestos a Tiempo (KRONOS MRO), conectado directamente "
                f"a la base SQLite de la bodega (sin depender de internet ni claves externas)."
            ),
            "bullets": [
                "Diagnóstico general: pregúntame cómo va la bodega, alertas recientes, proveedores o planes de mantenimiento.",
                f"Consultas de piso: ubica cualquier SKU y simula retiros (ej. '¿Dónde está {sample_sku} y qué pasa si me llevo 1?').",
                "Analítica operativa: consulta clases A/B/C/D/E, correlaciones de montaje entre materiales, quiebres ocultos ERP y sobrestock.",
            ],
            "referenced_skus": [sample_sku],
            "suggested_followups": [
                "¿Cómo va la bodega hoy?",
                f"¿Dónde está {sample_sku} y qué pasa si me llevo 1?",
                "¿Cómo van las entregas de proveedores y planes D/E?",
            ],
            "engine": "kronos-local-ai",
            "intent": "identity_help",
        }

    # 4. Estado general de la bodega ("¿Cómo va la bodega?", "dame un resumen", "cuéntame todo eso")
    has_specific_topic = any(
        k in active_query
        for k in ("proveedor", "entrega", "plan", "planes", "parada", "clase ", "sobrestock", "oculto", "alerta", "movimiento", "agotado", "sin stock", "correlacion", "depende", "montaje", "kit")
    )
    if not has_specific_topic and (
        re.search(r"\bcomo va\b", active_query)
        or any(
            k in active_query
            for k in (
                "como esta la bodega",
                "como esta el inventario",
                "como estan los repuestos",
                "como esta todo",
                "como estamos",
                "como van las cosas",
                "resumen",
                "panorama",
                "diagnostico",
                "situacion",
                "estado general",
                "cuentame de la bodega",
                "todo eso",
            )
        )
    ):
        optimal_count = max(
            0,
            kpis["total_skus"] - kpis["critical_count"] - kpis["warning_count"] - kpis["overstock_count"],
        )
        if kpis["critical_count"] >= 10:
            semaphore = "Atención Prioritaria (riesgo operativo elevado)"
        elif kpis["critical_count"] > 0:
            semaphore = "Seguimiento Preventivo (requiere compras focalizadas)"
        else:
            semaphore = "Operación Estable"

        transit_skus = sum(1 for m in materials if int(m.get("stock_transito") or 0) > 0)
        bullets = [
            f"Salud del inventario: {kpis['critical_count']} críticos ({kpis['vital_critical_count']} Vitales), {kpis['warning_count']} preventivos, {optimal_count} óptimos y {kpis['overstock_count']} en sobrestock.",
            f"Reposición y tránsito: {transit_skus} SKUs con unidades en tránsito · {kpis['vital_protected_count']}/{kpis['vital_total_count']} ítems Vitales cubiertos.",
        ]
        if class_counts:
            bullets.append(
                f"Operación oficial Ecopetrol: entregas a tiempo {on_time_pct:.1f}% · Planes D/E pendientes: {pending_plans} · Clases B:{class_counts.get('B', 0)}, A:{class_counts.get('A', 0)}, C:{class_counts.get('C', 0)}, D:{class_counts.get('D', 0)}, E:{class_counts.get('E', 0)}."
            )
        if alerts:
            bullets.append(f"Alertas activas en bodega ({len(alerts)}): {alerts[0]['message']}")
        elif recent_moves:
            mv = recent_moves[0]
            verb = "Salida" if mv["movement_type"] == "out" else "Entrada"
            bullets.append(
                f"Último movimiento en piso: {verb} de {mv['quantity']} uds de {mv['material_id']} por {mv['operator']} ({mv['created_at']})."
            )

        top_refs = [m["material_id"] for m in materials[:3]]
        return {
            "answer": (
                f"{greet_prefix}La bodega está en estado «{semaphore}» con {kpis['total_skus']} repuestos monitoreados "
                f"y {kpis['vital_protected_count']}/{kpis['vital_total_count']} ítems Vitales cubiertos."
            ),
            "bullets": bullets,
            "referenced_skus": top_refs,
            "suggested_followups": [
                "¿Qué repuestos están críticos o sin stock?",
                "¿Cómo van las entregas de proveedores y planes D/E?",
                "¿Qué materiales tienen sobrestock?",
            ],
            "engine": "kronos-local-ai",
            "intent": "warehouse_status",
        }

    # 5. Alertas y movimientos recientes
    if any(k in active_query for k in ("alerta", "movimiento", "salidas", "entradas", "actividad")):
        bullets: list[str] = []
        refs: list[str] = []
        for al in alerts[:3]:
            bullets.append(f"[Alerta] {al['material_id']}: {al['message']} ({al['created_at']})")
            refs.append(al["material_id"])
        for mv in recent_moves[:3]:
            verb = "Salida (-)" if mv["movement_type"] == "out" else "Entrada (+)"
            bullets.append(
                f"[Movimiento] {mv['material_id']} · {verb} {mv['quantity']} uds · OT {mv.get('work_order') or 'N/A'} · {mv['operator']}"
            )
            if mv["material_id"] not in refs:
                refs.append(mv["material_id"])
        if not bullets:
            bullets = ["Sin alertas pendientes ni movimientos manuales registrados en esta sesión."]
        return {
            "answer": f"{greet_prefix}Hay {len(alerts)} alerta(s) activa(s) desde piso y {len(recent_moves)} movimiento(s) reciente(s) registrados en SQLite.",
            "bullets": bullets,
            "referenced_skus": refs[:4],
            "suggested_followups": [
                "¿Cómo va la bodega hoy?",
                "¿Qué repuestos están críticos o sin stock?",
            ],
            "engine": "kronos-local-ai",
            "intent": "alerts_movements",
        }

    # 6. Planes programados D/E y paradas de planta
    if any(k in active_query for k in ("plan", "planes", "parada", "mantenimiento", "proyecto", "programado")):
        planned = sorted(
            [m for m in materials if int(m.get("planned_qty") or 0) > 0 or m.get("ecopetrol_class") in ("D", "E")],
            key=lambda x: int(x.get("planned_qty") or 0),
            reverse=True,
        )
        if not planned:
            return {
                "answer": f"{greet_prefix}No hay planes de mantenimiento D/E pendientes en el dataset cargado.",
                "bullets": [],
                "referenced_skus": [],
                "suggested_followups": ["¿Cómo va la bodega hoy?"],
                "engine": "kronos-local-ai",
                "intent": "plans_maintenance",
            }
        shortage_plans = [
            m for m in planned if m.get("net_position", m["stock_actual"]) < int(m.get("planned_qty") or 0)
        ]
        top_p = planned[:4]
        return {
            "answer": (
                f"{greet_prefix}Hay {pending_plans or len(planned)} planes pendientes (Clases D/E). "
                f"{len(shortage_plans)} de los materiales planificados presentan déficit frente a su requerimiento programado."
            ),
            "bullets": [
                f"{m['material_id']} (Clase {m.get('ecopetrol_class') or m['abc_class']} · {m.get('plan_type') or 'Plan'}): "
                f"Stock neto {m.get('net_position', m['stock_actual'])} uds vs Plan {int(m.get('planned_qty') or 0)} uds "
                f"(fecha {m.get('next_plan_date') or 'N/A'})."
                for m in top_p
            ],
            "referenced_skus": [m["material_id"] for m in top_p],
            "suggested_followups": [
                "¿Cómo están los materiales clase E?",
                "¿Cómo van las entregas de proveedores?",
            ],
            "engine": "kronos-local-ai",
            "intent": "plans_maintenance",
        }

    # 7. Proveedores / entregas a tiempo / lead time
    if any(k in active_query for k in ("proveedor", "entrega", "retraso", "lead time", "demora", "tardanza")):
        avg_lt = sum(float(m["lead_time_dias"]) for m in materials) / max(1, len(materials))
        slowest = sorted(materials, key=lambda x: (x["status"] == "critical", x["lead_time_dias"]), reverse=True)[:3]
        return {
            "answer": (
                f"{greet_prefix}El cumplimiento histórico de entregas a tiempo de proveedores es de {on_time_pct:.1f}% "
                f"con un Lead Time promedio de {avg_lt:.0f} días."
            ),
            "bullets": [
                f"{m['material_id']} ({m['nombre']}): Lead Time {m['lead_time_dias']} días (±{m.get('lead_time_std_days', 0):.0f}d desv.) · Stock {m['stock_actual']} vs ROP {m['rop']} uds."
                for m in slowest
            ],
            "referenced_skus": [m["material_id"] for m in slowest],
            "suggested_followups": [
                "¿Qué repuestos tienen quiebre oculto frente al ERP?",
                "¿Qué repuestos están críticos o sin stock?",
            ],
            "engine": "kronos-local-ai",
            "intent": "suppliers_leadtime",
        }

    # 8. Filtro por clase oficial Ecopetrol (A/B/C/D/E) o códigos nuevos
    class_match = re.search(r"\bclase\s+([abcde])\b", active_query)
    if class_match or "codigos nuevos" in active_query or "codigo nuevo" in active_query:
        if class_match:
            cls = class_match.group(1).upper()
            subset = [m for m in materials if (m.get("ecopetrol_class") or "").upper() == cls]
            rule_notes = {
                "B": "Prioridad máxima en seguridad y medio ambiente; nunca se descartan automáticamente.",
                "A": "Continuidad operativa y confiabilidad; protegidos contra sobre-descarte.",
                "C": "Mantenimiento y rotación general; control fino de máximos y costos.",
                "D": "Planes específicos y proyectos; se apalancan en fechas y cantidades programadas.",
                "E": "Paradas de planta programadas; se dimensionan según fechas futuras de parada.",
            }
            label = f"Clase {cls} ({rule_notes.get(cls, '')})"
        else:
            cls = "Nuevo"
            subset = [m for m in materials if (m.get("tipo_codigo") or "").lower() == "nuevo"]
            label = "Códigos Nuevos (RCA inicial = 10% × cantidad instalada)"

        crit_sub = [m for m in subset if m["status"] == "critical"]
        top_sub = subset[:4]
        return {
            "answer": (
                f"{greet_prefix}En {label} hay {len(subset)} materiales: {len(crit_sub)} en estado crítico."
            ),
            "bullets": [
                f"{m['material_id']} ({m['nombre']}): stock {m['stock_actual']} uds vs ROP {m['rop']} uds · {m['status_label']}."
                for m in top_sub
            ]
            or ["No hay ítems en esta categoría dentro del filtro actual."],
            "referenced_skus": [m["material_id"] for m in top_sub],
            "suggested_followups": [
                f"¿Por qué recomiendas pedir {top_sub[0]['material_id']}?" if top_sub else "¿Cómo va la bodega hoy?",
                "¿Cómo van los planes D/E pendientes?",
            ],
            "engine": "kronos-local-ai",
            "intent": "ecopetrol_class",
        }

    # 9. Agotados / sin stock / más caros / resumen por bodega
    if any(k in active_query for k in ("agotado", "sin stock", "cero stock", "stock en cero")):
        zeros = [m for m in materials if int(m["stock_actual"]) == 0]
        top_z = zeros[:4]
        return {
            "answer": (
                f"{greet_prefix}Hay {len(zeros)} repuestos con stock físico en cero (0 uds) en la selección actual."
            ),
            "bullets": [
                f"{m['material_id']} ({m['nombre']}): tránsito {m.get('stock_transito', 0)} uds · ROP {m['rop']} · {m['deadline_label']}."
                for m in top_z
            ]
            or ["Ningún repuesto está en stock 0 en este momento."],
            "referenced_skus": [m["material_id"] for m in top_z],
            "suggested_followups": ["¿Cómo va la bodega hoy?"],
            "engine": "kronos-local-ai",
            "intent": "stockout_ranking",
        }

    if any(k in active_query for k in ("correlacion", "relacionad", "depende", "montaje", "kit")):
        from app.services.impact_graph import RELATION_LABELS, ensure_material_correlations_seeded

        ensure_material_correlations_seeded(conn)
        matches = _find_matching_materials(question, materials)
        if not matches:
            remembered = _extract_sku_from_history(history, materials)
            if remembered:
                matches = [remembered]
        mat_map = {m["material_id"]: m for m in materials}
        if matches:
            primary = matches[0]
            sku = primary["material_id"]
            rows = conn.execute(
                """
                SELECT source_sku, target_sku, relation_type, required_qty, note
                FROM material_correlations
                WHERE source_sku = ? OR target_sku = ?
                LIMIT 6
                """,
                (sku, sku),
            ).fetchall()
            if rows:
                bullets = []
                refs = [sku]
                for r in rows:
                    if r["source_sku"] == sku:
                        other = mat_map.get(r["target_sku"])
                        if not other:
                            continue
                        rel_lbl = RELATION_LABELS.get(r["relation_type"], r["relation_type"])
                        req = int(r["required_qty"]) if float(r["required_qty"]).is_integer() else r["required_qty"]
                        bullets.append(
                            f"Requiere {req} {other['unidad_medida']} de {other['material_id']} ({other['nombre']}) · Stock actual: {other['stock_actual']} · {rel_lbl}."
                        )
                        refs.append(other["material_id"])
                    else:
                        other = mat_map.get(r["source_sku"])
                        if not other:
                            continue
                        bullets.append(
                            f"Es requerido por {other['material_id']} ({other['nombre']}) · Stock del padre: {other['stock_actual']} {other['unidad_medida']}."
                        )
                        refs.append(other["material_id"])
                return {
                    "answer": f"{greet_prefix}{primary['nombre']} ({sku}) tiene {len(bullets)} correlación(es) de montaje y equipo registradas:",
                    "bullets": bullets,
                    "referenced_skus": list(dict.fromkeys(refs))[:5],
                    "suggested_followups": [
                        f"¿Dónde está {sku}?",
                        "¿Cómo va la bodega hoy?",
                    ],
                    "engine": "kronos-local-ai",
                    "intent": "material_correlations",
                }

    # 10. Quiebres ocultos / benchmark ERP tradicional
    if any(k in active_query for k in ("oculto", "invisible", "erp", "benchmark", "antes", "despues")):
        hidden = [m for m in materials if m.get("static_erp_vulnerability") == "QUIEBRE_OCULTO"]
        if hidden:
            top = hidden[:3]
            return {
                "answer": (
                    f"{greet_prefix}El motor KRONOS MRO detectó {len(hidden)} quiebres críticos invisibles para un ERP tradicional "
                    f"con promedios simples (SMA-3)."
                ),
                "bullets": [
                    f"{m['material_id']} ({m['nombre']}): ERP fija ROP={m['static_erp_rop']} uds vs Motor MRO ROP={m['rop']} uds "
                    f"(stock neto {m.get('net_position', m['stock_actual'])} uds)."
                    for m in top
                ],
                "referenced_skus": [m["material_id"] for m in top],
                "suggested_followups": [
                    f"¿Por qué recomiendas pedir {top[0]['material_id']}?",
                    "¿Qué materiales tienen sobrestock?",
                ],
                "engine": "kronos-local-ai",
                "intent": "hidden_stockouts",
            }

    # 11. Sobrestock (solo unidades y cobertura, sin montos)
    if any(k in active_query for k in ("sobrestock", "exceso", "muerto", "dead", "sin giro")):
        over = sorted(
            [m for m in materials if m["status"] == "overstock"],
            key=lambda x: int(x.get("excess_units") or x["stock_actual"]),
            reverse=True,
        )
        if not over:
            return {
                "answer": f"{greet_prefix}No se detectan materiales en sobrestock crítico bajo los parámetros actuales.",
                "bullets": [f"Total SKUs analizados: {kpis['total_skus']}."],
                "referenced_skus": [],
                "suggested_followups": ["¿Qué repuestos críticos están en riesgo esta semana?"],
                "engine": "kronos-local-ai",
                "intent": "overstock",
            }
        top = over[:3]
        bullets = [
            f"{m['material_id']} ({m['nombre']}): {m['stock_actual']} {m['unidad_medida']} en {m['ubicacion']} "
            f"(máximo óptimo {m['max_optimal_stock']} uds, exceso {m.get('excess_units', 0)} uds)."
            for m in top
        ]
        return {
            "answer": (
                f"{greet_prefix}Detecté {len(over)} materiales en sobrestock por encima de su máximo óptimo. "
                f"El mayor excedente en unidades corresponde a {top[0]['nombre']} ({top[0]['material_id']})."
            ),
            "bullets": bullets,
            "referenced_skus": [m["material_id"] for m in top],
            "suggested_followups": [
                f"¿Dónde está ubicado {top[0]['material_id']}?",
                "¿Qué repuestos tienen quiebre oculto frente al ERP?",
            ],
            "engine": "kronos-local-ai",
            "intent": "overstock",
        }

    # 12. Backtesting / modelo / precisión
    if any(k in active_query for k in ("modelo", "precision", "croston", "backtest", "promedio", "binomial", "poisson")):
        return {
            "answer": (
                f"{greet_prefix}El motor selecciona automáticamente Croston-SBA, TSB o Holt amortiguado según ADI/CV² y calcula ROP con "
                f"cuantiles Poisson Compuesto / Binomial Negativa. Logra {kpis['avg_accuracy_pct']:.1f}% de precisión "
                f"(-{kpis['avg_mae_reduction_pct']:.1f}% MAE vs promedio móvil tradicional)."
            ),
            "bullets": [
                "Demanda Intermitente / Lumpy -> Croston-SBA + Cuantil Discreto Binomial Negativa.",
                "Demanda Obsoleta / Sin Giro -> TSB con decaimiento de probabilidad p_t.",
                "Demanda Regular -> Holt Amortiguado + Gaussiana Bivariada (Demanda + Lead Time).",
            ],
            "referenced_skus": [m["material_id"] for m in materials[:2]],
            "suggested_followups": [
                "¿Qué repuestos tienen quiebre oculto frente al ERP?",
                "¿Qué materiales tienen sobrestock?",
            ],
            "engine": "kronos-local-ai",
            "intent": "model_accuracy",
        }

    # 13. Consulta específica de SKU (directo o por contexto de conversación)
    matches = _find_matching_materials(question, materials)
    if not matches and any(
        k in active_query
        for k in ("por que", "porque", "recomienda", "pedir", "ese", "esa", "mismo", "misma", "llevo", "retiro", "ubicacion", "donde", "pedirlo", "sacarlo")
    ):
        remembered = _extract_sku_from_history(history, materials)
        if remembered:
            matches = [remembered]

    qty_match = re.search(r"(?:llevo|retiro|saco|tomo|necesito)\s+(\d+)", active_query)
    asked_qty = int(qty_match.group(1)) if qty_match else 1

    if matches:
        primary = matches[0]
        impact = evaluate_movement_impact(primary, mode="out", qty=asked_qty)

        if any(k in active_query for k in ("por que", "porque", "recomienda", "pedir", "rop", "seguro", "pedirlo")):
            expl = primary.get("explanation") or {}
            answer = (
                f"{greet_prefix}Para {primary['nombre']} ({primary['material_id']}) recomiendo "
                + (
                    f"pedir {primary['order_qty']} {primary['unidad_medida']} antes de '{primary['deadline_label']}'."
                    if primary["order_qty"] > 0
                    else "no emitir compra en este ciclo."
                )
            )
            bullets = [
                f"Clasificación ABC-XYZ × VED: {primary['matrix_label']} (nivel de servicio {primary['service_level'] * 100:.1f}%).",
                expl.get("why_model") or f"Modelo aplicado: {primary['model_used']} (patrón {primary['pattern']}).",
                expl.get("why_quantity")
                or f"Stock físico: {primary['stock_actual']} uds (Tránsito: {primary.get('stock_transito', 0)}) | ROP: {primary['rop']} uds.",
                expl.get("consequence_if_ignored") or primary["reason"],
            ]
        else:
            answer = (
                f"{greet_prefix}{primary['nombre']} ({primary['material_id']}) está ubicado en "
                f"{primary['bodega']} · {primary['ubicacion']}."
            )
            bullets = [
                f"Stock físico: {primary['stock_actual']} {primary['unidad_medida']} (Tránsito: {primary.get('stock_transito', 0)} · ROP: {primary['rop']} uds).",
                f"Criticidad y matriz: {primary['matrix_label']} · Estado: {primary['status_label']}.",
                f"Simulación si retiras {asked_qty} ud(s): {impact.message}",
            ]
            if len(matches) > 1:
                others = ", ".join(f"{m['material_id']} ({m['ubicacion']})" for m in matches[1:])
                bullets.append(f"Coincidencias relacionadas: {others}.")

        return {
            "answer": answer,
            "bullets": bullets,
            "referenced_skus": [m["material_id"] for m in matches],
            "suggested_followups": [
                f"¿Por qué recomiendas pedir {primary['material_id']}?",
                "¿Cómo va la bodega hoy?",
            ],
            "engine": "kronos-local-ai",
            "intent": "material_detail",
        }

    # 14. Pregunta explícita por urgentes / críticos / qué pedir
    if any(k in active_query for k in ("critico", "urgente", "quiebre", "riesgo", "que pedir", "que comprar", "orden", "ordenes")):
        crit = [m for m in materials if m["status"] in ("critical", "warning")]
        if crit:
            top_crit = crit[:4]
            bullets = [
                f"{m['material_id']} ({m['nombre']}): stock {m['stock_actual']} uds (+{m.get('stock_transito', 0)} tráns.) vs ROP {m['rop']} uds -> "
                f"Pedir {m['order_qty']} uds ({m['deadline_label']}) · Ubicación {m['ubicacion']}."
                for m in top_crit
            ]
            return {
                "answer": (
                    f"{greet_prefix}Hay {kpis['critical_count']} materiales en estado crítico ({kpis['vital_critical_count']} Vitales) "
                    f"y {kpis['warning_count']} preventivos que requieren reposición."
                ),
                "bullets": bullets,
                "referenced_skus": [m["material_id"] for m in top_crit],
                "suggested_followups": [
                    f"¿Dónde está {top_crit[0]['material_id']} y qué pasa si me llevo 1?",
                    "¿Qué materiales tienen sobrestock?",
                ],
                "engine": "kronos-local-ai",
                "intent": "critical_orders",
            }
        return {
            "answer": (
                f"{greet_prefix}La bodega tiene {kpis['total_skus']} repuestos monitoreados sin quiebres críticos activos "
                f"y {kpis['overstock_count']} en sobrestock."
            ),
            "bullets": [f"Primer ítem por riesgo: {materials[0]['material_id']} ({materials[0]['nombre']})."],
            "referenced_skus": [materials[0]["material_id"]],
            "suggested_followups": ["¿Cómo va la bodega hoy?"],
            "engine": "kronos-local-ai",
            "intent": "critical_orders",
        }

    # 15. Fallback conversacional natural
    top_sku = materials[0]["material_id"]
    return {
        "answer": (
            f"{greet_prefix}Puedo darte información en tiempo real sobre esta bodega ({kpis['total_skus']} SKUs, "
            f"{kpis['critical_count']} críticos). "
            f"Cuéntame qué deseas consultar o elige una opción:"
        ),
        "bullets": [
            f"Estado rápido: {kpis['critical_count']} críticos, {kpis['warning_count']} preventivos y {kpis['overstock_count']} en sobrestock.",
            f"Puedes preguntarme por un SKU (ej. {top_sku}), por alertas recientes, entregas de proveedores o clases A/B/C/D/E.",
        ],
        "referenced_skus": [top_sku],
        "suggested_followups": [
            "¿Cómo va la bodega hoy?",
            "¿Qué repuestos están críticos o sin stock?",
            "¿Cómo van las entregas de proveedores y planes D/E?",
        ],
        "engine": "kronos-local-ai",
        "intent": "general_fallback",
    }


def _try_ollama_chat(
    conn: sqlite3.Connection,
    question: str,
    warehouse: str | None,
    history: list[dict[str, str]] | None,
    base_result: dict[str, Any],
) -> dict[str, Any]:
    provider, model = _detect_local_llm()
    if not provider or not model:
        return base_result

    materials = list_materials(conn, warehouse=warehouse)
    ds = get_active_dataset(conn)
    currency = ds.get("currency", "COP") if ds else "COP"
    kpis = compute_kpis(materials, currency=currency)
    alerts = list_alerts(conn, warehouse=warehouse)[:4]
    recent_moves = _list_warehouse_movements(conn, warehouse=warehouse, limit=4)

    top_crit = [m for m in materials if m["status"] in ("critical", "warning")][:8]
    top_over = sorted(
        [m for m in materials if m["status"] == "overstock"],
        key=lambda x: x["immobilized_capital"],
        reverse=True,
    )[:4]
    class_counts = kpis.get("class_counts") or {}

    crit_summary = "; ".join(
        f"{m['material_id']}({m['nombre']}, {m['ubicacion']}, stock={m['stock_actual']}, ROP={m['rop']}, pedir={m['order_qty']})"
        for m in top_crit
    ) or "Ninguno"
    over_summary = "; ".join(
        f"{m['material_id']}({m['nombre']}, stock={m['stock_actual']}, max={m['max_optimal_stock']}, exceso={m.get('excess_units', 0)})"
        for m in top_over
    ) or "Ninguno"
    moves_summary = "; ".join(
        f"{mv['material_id']}({mv['movement_type']} {mv['quantity']} uds, {mv['operator']})"
        for mv in recent_moves
    ) or "Sin movimientos"

    context_lines = [
        f"Dataset: {ds['name'] if ds else 'Bodega'} | SKUs: {kpis['total_skus']}",
        f"Críticos: {kpis['critical_count']} (Vitales: {kpis['vital_critical_count']}) | Preventivos: {kpis['warning_count']} | Sobrestock: {kpis['overstock_count']}",
        f"Clases Ecopetrol: B={class_counts.get('B', 0)}, A={class_counts.get('A', 0)}, C={class_counts.get('C', 0)}, D={class_counts.get('D', 0)}, E={class_counts.get('E', 0)}",
        f"Entregas proveedor a tiempo: {kpis.get('on_time_delivery_pct', 0):.1f}% | Planes D/E pendientes: {kpis.get('pending_plans_count', 0)}",
        f"Top críticos: {crit_summary}",
        f"Top sobrestock: {over_summary}",
        f"Alertas activas ({len(alerts)}): " + ("; ".join(a["message"] for a in alerts) if alerts else "Ninguna"),
        f"Últimos movimientos: {moves_summary}",
        f"Respuesta exacta base SQLite: {base_result['answer']} | " + " ; ".join(base_result.get("bullets", [])[:4]),
    ]

    chat_messages: list[dict[str, str]] = [
        {
            "role": "system",
            "content": (
                "Eres KRONOS IA, asistente conversacional local de bodega e inventarios de Repuestos a Tiempo (Ecopetrol / Red Econova). "
                "Responde en español natural, amable y preciso (2 a 4 frases) usando exclusivamente las cifras reales del contexto en vivo. "
                "Nunca inventes códigos SKU ni cifras.\n\nCONTEXTO RAG EN VIVO:\n" + "\n".join(context_lines)
            ),
        }
    ]
    for msg in (history or [])[-4:]:
        role = "assistant" if msg.get("role") == "assistant" else "user"
        txt = (msg.get("text") or "").strip()
        if txt:
            chat_messages.append({"role": role, "content": txt})
    chat_messages.append({"role": "user", "content": question})

    try:
        if provider == "ollama":
            base_url = os.environ.get("LOCAL_LLM_URL", "http://127.0.0.1:11434").rstrip("/")
            body = json.dumps({"model": model, "messages": chat_messages, "stream": False}).encode("utf-8")
            req = urlrequest.Request(
                f"{base_url}/api/chat",
                data=body,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urlrequest.urlopen(req, timeout=20.0) as resp:
                if resp.status == 200:
                    data = json.loads(resp.read().decode("utf-8"))
                    llm_text = str((data.get("message") or {}).get("content", "")).strip()
                    if llm_text:
                        return {**base_result, "answer": llm_text, "engine": f"ollama:{model}"}
        else:
            oai_url = os.environ.get("LOCAL_OPENAI_URL", "http://127.0.0.1:1234/v1").rstrip("/")
            body = json.dumps({"model": model, "messages": chat_messages, "temperature": 0.3}).encode("utf-8")
            req = urlrequest.Request(
                f"{oai_url}/chat/completions",
                data=body,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urlrequest.urlopen(req, timeout=20.0) as resp:
                if resp.status == 200:
                    data = json.loads(resp.read().decode("utf-8"))
                    choices = data.get("choices") or []
                    llm_text = str(((choices[0].get("message") or {}).get("content", "")) if choices else "").strip()
                    if llm_text:
                        return {**base_result, "answer": llm_text, "engine": f"lmstudio:{model}"}
    except Exception:
        pass
    return base_result


def answer_query(
    conn: sqlite3.Connection,
    question: str,
    warehouse: str | None = None,
    history: list[dict[str, str]] | None = None,
    user_role: str | None = None,
) -> dict[str, Any]:
    base_result = _build_local_response(
        conn,
        question=question,
        warehouse=warehouse,
        history=history,
        user_role=user_role,
    )
    return _try_ollama_chat(
        conn,
        question=question,
        warehouse=warehouse,
        history=history,
        base_result=base_result,
    )
