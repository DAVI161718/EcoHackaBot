"""Motor de Grafo de Correlación entre Materiales, Dependencias de Montaje y Simulación Operativa."""
from __future__ import annotations

from collections import deque
from datetime import datetime, timezone
import json
import math
import re
import sqlite3
import time
from typing import Any

from app.db import get_active_dataset, get_material, list_materials

RELATION_LABELS: dict[str, str] = {
    "MONTAJE_CONJUNTO": "Requiere para montaje",
    "COMPLEMENTO_MANTENIMIENTO": "Complemento mantenimiento",
    "EQUIPO_COMPARTIDO": "Mismo equipo / sistema",
    "SUSTITUTO_TECNICO": "Sustituto técnico",
}

ROLE_LABELS: dict[str, str] = {
    "TUBERIA_CONDUCCION": "Tubería / Conducción",
    "VALVULA": "Válvula / Control de Flujo",
    "BOMBA": "Bomba / Impulsión",
    "MOTOR_ROTATIVO": "Motor / Compresor / Ventilador",
    "ACTUADOR": "Actuador / Accionamiento",
    "FIJACION": "Tornillería / Fijación",
    "SELLO_JUNTA": "Sello / Junta / Empaque",
    "RODAMIENTO_ACOPLE": "Rodamiento / Acople",
    "INSTRUMENTO_CONTROL": "Instrumentación / Protección",
    "FILTRO_CONSUMIBLE": "Filtración / Consumible",
    "GENERAL": "Repuesto General",
}

# Reglas deterministas de dependencia física (material principal -> materiales dependientes)
ASSEMBLY_RULES: list[tuple[str, str, str, float, str]] = [
    ("TUBERIA_CONDUCCION", "FIJACION", "MONTAJE_CONJUNTO", 4.0, "Tornillería / pernos de fijación para montaje de tubería o brida"),
    ("TUBERIA_CONDUCCION", "SELLO_JUNTA", "MONTAJE_CONJUNTO", 2.0, "Juntas / empaques de estanqueidad en uniones de tubería"),
    ("TUBERIA_CONDUCCION", "VALVULA", "EQUIPO_COMPARTIDO", 1.0, "Válvula de línea / seccionamiento asociada"),
    ("VALVULA", "FIJACION", "MONTAJE_CONJUNTO", 4.0, "Tornillos / pernos de brida para montar válvula"),
    ("VALVULA", "SELLO_JUNTA", "MONTAJE_CONJUNTO", 2.0, "Juntas o sellos de cierre requeridos al instalar válvula"),
    ("VALVULA", "ACTUADOR", "COMPLEMENTO_MANTENIMIENTO", 1.0, "Actuador / kit de accionamiento de válvula"),
    ("VALVULA", "INSTRUMENTO_CONTROL", "EQUIPO_COMPARTIDO", 1.0, "Transmisor o lazo de control asociado a válvula"),
    ("BOMBA", "SELLO_JUNTA", "COMPLEMENTO_MANTENIMIENTO", 1.0, "Sello mecánico o empaque requerido al intervenir bomba"),
    ("BOMBA", "RODAMIENTO_ACOPLE", "COMPLEMENTO_MANTENIMIENTO", 2.0, "Rodamientos / acople del conjunto de bomba"),
    ("BOMBA", "FIJACION", "MONTAJE_CONJUNTO", 4.0, "Pernos de anclaje y carcasa en montaje de bomba"),
    ("MOTOR_ROTATIVO", "RODAMIENTO_ACOPLE", "COMPLEMENTO_MANTENIMIENTO", 2.0, "Rodamiento y acoplamiento del equipo rotativo"),
    ("MOTOR_ROTATIVO", "SELLO_JUNTA", "COMPLEMENTO_MANTENIMIENTO", 1.0, "Sello de eje / retén durante mantenimiento"),
    ("MOTOR_ROTATIVO", "INSTRUMENTO_CONTROL", "EQUIPO_COMPARTIDO", 1.0, "Variador o sensor de protección asociado"),
    ("ACTUADOR", "INSTRUMENTO_CONTROL", "EQUIPO_COMPARTIDO", 1.0, "Módulo o sensor de posicionamiento"),
    ("FILTRO_CONSUMIBLE", "SELLO_JUNTA", "MONTAJE_CONJUNTO", 1.0, "Empaque / junta de recambio en tapa de filtro"),
    ("FILTRO_CONSUMIBLE", "FIJACION", "MONTAJE_CONJUNTO", 2.0, "Pernos de cierre / sujeción"),
]

EQUIPMENT_KEYWORDS: tuple[tuple[str, str], ...] = (
    ("válvula de control", "Válvula de control"),
    ("valvula de control", "Válvula de control"),
    ("válvula", "Válvula"),
    ("valvula", "Válvula"),
    ("tuber", "Tubería"),
    ("bomba", "Bomba"),
    ("compresor", "Compresor"),
    ("ventilador", "Ventilador"),
    ("motor", "Motor eléctrico"),
    ("intercambiador", "Intercambiador"),
    ("instrumento", "Instrumento de presión"),
    ("sistema de protección", "Sistema de protección"),
    ("sistema de proteccion", "Sistema de protección"),
)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")


def _classify_assembly_role(material: dict[str, Any]) -> str:
    txt = (
        f"{material.get('nombre', '')} {material.get('categoria', '')} "
        f"{material.get('tag_equipo', '')} {material.get('area_operativa', '')}"
    ).lower()
    if any(k in txt for k in ("tubería", "tuberia", "tubo", "brida", "codo", "ducto", "manifold", "cañer", "caner", "manguera")):
        return "TUBERIA_CONDUCCION"
    if any(k in txt for k in ("perno", "tornillo", "tuerca", "espárrago", "esparrago", "arandela", "fijación", "fijacion", "abrazadera")):
        return "FIJACION"
    if any(k in txt for k in ("sello", "junta", "empaque", "empaquet", "o-ring", "oring", "retén", "reten")):
        return "SELLO_JUNTA"
    if any(k in txt for k in ("actuador", "posicionador")):
        return "ACTUADOR"
    if any(k in txt for k in ("válvula", "valvula", "globo", "compuerta", "alivio")):
        return "VALVULA"
    if any(k in txt for k in ("bomba", "impulsor", "cartucho")):
        return "BOMBA"
    if any(k in txt for k in ("rodamiento", "cojinete", "acople", "acoplamiento", "eje", "camisa", "chumacera")):
        return "RODAMIENTO_ACOPLE"
    if any(k in txt for k in ("filtro", "filtrante", "aceite", "lubricante", "grasa")):
        return "FILTRO_CONSUMIBLE"
    if any(k in txt for k in ("sensor", "transmisor", "detector", "termopar", "protección", "proteccion", "variador", "relé", "rele", "instrument", "módulo", "modulo")):
        return "INSTRUMENTO_CONTROL"
    if any(k in txt for k in ("motor", "ventilador", "compresor", "turbina", "soplador")):
        return "MOTOR_ROTATIVO"
    return "GENERAL"


def _extract_equipment_family(material: dict[str, Any]) -> str:
    tag = str(material.get("tag_equipo") or "")
    area = str(material.get("area_operativa") or "")
    name = str(material.get('nombre') or "")
    combined = f"{tag} {area} {name}".lower()
    for kw, label in EQUIPMENT_KEYWORDS:
        if kw in combined:
            return label
    if "·" in tag:
        suffix = tag.split("·")[-1].strip()
        if suffix:
            return suffix
    return ""


def _status_color(status: str) -> str:
    if status == "critical":
        return "#EF4444"
    if status == "warning":
        return "#F59E0B"
    if status == "overstock":
        return "#3B82F6"
    return "#22C55E"


def _normalize_tokens(text: str) -> set[str]:
    stop = {"de", "la", "el", "en", "para", "con", "y", "a", "del", "np", "s", "und", "kit"}
    words = re.findall(r"[a-z0-9áéíóúñ]+", (text or "").lower())
    return {w for w in words if len(w) > 1 and w not in stop}


def _detect_duplicates_nlp(materials: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Similitud léxica por tokens técnicos para detectar SKUs potencialmente duplicados."""
    dups: list[dict[str, Any]] = []
    tokens_cache = [(m, _normalize_tokens(f"{m['nombre']} {m['categoria']}")) for m in materials]
    seen_pairs: set[tuple[str, str]] = set()
    for i, (m1, t1) in enumerate(tokens_cache):
        if not t1:
            continue
        for j in range(i + 1, min(i + 24, len(tokens_cache))):
            m2, t2 = tokens_cache[j]
            if m1["categoria"] != m2["categoria"] or not t2:
                continue
            inter = len(t1 & t2)
            union = len(t1 | t2)
            if union == 0:
                continue
            jaccard = inter / union
            first_1 = m1["nombre"].split(" ")[0].lower() if m1["nombre"] else ""
            first_2 = m2["nombre"].split(" ")[0].lower() if m2["nombre"] else ""
            prefix_bonus = 0.15 if first_1 and first_1 == first_2 else 0.0
            score = min(0.99, round(0.85 * jaccard + prefix_bonus, 3))
            if score >= 0.68:
                pair_key = tuple(sorted((m1["material_id"], m2["material_id"])))
                if pair_key in seen_pairs:
                    continue
                seen_pairs.add(pair_key)  # type: ignore[arg-type]
                dups.append(
                    {
                        "source_sku": m1["material_id"],
                        "target_sku": m2["material_id"],
                        "score_similitud": score,
                        "criterio": f"Coincidencia técnica {m1['categoria']} ({int(score * 100)}%)",
                    }
                )
    dups.sort(key=lambda d: -d["score_similitud"])
    return dups[:12]


def _pick_best_targets(
    source: dict[str, Any],
    candidates: list[dict[str, Any]],
    limit: int = 2,
) -> list[dict[str, Any]]:
    src_wh = source.get("bodega") or ""
    src_eq = _extract_equipment_family(source)
    ranked = sorted(
        [c for c in candidates if c["material_id"] != source["material_id"]],
        key=lambda c: (
            0 if (src_eq and _extract_equipment_family(c) == src_eq) else 1,
            0 if (c.get("bodega") == src_wh) else 1,
            c["material_id"],
        ),
    )
    return ranked[:limit]


def seed_correlations_for_sku(conn: sqlite3.Connection, sku_id: str) -> int:
    """Genera correlaciones sugeridas para un material recién creado contra el catálogo activo."""
    mats = list_materials(conn)
    target_mat = next((m for m in mats if m["material_id"] == sku_id), None)
    if not target_mat:
        return 0

    by_role: dict[str, list[dict[str, Any]]] = {}
    for m in mats:
        by_role.setdefault(_classify_assembly_role(m), []).append(m)

    role = _classify_assembly_role(target_mat)
    now = _utc_now_iso()
    created = 0

    with conn:
        # 1. Como material padre que requiere otros materiales (ej. tubería -> tornillos/juntas)
        for parent_role, child_role, rel_type, req_qty, note in ASSEMBLY_RULES:
            if parent_role == role and by_role.get(child_role):
                for child in _pick_best_targets(target_mat, by_role[child_role], limit=1):
                    cur = conn.execute(
                        """
                        INSERT OR IGNORE INTO material_correlations (
                            source_sku, target_sku, relation_type, required_qty, note, is_manual, created_at
                        ) VALUES (?, ?, ?, ?, ?, 0, ?)
                        """,
                        (sku_id, child["material_id"], rel_type, req_qty, note, now),
                    )
                    created += cur.rowcount

        # 2. Como material dependiente requerido por ensamblajes existentes (ej. nuevos tornillos -> tuberías/válvulas)
        for parent_role, child_role, rel_type, req_qty, note in ASSEMBLY_RULES:
            if child_role == role and by_role.get(parent_role):
                for parent in _pick_best_targets(target_mat, by_role[parent_role], limit=2):
                    cur = conn.execute(
                        """
                        INSERT OR IGNORE INTO material_correlations (
                            source_sku, target_sku, relation_type, required_qty, note, is_manual, created_at
                        ) VALUES (?, ?, ?, ?, ?, 0, ?)
                        """,
                        (parent["material_id"], sku_id, rel_type, req_qty, note, now),
                    )
                    created += cur.rowcount

    return created


def ensure_material_correlations_seeded(
    conn: sqlite3.Connection, force_reseed: bool = False
) -> None:
    """Sincroniza correlaciones físicas entre materiales sin sobreescribir enlaces manuales."""
    with conn:
        conn.execute(
            """
            DELETE FROM material_correlations
            WHERE source_sku NOT IN (SELECT material_id FROM materials)
               OR target_sku NOT IN (SELECT material_id FROM materials)
            """
        )

    existing_count = conn.execute("SELECT COUNT(*) FROM material_correlations").fetchone()[0]
    if existing_count > 0 and not force_reseed:
        return

    mats = list_materials(conn)
    if len(mats) < 2:
        return

    by_role: dict[str, list[dict[str, Any]]] = {}
    by_eq: dict[str, list[dict[str, Any]]] = {}
    for m in mats:
        r = _classify_assembly_role(m)
        by_role.setdefault(r, []).append(m)
        eq = _extract_equipment_family(m)
        if eq:
            by_eq.setdefault(eq, []).append(m)

    now = _utc_now_iso()
    rows_to_insert: list[tuple[str, str, str, float, str, str]] = []
    seen_pairs: set[tuple[str, str]] = set()

    for m in mats:
        src_sku = m["material_id"]
        src_role = _classify_assembly_role(m)
        added_for_src = 0

        # 1. Reglas de montaje / co-dependencia física
        for parent_role, child_role, rel_type, req_qty, note in ASSEMBLY_RULES:
            if parent_role != src_role:
                continue
            cands = by_role.get(child_role) or []
            if not cands:
                continue
            for child in _pick_best_targets(m, cands, limit=1):
                dst_sku = child["material_id"]
                if dst_sku == src_sku or (src_sku, dst_sku) in seen_pairs:
                    continue
                seen_pairs.add((src_sku, dst_sku))
                rows_to_insert.append((src_sku, dst_sku, rel_type, req_qty, note, now))
                added_for_src += 1
                if added_for_src >= 3:
                    break
            if added_for_src >= 3:
                break

        # 2. Mismo equipo / sistema si aún tiene menos de 2 correlaciones salientes
        if added_for_src < 2:
            eq = _extract_equipment_family(m)
            peers = by_eq.get(eq, []) if eq else []
            for peer in _pick_best_targets(m, peers, limit=2):
                dst_sku = peer["material_id"]
                if dst_sku == src_sku or (src_sku, dst_sku) in seen_pairs or (dst_sku, src_sku) in seen_pairs:
                    continue
                peer_role = _classify_assembly_role(peer)
                if peer_role == src_role and len(peers) > 2:
                    continue
                seen_pairs.add((src_sku, dst_sku))
                rows_to_insert.append(
                    (
                        src_sku,
                        dst_sku,
                        "EQUIPO_COMPARTIDO",
                        1.0,
                        f"Co-operación en equipo {eq}",
                        now,
                    )
                )
                added_for_src += 1
                if added_for_src >= 2:
                    break

    with conn:
        if force_reseed:
            conn.execute("DELETE FROM material_correlations WHERE is_manual = 0")
        conn.executemany(
            """
            INSERT OR IGNORE INTO material_correlations (
                source_sku, target_sku, relation_type, required_qty, note, is_manual, created_at
            ) VALUES (?, ?, ?, ?, ?, 0, ?)
            """,
            rows_to_insert,
        )


def create_material_correlation(
    conn: sqlite3.Connection,
    *,
    source_sku: str,
    target_sku: str,
    relation_type: str = "MONTAJE_CONJUNTO",
    required_qty: float = 1.0,
    note: str = "",
) -> dict[str, Any]:
    src = get_material(conn, source_sku)
    if not src:
        raise LookupError(f"Material origen '{source_sku}' no encontrado.")
    dst = get_material(conn, target_sku)
    if not dst:
        raise LookupError(f"Material dependiente '{target_sku}' no encontrado.")
    if src["material_id"] == dst["material_id"]:
        raise ValueError("No puedes correlacionar un material consigo mismo.")

    now = _utc_now_iso()
    clean_note = note.strip() or RELATION_LABELS.get(relation_type, "Dependencia operativa")
    with conn:
        conn.execute(
            """
            INSERT INTO material_correlations (
                source_sku, target_sku, relation_type, required_qty, note, is_manual, created_at
            ) VALUES (?, ?, ?, ?, ?, 1, ?)
            ON CONFLICT(source_sku, target_sku, relation_type) DO UPDATE SET
                required_qty = excluded.required_qty,
                note = excluded.note,
                is_manual = 1
            """,
            (src["material_id"], dst["material_id"], relation_type, float(required_qty), clean_note, now),
        )
        row = conn.execute(
            """
            SELECT * FROM material_correlations
            WHERE source_sku = ? AND target_sku = ? AND relation_type = ?
            """,
            (src["material_id"], dst["material_id"], relation_type),
        ).fetchone()
    assert row is not None
    return dict(row)


def delete_material_correlation(conn: sqlite3.Connection, corr_id: int) -> int:
    row = conn.execute(
        "SELECT corr_id FROM material_correlations WHERE corr_id = ?",
        (corr_id,),
    ).fetchone()
    if not row:
        raise LookupError(f"Correlación #{corr_id} no encontrada.")
    with conn:
        conn.execute("DELETE FROM material_correlations WHERE corr_id = ?", (corr_id,))
    return corr_id


def _load_correlations(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT corr_id, source_sku, target_sku, relation_type, required_qty, note, is_manual, created_at
        FROM material_correlations
        ORDER BY is_manual DESC, corr_id ASC
        """
    ).fetchall()
    return [dict(r) for r in rows]


def _simulate_material_rop(mat: dict[str, Any], delay_days: int = 0) -> tuple[int, str, str]:
    base_rop = max(1, int(mat.get("rop") or 1))
    if delay_days <= 0:
        return base_rop, str(mat.get("status") or "ok"), str(mat.get("status_label") or "Óptimo")
    daily_demand = max(0.0, float(mat.get("daily_demand") or 0.0))
    sim_rop = max(base_rop, int(round(base_rop + daily_demand * delay_days)))
    net_pos = int(mat.get("net_position", mat.get("stock_actual") or 0))
    ss = max(0, int(mat.get("safety_stock") or 0))
    if net_pos <= ss:
        return sim_rop, "critical", "Crítico · Pedir Ya"
    if net_pos < sim_rop:
        return sim_rop, "warning", "Preventivo"
    return sim_rop, str(mat.get("status") or "ok"), str(mat.get("status_label") or "Óptimo")


def build_operational_graph(
    conn: sqlite3.Connection,
    warehouse: str = "ALL",
    focus_sku: str = "",
    relation_type: str = "ALL",
    only_critical: bool = False,
    delay_days: int = 0,
    max_skus: int = 24,
    # Parámetros heredados opcionales ignorados para compatibilidad
    process_filter: str = "ALL",
    only_frozen: bool = False,
    corrosivity_index: float | None = None,
    service_level_target: float = 0.95,
) -> dict[str, Any]:
    """Construye el grafo de correlación entre materiales (Material <-> Material), sin estimaciones de dinero."""
    del process_filter, only_frozen, corrosivity_index, service_level_target
    t0 = time.perf_counter()
    ensure_material_correlations_seeded(conn)
    ds = get_active_dataset(conn)
    currency = ds.get("currency", "COP") if ds else "COP"

    all_mats = list_materials(conn)
    filtered_mats = (
        [m for m in all_mats if m["bodega"] == warehouse]
        if warehouse and warehouse != "ALL"
        else list(all_mats)
    )
    mat_by_sku = {m["material_id"]: m for m in all_mats}
    filtered_skus = {m["material_id"] for m in filtered_mats}

    all_corrs = _load_correlations(conn)
    active_corrs = [
        c
        for c in all_corrs
        if c["source_sku"] in mat_by_sku
        and c["target_sku"] in mat_by_sku
        and (relation_type == "ALL" or c["relation_type"] == relation_type)
    ]

    # Seleccionar subconjunto visible (ego-network si hay focus_sku, o clúster más conectado)
    clean_focus = (focus_sku or "").strip()
    if clean_focus.startswith("SKU_"):
        clean_focus = clean_focus[4:]
    if clean_focus not in mat_by_sku:
        clean_focus = ""

    out_adj: dict[str, list[dict[str, Any]]] = {}
    in_adj: dict[str, list[dict[str, Any]]] = {}
    for c in active_corrs:
        out_adj.setdefault(c["source_sku"], []).append(c)
        in_adj.setdefault(c["target_sku"], []).append(c)

    hop_map: dict[str, int] = {}
    selected_skus: list[str] = []

    if clean_focus:
        selected_skus.append(clean_focus)
        hop_map[clean_focus] = 0
        # 1er grado (salientes y entrantes)
        first_hop: list[str] = []
        for c in out_adj.get(clean_focus, []):
            if c["target_sku"] not in hop_map:
                hop_map[c["target_sku"]] = 1
                first_hop.append(c["target_sku"])
        for c in in_adj.get(clean_focus, []):
            if c["source_sku"] not in hop_map:
                hop_map[c["source_sku"]] = 1
                first_hop.append(c["source_sku"])
        selected_skus.extend(first_hop)
        # 2do grado hasta max_skus
        for mid in first_hop:
            if len(selected_skus) >= max_skus:
                break
            for c in out_adj.get(mid, []) + in_adj.get(mid, []):
                other = c["target_sku"] if c["source_sku"] == mid else c["source_sku"]
                if other not in hop_map:
                    hop_map[other] = 2
                    selected_skus.append(other)
                    if len(selected_skus) >= max_skus:
                        break
    else:
        # Vista general: priorizar nodos principales conectados con stock positivo y cadenas completas de 3 columnas
        candidates = []
        for m in filtered_mats:
            sku = m["material_id"]
            deg = len(out_adj.get(sku, [])) + len(in_adj.get(sku, []))
            _, eff_status, _ = _simulate_material_rop(m, delay_days)
            if only_critical and eff_status not in ("critical", "warning"):
                continue
            crit_rank = 2 if eff_status == "critical" else (1 if eff_status == "warning" else 0)
            stock_val = int(m.get("stock_actual") or 0)
            stock_band = 2 if (2 <= stock_val <= 15) else (1 if stock_val > 0 else 0)
            is_principal = 1 if (len(out_adj.get(sku, [])) > 0 and len(in_adj.get(sku, [])) == 0) else 0
            candidates.append(
                (
                    int(deg > 0),
                    int(crit_rank > 0),
                    stock_band,
                    crit_rank,
                    is_principal,
                    deg,
                    int(m.get("risk_index") or 0),
                    sku,
                )
            )
        candidates.sort(
            key=lambda x: (-x[0], -x[1], -x[2], -x[3], -x[4], -x[5], -x[6], x[7])
        )

        # Expandir BFS desde los principales anclas garantizando Principal (Col 0) -> Puente (Col 1) -> Dependiente (Col 2)
        chosen_set: set[str] = set()
        for *_, seed_sku in candidates:
            if len(selected_skus) >= max_skus:
                break
            if seed_sku in chosen_set:
                continue
            chosen_set.add(seed_sku)
            selected_skus.append(seed_sku)
            hop_map[seed_sku] = 0

            added_out: list[str] = []
            for c in out_adj.get(seed_sku, [])[:3]:
                dst = c["target_sku"]
                if dst not in chosen_set and (warehouse == "ALL" or dst in filtered_skus):
                    chosen_set.add(dst)
                    selected_skus.append(dst)
                    hop_map[dst] = 1
                    added_out.append(dst)
                    if len(selected_skus) >= max_skus:
                        break

            for dst in added_out:
                if len(selected_skus) >= max_skus:
                    break
                for c2 in out_adj.get(dst, [])[:2]:
                    dst2 = c2["target_sku"]
                    if dst2 not in chosen_set and (warehouse == "ALL" or dst2 in filtered_skus):
                        chosen_set.add(dst2)
                        selected_skus.append(dst2)
                        hop_map[dst2] = 2
                        if len(selected_skus) >= max_skus:
                            break

            if len(selected_skus) >= max_skus:
                break
            for c in in_adj.get(seed_sku, [])[:2]:
                src = c["source_sku"]
                if src not in chosen_set and (warehouse == "ALL" or src in filtered_skus):
                    chosen_set.add(src)
                    selected_skus.append(src)
                    hop_map[src] = 1
                    if len(selected_skus) >= max_skus:
                        break

    shown_set = set(selected_skus)
    shown_corrs = [
        c
        for c in active_corrs
        if c["source_sku"] in shown_set and c["target_sku"] in shown_set
    ]

    # Calcular métricas globales operativas (sin dinero)
    critical_count = 0
    incomplete_kits_count = 0
    for m in filtered_mats:
        sku = m["material_id"]
        _, eff_status, _ = _simulate_material_rop(m, delay_days)
        if eff_status == "critical":
            critical_count += 1
        deps_out = out_adj.get(sku, [])
        if deps_out:
            has_shortage = any(
                int(mat_by_sku[d["target_sku"]].get("stock_actual") or 0) < math.ceil(float(d["required_qty"]))
                for d in deps_out
                if d["target_sku"] in mat_by_sku
            )
            if has_shortage:
                incomplete_kits_count += 1

    nodes: list[dict[str, Any]] = []
    for sku in selected_skus:
        m = mat_by_sku[sku]
        sim_rop, eff_status, eff_status_label = _simulate_material_rop(m, delay_days)
        deps_out = out_adj.get(sku, [])
        deps_in = in_adj.get(sku, [])
        missing_deps = sum(
            1
            for d in deps_out
            if int(mat_by_sku[d["target_sku"]].get("stock_actual") or 0) < math.ceil(float(d["required_qty"]))
        )
        role_code = _classify_assembly_role(m)
        nodes.append(
            {
                "id": f"SKU_{sku}",
                "material_id": sku,
                "layer": "SKU",
                "hop": hop_map.get(sku, 1),
                "label": sku,
                "title": m["nombre"],
                "categoria": m["categoria"],
                "bodega": m["bodega"],
                "ubicacion": m["ubicacion"],
                "tag_equipo": m.get("tag_equipo") or "",
                "role_label": ROLE_LABELS.get(role_code, "Repuesto"),
                "stock_actual": int(m["stock_actual"]),
                "stock_transito": int(m.get("stock_transito") or 0),
                "net_position": int(m.get("net_position", m["stock_actual"])),
                "rop": sim_rop,
                "unidad_medida": m["unidad_medida"],
                "status": eff_status,
                "status_label": eff_status_label,
                "status_color": _status_color(eff_status),
                "operational_state": "FALTANTE" if int(m["stock_actual"]) <= 0 else "DISPONIBLE",
                "outgoing_count": len(deps_out),
                "incoming_count": len(deps_in),
                "missing_deps_count": missing_deps,
                "kit_ready": missing_deps == 0,
            }
        )

    edges: list[dict[str, Any]] = []
    for c in shown_corrs:
        dst_mat = mat_by_sku.get(c["target_sku"])
        req_qty = max(1, math.ceil(float(c["required_qty"])))
        shortage = bool(dst_mat and int(dst_mat.get("stock_actual") or 0) < req_qty)
        rel_code = c["relation_type"]
        qty_txt = f"{int(c['required_qty']) if float(c['required_qty']).is_integer() else c['required_qty']} uds"
        label = (
            f"Requiere {qty_txt}"
            if rel_code in ("MONTAJE_CONJUNTO", "COMPLEMENTO_MANTENIMIENTO")
            else RELATION_LABELS.get(rel_code, rel_code)
        )
        edges.append(
            {
                "id": f"CORR_{c['corr_id']}",
                "corr_id": c["corr_id"],
                "source": f"SKU_{c['source_sku']}",
                "target": f"SKU_{c['target_sku']}",
                "source_sku": c["source_sku"],
                "target_sku": c["target_sku"],
                "relation_type": rel_code,
                "relation_label": RELATION_LABELS.get(rel_code, rel_code),
                "required_qty": float(c["required_qty"]),
                "label": label,
                "note": c["note"],
                "is_manual": bool(c["is_manual"]),
                "target_has_shortage": shortage,
            }
        )

    duplicates = _detect_duplicates_nlp(filtered_mats)
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    return {
        "currency": currency,
        "compute_ms": elapsed_ms,
        "focus_sku": clean_focus,
        "relation_types": [
            {"id": k, "label": v} for k, v in RELATION_LABELS.items()
        ],
        "summary": {
            "total_materials": len(filtered_mats),
            "shown_materials": len(nodes),
            "total_correlations": len(active_corrs),
            "shown_correlations": len(edges),
            "critical_materials": critical_count,
            "incomplete_kits_count": incomplete_kits_count,
            "duplicate_pairs": len(duplicates),
        },
        "nodes": nodes,
        "edges": edges,
        "correlations": [
            {
                **c,
                "relation_label": RELATION_LABELS.get(c["relation_type"], c["relation_type"]),
                "source_name": mat_by_sku[c["source_sku"]]["nombre"],
                "source_stock": int(mat_by_sku[c["source_sku"]]["stock_actual"]),
                "source_unit": mat_by_sku[c["source_sku"]]["unidad_medida"],
                "target_name": mat_by_sku[c["target_sku"]]["nombre"],
                "target_stock": int(mat_by_sku[c["target_sku"]]["stock_actual"]),
                "target_unit": mat_by_sku[c["target_sku"]]["unidad_medida"],
                "target_status": mat_by_sku[c["target_sku"]]["status"],
            }
            for c in active_corrs
            if c["source_sku"] in shown_set or c["target_sku"] in shown_set
        ],
        "material_options": [
            {
                "material_id": m["material_id"],
                "nombre": m["nombre"],
                "categoria": m["categoria"],
                "bodega": m["bodega"],
                "stock_actual": int(m["stock_actual"]),
                "rop": int(m["rop"]),
                "unidad_medida": m["unidad_medida"],
                "status": m["status"],
            }
            for m in filtered_mats
        ],
        "duplicates": duplicates,
    }


def run_graph_what_if(
    conn: sqlite3.Connection,
    delay_days: int = 0,
    mount_qty: int = 1,
    focus_sku: str = "",
    warehouse: str = "ALL",
    relation_type: str = "ALL",
    # Campos heredados aceptados pero no usados para precios
    budget_cap: float | None = None,
    corrosivity_index: float | None = None,
    service_level_target: float = 0.95,
    process_filter: str = "ALL",
) -> dict[str, Any]:
    """Simulador operativo de montaje y retrasos de entrega (cero estimaciones monetarias)."""
    del budget_cap, corrosivity_index, service_level_target, process_filter
    t0 = time.perf_counter()
    ensure_material_correlations_seeded(conn)

    all_mats = list_materials(conn)
    mat_by_sku = {m["material_id"]: m for m in all_mats}
    scoped_mats = (
        [m for m in all_mats if m["bodega"] == warehouse]
        if warehouse and warehouse != "ALL"
        else list(all_mats)
    )
    all_corrs = _load_correlations(conn)
    out_adj: dict[str, list[dict[str, Any]]] = {}
    in_adj: dict[str, list[dict[str, Any]]] = {}
    for c in all_corrs:
        if c["source_sku"] not in mat_by_sku or c["target_sku"] not in mat_by_sku:
            continue
        if relation_type != "ALL" and c["relation_type"] != relation_type:
            continue
        out_adj.setdefault(c["source_sku"], []).append(c)
        in_adj.setdefault(c["target_sku"], []).append(c)

    clean_focus = (focus_sku or "").strip()
    if clean_focus.startswith("SKU_"):
        clean_focus = clean_focus[4:]

    base_crit = 0
    sim_crit = 0
    lt_sum = 0.0
    delayed_skus: list[dict[str, Any]] = []

    for m in scoped_mats:
        sku = m["material_id"]
        if m["status"] == "critical":
            base_crit += 1
        sim_rop, sim_status, sim_status_label = _simulate_material_rop(m, delay_days)
        if sim_status == "critical":
            sim_crit += 1
        eff_lt = int(m.get("lead_time_dias") or 30) + delay_days
        lt_sum += eff_lt

        net_pos = int(m.get("net_position", m["stock_actual"]))
        sim_order_qty = max(0, sim_rop + int(round(float(m.get("daily_demand") or 0.0) * 30)) - net_pos)
        if sim_status in ("critical", "warning") or sim_order_qty > 0:
            affected_parents = [
                f"{c['source_sku']} ({mat_by_sku[c['source_sku']]['nombre']})"
                for c in in_adj.get(sku, [])[:3]
                if c["source_sku"] in mat_by_sku
            ]
            delayed_skus.append(
                {
                    "material_id": sku,
                    "nombre": m["nombre"],
                    "bodega": m["bodega"],
                    "stock_actual": int(m["stock_actual"]),
                    "stock_transito": int(m.get("stock_transito") or 0),
                    "base_rop": int(m["rop"]),
                    "sim_rop": sim_rop,
                    "sim_order_qty": sim_order_qty,
                    "unidad_medida": m["unidad_medida"],
                    "sim_status": sim_status,
                    "sim_status_label": sim_status_label,
                    "correlated_count": len(out_adj.get(sku, [])) + len(in_adj.get(sku, [])),
                    "affected_parents": affected_parents,
                }
            )

    delayed_skus.sort(
        key=lambda x: (
            0 if x["sim_status"] == "critical" else 1,
            -x["correlated_count"],
            -x["sim_order_qty"],
        )
    )

    # Evaluar kits de montaje (material principal + sus correlacionados) para mount_qty unidades
    blocked_kits: list[dict[str, Any]] = []
    ready_kits: list[dict[str, Any]] = []
    missing_units_total = 0

    eval_parents = (
        [mat_by_sku[clean_focus]]
        if clean_focus and clean_focus in mat_by_sku
        else [m for m in scoped_mats if out_adj.get(m["material_id"])]
    )

    for parent in eval_parents:
        psku = parent["material_id"]
        deps = out_adj.get(psku, [])
        if not deps:
            continue
        dep_checks: list[dict[str, Any]] = []
        kit_missing_items = 0
        for d in deps:
            dmat = mat_by_sku[d["target_sku"]]
            req = max(1, math.ceil(float(d["required_qty"]) * mount_qty))
            avail = int(dmat["stock_actual"])
            missing = max(0, req - avail)
            if missing > 0:
                kit_missing_items += 1
                missing_units_total += missing
            dep_checks.append(
                {
                    "material_id": dmat["material_id"],
                    "nombre": dmat["nombre"],
                    "bodega": dmat["bodega"],
                    "relation_label": RELATION_LABELS.get(d["relation_type"], d["relation_type"]),
                    "required_qty": req,
                    "available_stock": avail,
                    "stock_transito": int(dmat.get("stock_transito") or 0),
                    "missing_qty": missing,
                    "unidad_medida": dmat["unidad_medida"],
                    "ready": missing == 0,
                }
            )
        parent_shortage = max(0, mount_qty - int(parent["stock_actual"]))
        entry = {
            "parent_sku": psku,
            "parent_name": parent["nombre"],
            "bodega": parent["bodega"],
            "mount_qty": mount_qty,
            "parent_stock": int(parent["stock_actual"]),
            "parent_shortage": parent_shortage,
            "dependencies_count": len(dep_checks),
            "missing_dependencies_count": kit_missing_items,
            "kit_ready": kit_missing_items == 0 and parent_shortage == 0,
            "dependencies": dep_checks,
        }
        if entry["kit_ready"]:
            ready_kits.append(entry)
        else:
            blocked_kits.append(entry)

    blocked_kits.sort(key=lambda k: (-k["missing_dependencies_count"], -k["parent_shortage"], k["parent_sku"]))
    count_eval = max(1, len(scoped_mats))
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    return {
        "compute_ms": elapsed_ms,
        "params": {
            "delay_days": delay_days,
            "mount_qty": mount_qty,
            "focus_sku": clean_focus,
            "warehouse": warehouse,
            "relation_type": relation_type,
        },
        "deltas": {
            "base_critical_skus": base_crit,
            "sim_critical_skus": sim_crit,
            "delta_critical_skus": sim_crit - base_crit,
            "avg_lead_time_dias": round(lt_sum / count_eval, 1),
            "total_kits_evaluated": len(blocked_kits) + len(ready_kits),
            "ready_kits_count": len(ready_kits),
            "blocked_kits_count": len(blocked_kits),
            "missing_units_total": missing_units_total,
        },
        "blocked_kits": blocked_kits[:20],
        "ready_kits": ready_kits[:20],
        "delayed_skus": delayed_skus[:25],
    }


def simulate_cascade_failure(
    conn: sqlite3.Connection,
    node_id: str,
    mount_qty: int = 1,
    delay_days: int = 0,
    corrosivity_index: float | None = None,
) -> dict[str, Any]:
    """Propagación BFS sobre correlaciones entre materiales: muestra qué montajes y piezas quedan bloqueados."""
    del delay_days, corrosivity_index
    t0 = time.perf_counter()
    ensure_material_correlations_seeded(conn)

    clean_id = (node_id or "").strip()
    raw_sku = clean_id[4:] if clean_id.startswith("SKU_") else clean_id

    mats = {m["material_id"]: m for m in list_materials(conn)}
    if raw_sku not in mats:
        raise LookupError(f"Material '{node_id}' no encontrado en el grafo de correlaciones.")

    all_corrs = _load_correlations(conn)
    out_adj: dict[str, list[dict[str, Any]]] = {}
    in_adj: dict[str, list[dict[str, Any]]] = {}
    for c in all_corrs:
        if c["source_sku"] in mats and c["target_sku"] in mats:
            out_adj.setdefault(c["source_sku"], []).append(c)
            in_adj.setdefault(c["target_sku"], []).append(c)

    origin_mat = mats[raw_sku]
    origin_node = f"SKU_{raw_sku}"
    node_states: dict[str, str] = {origin_node: "INDISPONIBLE"}
    node_colors: dict[str, str] = {origin_node: "#EF4444"}
    highlighted_edges: list[str] = []
    seen_edges: set[str] = set()
    domino_steps: list[dict[str, Any]] = []
    affected_equipment: set[str] = set()
    if origin_mat.get("tag_equipo"):
        affected_equipment.add(str(origin_mat["tag_equipo"]))

    def _add_edge(corr_id: int) -> None:
        eid = f"CORR_{corr_id}"
        if eid not in seen_edges:
            seen_edges.add(eid)
            highlighted_edges.append(eid)

    # 1. Propagar hacia arriba (qué materiales/montajes dependen de raw_sku y quedan bloqueados)
    visited_corrs: set[int] = set()
    queue: deque[tuple[str, int]] = deque([(raw_sku, 0)])
    blocked_skus: set[str] = set()

    while queue:
        curr_sku, depth = queue.popleft()
        if depth >= 2:
            continue
        for c in in_adj.get(curr_sku, []):
            if c["corr_id"] in visited_corrs:
                continue
            visited_corrs.add(c["corr_id"])
            parent_sku = c["source_sku"]
            parent_mat = mats[parent_sku]
            p_node = f"SKU_{parent_sku}"
            next_state = "BLOQUEADO" if depth == 0 else "IMPACTO_INDIRECTO"
            if p_node not in node_states:
                node_states[p_node] = next_state
                node_colors[p_node] = "#F97316" if depth == 0 else "#F59E0B"
            blocked_skus.add(parent_sku)
            _add_edge(c["corr_id"])
            if parent_mat.get("tag_equipo"):
                affected_equipment.add(str(parent_mat["tag_equipo"]))
            domino_steps.append(
                {
                    "step": len(domino_steps) + 1,
                    "from": curr_sku,
                    "to": parent_sku,
                    "link_type": RELATION_LABELS.get(c["relation_type"], c["relation_type"]),
                    "impact": (
                        f"Sin {origin_mat['nombre'] if depth == 0 else curr_sku}, queda bloqueado el montaje/uso de "
                        f"{parent_mat['nombre']} ({c['note']})."
                    ),
                }
            )
            queue.append((parent_sku, depth + 1))

    # 2. Propagación BFS hacia abajo sobre dependencias salientes (hasta 2 saltos)
    missing_deps_count = 0
    down_queue: deque[tuple[str, int]] = deque([(raw_sku, 0)])
    down_visited: set[str] = {raw_sku}
    visited_down_corrs: set[int] = set()

    while down_queue:
        curr_sku, depth = down_queue.popleft()
        if depth >= 2:
            continue
        for c in out_adj.get(curr_sku, []):
            if c["corr_id"] in visited_down_corrs:
                continue
            visited_down_corrs.add(c["corr_id"])
            dep_sku = c["target_sku"]
            dep_mat = mats[dep_sku]
            d_node = f"SKU_{dep_sku}"
            _add_edge(c["corr_id"])
            if dep_mat.get("tag_equipo"):
                affected_equipment.add(str(dep_mat["tag_equipo"]))

            if depth == 0:
                req = max(1, math.ceil(float(c["required_qty"]) * mount_qty))
                avail = int(dep_mat["stock_actual"])
                if avail < req:
                    missing_deps_count += 1
                    node_states[d_node] = "FALTANTE_PARA_KIT"
                    node_colors[d_node] = "#EF4444"
                    domino_steps.append(
                        {
                            "step": len(domino_steps) + 1,
                            "from": curr_sku,
                            "to": dep_sku,
                            "link_type": RELATION_LABELS.get(c["relation_type"], c["relation_type"]),
                            "impact": (
                                f"Para {mount_qty}× {curr_sku} se requieren {req} {dep_mat['unidad_medida']} de "
                                f"{dep_mat['nombre']} (stock actual: {avail} -> faltan {req - avail})."
                            ),
                        }
                    )
                else:
                    node_states.setdefault(d_node, "CUBIERTO")
                    node_colors.setdefault(d_node, "#22C55E")
            else:
                node_states.setdefault(d_node, "IMPACTO_INDIRECTO")
                node_colors.setdefault(d_node, "#F59E0B")
                if len(domino_steps) < 12:
                    domino_steps.append(
                        {
                            "step": len(domino_steps) + 1,
                            "from": curr_sku,
                            "to": dep_sku,
                            "link_type": RELATION_LABELS.get(c["relation_type"], c["relation_type"]),
                            "impact": (
                                f"Impacto secundario en cadena hacia {dep_mat['nombre']} ({c['note']})."
                            ),
                        }
                    )

            if dep_sku not in down_visited:
                down_visited.add(dep_sku)
                down_queue.append((dep_sku, depth + 1))

    if missing_deps_count > 0:
        recommended_action = (
            f"Completar {missing_deps_count} material(es) dependiente(s) con stock insuficiente "
            f"antes de ejecutar el montaje de {origin_mat['nombre']}."
        )
    elif blocked_skus:
        recommended_action = (
            f"Asegurar reposición de {raw_sku}: su ausencia bloquea {len(blocked_skus)} material(es) "
            f"correlacionados."
        )
    else:
        recommended_action = (
            f"{origin_mat['nombre']} tiene todas sus dependencias directas cubiertas en bodega."
        )

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return {
        "compute_ms": elapsed_ms,
        "origin_node_id": origin_node,
        "origin_label": f"{raw_sku} ({origin_mat['nombre']})",
        "node_states": node_states,
        "node_colors": node_colors,
        "highlighted_edges": highlighted_edges,
        "domino_steps": domino_steps,
        "blocked_materials_count": len(blocked_skus),
        "missing_dependencies_count": missing_deps_count,
        "affected_equipment": sorted(affected_equipment),
        "recommended_action": recommended_action,
    }


def record_simulation_audit(
    conn: sqlite3.Connection,
    scenario_type: str,
    params: dict[str, Any],
    result_summary: dict[str, Any],
    responsible_user: str,
    human_decision: str,
) -> dict[str, Any]:
    ensure_material_correlations_seeded(conn)
    now_iso = _utc_now_iso()
    with conn:
        cur = conn.execute(
            """
            INSERT INTO simulation_audit_log (
                fecha_simulacion, tipo_escenario, parametros_json,
                resultado_resumen_json, usuario_responsable, decision_humana
            ) VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                now_iso,
                scenario_type,
                json.dumps(params, ensure_ascii=False),
                json.dumps(result_summary, ensure_ascii=False),
                responsible_user,
                human_decision,
            ),
        )
    return {
        "sim_id": cur.lastrowid,
        "fecha_simulacion": now_iso,
        "tipo_escenario": scenario_type,
        "usuario_responsable": responsible_user,
        "decision_humana": human_decision,
    }


def list_simulation_audits(conn: sqlite3.Connection, limit: int = 50) -> list[dict[str, Any]]:
    ensure_material_correlations_seeded(conn)
    rows = conn.execute(
        """
        SELECT id, fecha_simulacion, tipo_escenario, parametros_json,
               resultado_resumen_json, usuario_responsable, decision_humana
        FROM simulation_audit_log
        ORDER BY id DESC
        LIMIT ?
        """,
        (max(1, min(200, int(limit))),),
    ).fetchall()
    out: list[dict[str, Any]] = []
    for r in rows:
        try:
            params = json.loads(r["parametros_json"] or "{}")
        except Exception:
            params = {}
        try:
            res_summary = json.loads(r["resultado_resumen_json"] or "{}")
        except Exception:
            res_summary = {}
        out.append(
            {
                "sim_id": r["id"],
                "fecha_simulacion": r["fecha_simulacion"],
                "tipo_escenario": r["tipo_escenario"],
                "params": params,
                "result_summary": res_summary,
                "responsible_user": r["usuario_responsable"],
                "human_decision": r["decision_humana"],
            }
        )
    return out
