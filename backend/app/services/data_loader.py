"""Ingesta flexible de archivos CSV y Excel (.xlsx/.xls) sin dependencias pesadas (stdlib + openpyxl)."""
from __future__ import annotations

import csv
from datetime import date, datetime
import hashlib
import io
import json
import math
import re
import unicodedata
from typing import Any

import openpyxl

CATALOG_ALIASES: dict[str, tuple[str, ...]] = {
    "material_id": (
        "material_id",
        "sku",
        "codigo",
        "cod_material",
        "codigo_material",
        "id_material",
        "material",
        "part_number",
        "item_code",
        "referencia",
    ),
    "nombre": (
        "nombre",
        "descripcion_repuesto",
        "descripcion",
        "descripcion_material",
        "material_name",
        "name",
        "repuesto",
        "title",
        "desc",
    ),
    "categoria": (
        "categoria",
        "category",
        "familia",
        "grupo",
        "grupo_articulos",
        "tipo",
        "clase",
    ),
    "unidad_medida": ("unidad_medida", "umb", "unidad", "uom", "unit", "medida"),
    "stock_actual": (
        "stock_actual",
        "stock",
        "inventario",
        "existencia",
        "existencias",
        "cantidad_disponible",
        "on_hand",
        "qty_on_hand",
        "saldo",
    ),
    "stock_transito": (
        "stock_transito",
        "transito",
        "in_transit",
        "orden_abierta",
        "pedido_abierto",
        "pendiente",
        "en_transito",
    ),
    "lead_time_dias": (
        "lead_time_dias",
        "lead_time",
        "tiempo_entrega",
        "plazo_entrega",
        "dias_entrega",
        "delivery_days",
        "lt_dias",
    ),
    "costo_unitario": (
        "costo_unitario",
        "costo_unitario_usd",
        "costo_unitario_cop",
        "costo",
        "precio_unitario",
        "precio",
        "valor_unitario",
        "unit_cost",
        "cost",
    ),
    "costo_parada_dia": (
        "costo_parada_dia",
        "costo_parada_dia_usd",
        "costo_parada_dia_cop",
        "costo_parada",
        "lucro_cesante",
        "downtime_cost",
        "downtime",
        "riesgo_dia",
    ),
    "criticidad": (
        "criticidad",
        "criticality",
        "ved",
        "nivel_criticidad",
        "prioridad",
        "importancia",
    ),
    "bodega": ("bodega", "almacen", "planta", "warehouse", "centro", "sede", "facility"),
    "ubicacion": ("ubicacion", "posicion", "bin", "location", "estante", "rack", "pasillo"),
    "especificaciones": (
        "especificaciones",
        "specs",
        "ficha_tecnica",
        "detalle",
        "caracteristicas",
    ),
    "area_operativa": ("area_operativa", "area", "unidad_proceso", "sistema"),
    "tag_equipo": ("tag_equipo", "equipment_tag", "equipo", "activo", "tag", "maquina"),
    "planta_alterna_excedente": (
        "planta_alterna_excedente",
        "planta_alterna",
        "alternate_plant",
        "bodega_alterna",
    ),
    "demanda_mensual": (
        "demanda_mensual",
        "consumo_mensual",
        "promedio_mensual",
        "monthly_demand",
    ),
}

CONSUMPTION_ALIASES: dict[str, tuple[str, ...]] = {
    "material_id": CATALOG_ALIASES["material_id"],
    "fecha": (
        "fecha",
        "fecha_movimiento",
        "fecha_consumo",
        "mes_anio",
        "date",
        "periodo",
        "period",
        "mes",
        "month",
    ),
    "cantidad_consumida": (
        "cantidad_consumida",
        "cantidad",
        "consumo",
        "quantity",
        "qty",
        "demanda",
        "salida",
        "unidades",
        "unidades_consumidas",
    ),
    "bodega": CATALOG_ALIASES["bodega"],
}

MONTH_COL_RE = re.compile(r"^(20\d{2})[-_/]?(0?[1-9]|1[0-2])$")
REL_MONTH_COL_RE = re.compile(r"^(?:m|mes|month)[\s_-]*([1-9]|[12]\d|3[0-6])$", re.IGNORECASE)


def _norm_col(name: Any) -> str:
    raw = str(name or "").strip().lower()
    no_accents = "".join(
        ch for ch in unicodedata.normalize("NFKD", raw) if not unicodedata.combining(ch)
    )
    cleaned = re.sub(r"[^a-z0-9]+", "_", no_accents).strip("_")
    return cleaned


def _is_empty(val: Any) -> bool:
    if val is None:
        return True
    if isinstance(val, float) and math.isnan(val):
        return True
    if isinstance(val, str) and val.strip().lower() in ("", "nan", "none", "null"):
        return True
    return False


def _extract_wide_month_cols(columns: list[str]) -> list[str]:
    iso_cols: list[tuple[tuple[int, int], str]] = []
    rel_cols: list[tuple[int, str]] = []
    for col in columns:
        s = str(col).strip()
        m_iso = MONTH_COL_RE.match(s)
        if m_iso:
            iso_cols.append(((int(m_iso.group(1)), int(m_iso.group(2))), col))
            continue
        m_rel = REL_MONTH_COL_RE.match(s)
        if m_rel:
            rel_cols.append((int(m_rel.group(1)), col))
    if iso_cols:
        iso_cols.sort(key=lambda x: x[0])
        return [c for _, c in iso_cols]
    if rel_cols:
        rel_cols.sort(key=lambda x: x[0])
        return [c for _, c in rel_cols]
    return []


def _detect_currency(columns: list[str], auto_map: dict[str, str]) -> str:
    for field in ("costo_unitario", "costo_parada_dia"):
        col = auto_map.get(field, "")
        if col and ("usd" in col.lower() or "dolar" in col.lower()):
            return "USD"
    for c in columns:
        cl = c.lower()
        if cl.endswith("_usd") or "_usd_" in cl:
            return "USD"
    return "COP"


def _decode_csv_bytes(raw: bytes) -> str:
    for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("latin-1", errors="replace")


def _read_csv_sheet(raw: bytes) -> tuple[list[str], list[dict[str, Any]]]:
    text = _decode_csv_bytes(raw)
    sample = "\n".join(text.splitlines()[:8])
    sep = ","
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
        sep = dialect.delimiter
    except csv.Error:
        if sample.count(";") > sample.count(","):
            sep = ";"
        elif sample.count("\t") > sample.count(","):
            sep = "\t"

    reader = csv.DictReader(io.StringIO(text), delimiter=sep)
    headers = [str(h).strip() for h in (reader.fieldnames or []) if str(h or "").strip()]
    rows: list[dict[str, Any]] = []
    for raw_row in reader:
        cleaned: dict[str, Any] = {}
        has_any = False
        for h in headers:
            val = raw_row.get(h, "")
            if not _is_empty(val):
                has_any = True
            cleaned[h] = val
        if has_any:
            rows.append(cleaned)
    return headers, rows


def _read_tabular_file(
    raw: bytes, filename: str
) -> tuple[dict[str, tuple[list[str], list[dict[str, Any]]]], list[str]]:
    lower = filename.lower()
    if lower.endswith((".xlsx", ".xls", ".xlsm")):
        wb = openpyxl.load_workbook(io.BytesIO(raw), data_only=True, read_only=True)
        sheets: dict[str, tuple[list[str], list[dict[str, Any]]]] = {}
        sheet_names = list(wb.sheetnames)
        try:
            for name in sheet_names:
                ws = wb[name]
                rows_iter = ws.iter_rows(values_only=True)
                try:
                    header_row = next(rows_iter)
                except StopIteration:
                    sheets[name] = ([], [])
                    continue
                raw_headers = list(header_row)
                while raw_headers and raw_headers[-1] is None:
                    raw_headers.pop()
                headers = [
                    str(c).strip() if c is not None and str(c).strip() else f"Columna_{idx + 1}"
                    for idx, c in enumerate(raw_headers)
                ]
                sheet_rows: list[dict[str, Any]] = []
                for row_vals in rows_iter:
                    if not row_vals or all(_is_empty(v) for v in row_vals):
                        continue
                    row_dict: dict[str, Any] = {}
                    for idx, h in enumerate(headers):
                        row_dict[h] = row_vals[idx] if idx < len(row_vals) else None
                    sheet_rows.append(row_dict)
                sheets[name] = (headers, sheet_rows)
        finally:
            wb.close()
        return sheets, sheet_names
    return {"CSV": _read_csv_sheet(raw)}, []


def _suggest_mapping(
    columns: list[str], aliases: dict[str, tuple[str, ...]], prefix: str = ""
) -> dict[str, str]:
    norm_to_orig = {_norm_col(c): str(c) for c in columns}
    mapping: dict[str, str] = {}
    for target, cand_list in aliases.items():
        matched = ""
        for cand in cand_list:
            if cand in norm_to_orig:
                matched = norm_to_orig[cand]
                break
        if not matched:
            for norm_col, orig_col in norm_to_orig.items():
                if any(cand in norm_col for cand in cand_list):
                    matched = orig_col
                    break
        if matched:
            mapping[f"{prefix}{target}"] = matched
    return mapping


def _is_consumption_sheet(columns: list[str], sheet_name: str) -> bool:
    s_norm = _norm_col(sheet_name)
    if any(k in s_norm for k in ("consumo", "hist", "mov", "demand")):
        return True
    cols = {_norm_col(c) for c in columns}
    has_date = any(c in cols for c in CONSUMPTION_ALIASES["fecha"])
    has_qty = any(c in cols for c in CONSUMPTION_ALIASES["cantidad_consumida"])
    has_stock = any(c in cols for c in ("stock_actual", "stock", "existencia"))
    return has_date and has_qty and not has_stock


def _split_frames(
    catalog_bytes: bytes,
    catalog_filename: str,
    consumptions_bytes: bytes | None = None,
    consumptions_filename: str | None = None,
) -> tuple[
    tuple[list[str], list[dict[str, Any]]],
    tuple[list[str], list[dict[str, Any]]] | None,
    list[str],
    str,
]:
    sheets_main, sheet_names = _read_tabular_file(catalog_bytes, catalog_filename)
    if consumptions_bytes and consumptions_filename:
        sheets_cons, _ = _read_tabular_file(consumptions_bytes, consumptions_filename)
        cat_sheet = next(iter(sheets_main.values()))
        cons_sheet = next(iter(sheets_cons.values()))
        return cat_sheet, cons_sheet, sheet_names, "two_files"

    if len(sheets_main) >= 2:
        cat_sheet = None
        cons_sheet = None
        for name, sheet in sheets_main.items():
            if _is_consumption_sheet(sheet[0], name) and cons_sheet is None:
                cons_sheet = sheet
            elif cat_sheet is None:
                cat_sheet = sheet
        if cat_sheet is None:
            cat_sheet = next(iter(sheets_main.values()))
        return cat_sheet, cons_sheet, sheet_names, "excel_multi_sheet"

    single = next(iter(sheets_main.values()))
    return single, None, sheet_names, "single_file"


def _parse_number(val: Any, default: float = 0.0) -> float:
    if val is None or (isinstance(val, float) and math.isnan(val)):
        return default
    if isinstance(val, (int, float)):
        return float(val)
    text = str(val).strip()
    if not text:
        return default
    text = re.sub(r"[^\d,.\-]", "", text)
    if not text:
        return default

    if "," in text and "." in text:
        if text.rfind(",") > text.rfind("."):
            text = text.replace(".", "").replace(",", ".")
        else:
            text = text.replace(",", "")
    elif "." in text:
        parts = text.split(".")
        if len(parts) > 2 or (len(parts) == 2 and len(parts[1]) == 3 and len(parts[0]) >= 1):
            text = text.replace(".", "")
    elif "," in text:
        parts = text.split(",")
        if len(parts) > 2 or (len(parts) == 2 and len(parts[1]) == 3):
            text = text.replace(",", "")
        else:
            text = text.replace(",", ".")

    try:
        return float(text)
    except ValueError:
        return default


def _parse_year_month(raw: Any) -> tuple[int, int] | None:
    if isinstance(raw, (datetime, date)):
        return raw.year, raw.month
    s = str(raw or "").strip()
    if not s:
        return None

    m_iso = re.match(r"^(20\d{2})[-/.](1[0-2]|0?[1-9])(?:[-/.]|$)", s)
    if m_iso:
        return int(m_iso.group(1)), int(m_iso.group(2))

    m_latam = re.match(r"^(\d{1,2})[-/.](1[0-2]|0?[1-9])[-/.](20\d{2})(?:$|\s)", s)
    if m_latam:
        return int(m_latam.group(3)), int(m_latam.group(2))

    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        return dt.year, dt.month
    except ValueError:
        return None


def _month_span(min_ym: tuple[int, int], max_ym: tuple[int, int]) -> list[str]:
    cy, cm = min_ym
    ey, em = max_ym
    periods: list[str] = []
    guard = 0
    while (cy < ey or (cy == ey and cm <= em)) and guard < 120:
        periods.append(f"{cy:04d}-{cm:02d}")
        cm += 1
        if cm > 12:
            cm = 1
            cy += 1
        guard += 1
    return periods


def _has_duplicates(rows: list[dict[str, Any]], col: str) -> bool:
    seen: set[str] = set()
    for r in rows:
        v = str(r.get(col) or "").strip()
        if not v:
            continue
        if v in seen:
            return True
        seen.add(v)
    return False


def deterministic_location(category: str, material_id: str) -> tuple[str, str, int, int]:
    """Genera ubicación física determinística cuando el dataset no la incluye."""
    key = f"{category.strip().lower()}::{material_id.strip().upper()}".encode("utf-8")
    digest = hashlib.md5(key).digest()
    aisles = ["A", "B", "C", "D", "E", "F"]
    aisle = aisles[digest[0] % len(aisles)]
    row_num = (digest[1] % 6) + 1
    shelf_num = (digest[2] % 6) + 1
    return f"PAS-{aisle} · FIL-{row_num:02d} · EST-{shelf_num:02d}", aisle, row_num, shelf_num


def parse_location_components(
    raw_loc: str | None, category: str, material_id: str
) -> tuple[str, str, int, int]:
    txt = str(raw_loc or "").strip()
    if not txt or txt.lower() in ("nan", "none", "null"):
        return deterministic_location(category, material_id)

    aisle_m = re.search(r"PAS[-\s]*([A-F])", txt, re.IGNORECASE)
    row_m = re.search(r"FIL[-\s]*(\d+)", txt, re.IGNORECASE)
    shelf_m = re.search(r"EST[-\s]*(\d+)", txt, re.IGNORECASE)
    if aisle_m and row_m:
        aisle = aisle_m.group(1).upper()
        row_num = max(1, min(6, int(row_m.group(1))))
        shelf_num = max(1, min(6, int(shelf_m.group(1)))) if shelf_m else 1
        return txt, aisle, row_num, shelf_num

    _, aisle, row_num, shelf_num = deterministic_location(category, material_id)
    return txt, aisle, row_num, shelf_num


def parse_specs(raw_specs: Any, row: dict[str, Any]) -> list[dict[str, str]]:
    txt = str(raw_specs or "").strip()
    specs: list[dict[str, str]] = []
    if txt and txt.lower() not in ("nan", "none"):
        if txt.startswith("["):
            try:
                loaded = json.loads(txt)
                if isinstance(loaded, list):
                    for item in loaded[:4]:
                        if isinstance(item, dict) and "k" in item and "v" in item:
                            specs.append({"k": str(item["k"]), "v": str(item["v"])})
            except json.JSONDecodeError:
                pass
        if not specs:
            for part in re.split(r"\s*\|\s*|;\s*", txt):
                if ":" in part:
                    k, v = part.split(":", 1)
                    specs.append({"k": k.strip(), "v": v.strip()})
    if not specs:
        specs = [
            {"k": "Categoría", "v": str(row.get("categoria") or "Repuesto Industrial")},
            {"k": "Unidad", "v": str(row.get("unidad_medida") or "UND")},
            {"k": "Activo / Tag", "v": str(row.get("tag_equipo") or row.get("area_operativa") or "Operación Planta")},
            {"k": "Lead Time", "v": f"{int(row.get('lead_time_dias', 15))} días"},
        ]
    return specs[:4]


def _is_official_ecopetrol_workbook(
    sheets: dict[str, tuple[list[str], list[dict[str, Any]]]]
) -> bool:
    names = {_norm_col(k) for k in sheets.keys()}
    return {"catalogo", "parametros", "historico_mensual"}.issubset(names)


def _find_sheet_key(
    sheets: dict[str, tuple[list[str], list[dict[str, Any]]]], target_norm: str
) -> str | None:
    for k in sheets.keys():
        if _norm_col(k) == target_norm:
            return k
    return None


def _parse_official_ecopetrol_workbook(
    sheets: dict[str, tuple[list[str], list[dict[str, Any]]]]
) -> tuple[list[dict[str, Any]], dict[str, list[float]], list[str]]:
    cat_key = _find_sheet_key(sheets, "catalogo")
    par_key = _find_sheet_key(sheets, "parametros")
    hist_key = _find_sheet_key(sheets, "historico_mensual")
    comp_key = _find_sheet_key(sheets, "compras")
    plan_key = _find_sheet_key(sheets, "planes")

    assert cat_key and par_key and hist_key
    cat_rows = sheets[cat_key][1]
    par_rows = sheets[par_key][1]
    hist_rows = sheets[hist_key][1]
    comp_rows = sheets[comp_key][1] if comp_key else []
    plan_rows = sheets[plan_key][1] if plan_key else []

    par_by_id = {str(r.get("id_material") or "").strip(): r for r in par_rows if r.get("id_material")}

    # Historico_mensual: usar demanda (incluye faltantes) para pronóstico y contar meses con faltante
    hist_by_sku: dict[str, list[tuple[str, float]]] = {}
    shortage_months_by_sku: dict[str, int] = {}
    for r in hist_rows:
        sku = str(r.get("id_material") or "").strip()
        if not sku:
            continue
        mes = str(r.get("mes") or "")[:10]
        dem = max(0.0, _parse_number(r.get("demanda"), 0.0))
        fal = max(0.0, _parse_number(r.get("faltante"), 0.0))
        hist_by_sku.setdefault(sku, []).append((mes, dem))
        if fal > 0.0:
            shortage_months_by_sku[sku] = shortage_months_by_sku.get(sku, 0) + 1

    # Compras: lead_real_dias por SKU y % global de entregas a tiempo
    leads_by_sku: dict[str, list[float]] = {}
    received_total = 0
    received_ontime = 0
    for r in comp_rows:
        if str(r.get("estado") or "").strip().lower() == "recibida":
            received_total += 1
            f_rec = str(r.get("fecha_recepcion") or "")[:10]
            f_prom = str(r.get("fecha_prometida") or "")[:10]
            if f_rec and f_prom and f_rec <= f_prom:
                received_ontime += 1
            sku = str(r.get("id_material") or "").strip()
            lr = _parse_number(r.get("lead_real_dias"), 0.0)
            if sku and lr > 0.0:
                leads_by_sku.setdefault(sku, []).append(lr)

    on_time_pct = (
        round((float(received_ontime) / float(received_total)) * 100.0, 1)
        if received_total > 0
        else 0.0
    )

    # Planes: filtrar planes pendientes (D y E)
    plans_by_sku: dict[str, dict[str, Any]] = {}
    pending_plans_count = 0
    for r in plan_rows:
        if str(r.get("estado") or "").strip().lower() != "pendiente":
            continue
        pending_plans_count += 1
        sku = str(r.get("id_material") or "").strip()
        if not sku:
            continue
        qty = max(0, int(round(_parse_number(r.get("cantidad_planificada"), 0.0))))
        f_prog = str(r.get("fecha_programada") or "")[:10]
        t_plan = str(r.get("tipo_plan") or "Mantenimiento programado").strip()
        entry = plans_by_sku.get(sku)
        if not entry:
            plans_by_sku[sku] = {"qty": qty, "next_date": f_prog, "plan_type": t_plan}
        else:
            entry["qty"] += qty
            if f_prog and (not entry["next_date"] or f_prog < entry["next_date"]):
                entry["next_date"] = f_prog
                entry["plan_type"] = t_plan

    materials: list[dict[str, Any]] = []
    consumptions_by_sku: dict[str, list[float]] = {}

    for r in cat_rows:
        sku = str(r.get("id_material") or "").strip()
        if not sku:
            continue
        par = par_by_id.get(sku, {})
        plan_info = plans_by_sku.get(sku, {})

        clase = str(r.get("clase") or "C").strip().upper()
        tipo_codigo = str(r.get("tipo_codigo") or "Existente").strip()
        familia = str(r.get("familia") or "General").strip()
        descripcion = str(r.get("descripcion") or sku).strip()
        num_parte = str(r.get("numero_parte") or "").strip()
        marca = str(r.get("marca") or "").strip()
        unidad = str(r.get("unidad") or "UND").strip()
        id_equipo = str(r.get("id_equipo") or "").strip()
        tipo_equipo = str(r.get("tipo_equipo") or "").strip()
        id_proveedor = str(r.get("id_proveedor") or "").strip()

        cantidad_instalada = max(0, int(round(_parse_number(r.get("cantidad_instalada"), 0.0))))
        lead_time = max(1, int(round(_parse_number(r.get("tiempo_entrega_dias"), 30.0))))
        costo_unit = max(1.0, _parse_number(r.get("costo_unitario_cop"), 1_000_000.0))

        stock_actual = max(0, int(round(_parse_number(par.get("stock_fisico"), 0.0))))
        stock_transito = max(0, int(round(_parse_number(par.get("compras_pendientes"), 0.0))))
        horizonte_anios = max(1, int(round(_parse_number(par.get("horizonte_anios"), 1.0))))
        raw_pp = par.get("punto_pedido")
        raw_sm = par.get("stock_maximo")
        ref_pp = int(round(_parse_number(raw_pp, 0.0))) if not _is_empty(raw_pp) else None
        ref_sm = int(round(_parse_number(raw_sm, 0.0))) if not _is_empty(raw_sm) else None

        planned_qty = int(plan_info.get("qty", 0))
        next_plan_date = str(plan_info.get("next_date") or "")
        plan_type = str(plan_info.get("plan_type") or "")

        if clase in ("A", "B"):
            criticidad = "Vital"
        elif clase in ("C", "D"):
            criticidad = "Esencial"
        else:
            criticidad = "Vital" if planned_qty > 0 else "Deseable"

        sku_leads = leads_by_sku.get(sku, [])
        if len(sku_leads) >= 2:
            m_lt = sum(sku_leads) / float(len(sku_leads))
            lt_std = math.sqrt(sum((x - m_lt) ** 2 for x in sku_leads) / float(len(sku_leads) - 1))
        else:
            lt_std = max(1.0, round(lead_time * 0.22))

        ubicacion, aisle, row_num, shelf_num = deterministic_location(familia, sku)
        nombre_full = f"{descripcion} ({num_parte} · {tipo_equipo})" if num_parte else descripcion
        tag_equipo = f"{id_equipo} · {tipo_equipo}".strip(" ·")

        mat_dict = {
            "material_id": sku,
            "nombre": nombre_full,
            "categoria": familia,
            "unidad_medida": unidad,
            "bodega": f"Bodega {familia}",
            "ubicacion": ubicacion,
            "aisle": aisle,
            "row_num": row_num,
            "shelf_num": shelf_num,
            "stock_actual": stock_actual,
            "stock_transito": stock_transito,
            "lead_time_dias": lead_time,
            "lead_time_std_days": round(lt_std, 2),
            "costo_unitario": costo_unit,
            "costo_parada_dia": 0.0,
            "criticidad": criticidad,
            "area_operativa": tag_equipo or familia,
            "tag_equipo": tag_equipo or familia,
            "planta_alterna_excedente": "",
            "currency": "COP",
            "ecopetrol_class": clase,
            "tipo_codigo": tipo_codigo,
            "cantidad_instalada": cantidad_instalada,
            "horizonte_anios": horizonte_anios,
            "ref_pp": ref_pp,
            "ref_sm": ref_sm,
            "planned_qty": planned_qty,
            "next_plan_date": next_plan_date,
            "plan_type": plan_type,
            "shortage_months": shortage_months_by_sku.get(sku, 0),
            "on_time_delivery_pct": on_time_pct,
            "pending_plans_count": pending_plans_count,
            "specs": [
                {"k": "Marca", "v": marca or "Estándar"},
                {"k": "N° Parte", "v": num_parte or sku},
                {"k": "Equipo", "v": tag_equipo or familia},
                {"k": "Clase / Prov.", "v": f"Clase {clase} ({tipo_codigo}) · {id_proveedor}"},
            ],
        }
        materials.append(mat_dict)

        pts = sorted(hist_by_sku.get(sku, []), key=lambda x: x[0])
        if tipo_codigo.lower() == "nuevo":
            consumptions_by_sku[sku] = [0.0] * 12
        elif pts:
            consumptions_by_sku[sku] = [v for _, v in pts]
        else:
            consumptions_by_sku[sku] = [0.0] * 12

    warnings = [
        f"Libro oficial Ecopetrol procesado: {len(materials)} SKUs (Clases A/B/C/D/E), "
        f"{pending_plans_count} planes pendientes y {on_time_pct:.1f}% de entregas a tiempo."
    ]
    return materials, consumptions_by_sku, warnings


def inspect_uploaded_files(
    catalog_bytes: bytes,
    catalog_filename: str,
    consumptions_bytes: bytes | None = None,
    consumptions_filename: str | None = None,
) -> dict[str, Any]:
    if not consumptions_bytes and catalog_filename.lower().endswith((".xlsx", ".xls", ".xlsm")):
        sheets_all, sheet_names_all = _read_tabular_file(catalog_bytes, catalog_filename)
        if _is_official_ecopetrol_workbook(sheets_all):
            cat_key = _find_sheet_key(sheets_all, "catalogo")
            assert cat_key
            cat_cols, cat_rows = sheets_all[cat_key]
            mapping = _suggest_mapping(cat_cols, CATALOG_ALIASES)
            sample_rows = [
                {k: ("" if _is_empty(v) else v) for k, v in row.items()}
                for row in cat_rows[:5]
            ]
            return {
                "catalog_filename": catalog_filename,
                "consumptions_filename": None,
                "sheets": sheet_names_all,
                "catalog_columns": cat_cols,
                "consumption_columns": ["mes", "id_material", "demanda", "consumo", "faltante"],
                "suggested_mapping": mapping,
                "sample_rows": sample_rows,
                "detected_mode": "ecopetrol_official_workbook",
                "detected_currency": "COP",
                "warnings": [
                    "Formato oficial Hackathon Ecopetrol detectado (Catalogo + Parametros + Historico_mensual + Compras + Planes)."
                ],
            }
    (cat_cols, cat_rows), cons_sheet, sheet_names, mode = _split_frames(
        catalog_bytes, catalog_filename, consumptions_bytes, consumptions_filename
    )
    cons_cols = cons_sheet[0] if cons_sheet is not None else []

    mapping = _suggest_mapping(cat_cols, CATALOG_ALIASES)
    if cons_sheet is not None:
        mapping.update(_suggest_mapping(cons_cols, CONSUMPTION_ALIASES, prefix="cons_"))

    currency = _detect_currency(cat_cols, mapping)
    warnings: list[str] = []
    if "material_id" not in mapping:
        warnings.append("No se detectó columna obvia para 'material_id'; selecciona el campo manualmente.")
    if "ubicacion" not in mapping:
        warnings.append("Sin columna de ubicación física: se asignará Pasillo/Fila/Estante automáticamente por categoría.")
    if cons_sheet is None:
        wide_months = _extract_wide_month_cols(cat_cols)
        has_date_in_cat = any(_norm_col(c) in CONSUMPTION_ALIASES["fecha"] for c in cat_cols)
        has_qty_in_cat = any(_norm_col(c) in CONSUMPTION_ALIASES["cantidad_consumida"] for c in cat_cols)
        cat_id_col = mapping.get("material_id") or (cat_cols[0] if cat_cols else "")
        if has_date_in_cat and has_qty_in_cat and cat_id_col and _has_duplicates(cat_rows, cat_id_col):
            mode = "transactional"
        elif wide_months:
            mode = "wide_columns"
        elif "demanda_mensual" in mapping:
            mode = "summary_demand"
            warnings.append("Sin histórico mensual separado: se generará serie base a partir de 'demanda_mensual'.")
        else:
            warnings.append("Sin archivo de consumos: si el archivo no tiene columnas de fechas, se usará consumo base estimado.")

    sample_rows = [
        {k: ("" if _is_empty(v) else v) for k, v in row.items()}
        for row in cat_rows[:5]
    ]

    return {
        "catalog_filename": catalog_filename,
        "consumptions_filename": consumptions_filename,
        "sheets": sheet_names,
        "catalog_columns": cat_cols,
        "consumption_columns": cons_cols,
        "suggested_mapping": mapping,
        "sample_rows": sample_rows,
        "detected_mode": mode,
        "detected_currency": currency,
        "warnings": warnings,
    }


def parse_and_build_dataset(
    catalog_bytes: bytes,
    catalog_filename: str,
    consumptions_bytes: bytes | None = None,
    consumptions_filename: str | None = None,
    column_mapping: dict[str, str] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, list[float]], list[str]]:
    """Convierte archivos cargados en lista de materiales y series de consumo por SKU."""
    if not consumptions_bytes and catalog_filename.lower().endswith((".xlsx", ".xls", ".xlsm")):
        sheets_all, _ = _read_tabular_file(catalog_bytes, catalog_filename)
        if _is_official_ecopetrol_workbook(sheets_all):
            return _parse_official_ecopetrol_workbook(sheets_all)

    (cat_cols, cat_rows), cons_sheet, _, _ = _split_frames(
        catalog_bytes, catalog_filename, consumptions_bytes, consumptions_filename
    )
    auto_map = _suggest_mapping(cat_cols, CATALOG_ALIASES)
    if cons_sheet is not None:
        auto_map.update(
            _suggest_mapping(cons_sheet[0], CONSUMPTION_ALIASES, prefix="cons_")
        )
    if column_mapping:
        for k, v in column_mapping.items():
            if v:
                auto_map[k] = v

    currency = _detect_currency(cat_cols, auto_map)
    warnings: list[str] = []

    cat_id_col = auto_map.get("material_id") or (cat_cols[0] if cat_cols else "")
    has_date_in_cat = any(_norm_col(c) in CONSUMPTION_ALIASES["fecha"] for c in cat_cols)
    has_qty_in_cat = any(_norm_col(c) in CONSUMPTION_ALIASES["cantidad_consumida"] for c in cat_cols)

    if cons_sheet is None and has_date_in_cat and has_qty_in_cat and cat_id_col and _has_duplicates(cat_rows, cat_id_col):
        cons_sheet = (cat_cols, list(cat_rows))
        dedup_map: dict[str, dict[str, Any]] = {}
        for row in cat_rows:
            k = str(row.get(cat_id_col) or "").strip()
            if k:
                dedup_map[k] = row
        cat_rows = list(dedup_map.values())
        auto_map.update(
            _suggest_mapping(cons_sheet[0], CONSUMPTION_ALIASES, prefix="cons_")
        )

    def _get(row: dict[str, Any], field: str, default: Any = "") -> Any:
        col = auto_map.get(field)
        if col and col in row:
            val = row[col]
            if not _is_empty(val):
                return val
        return default

    materials: list[dict[str, Any]] = []
    seen_skus: set[str] = set()
    wide_month_cols = _extract_wide_month_cols(cat_cols)
    consumptions_by_sku: dict[str, list[float]] = {}

    for idx, row in enumerate(cat_rows):
        sku = str(_get(row, "material_id", f"MAT-{idx + 1:04d}")).strip()
        if not sku or sku.lower() == "nan" or sku in seen_skus:
            continue
        seen_skus.add(sku)

        nombre = str(_get(row, "nombre", f"Repuesto {sku}")).strip()
        categoria = str(_get(row, "categoria", "Repuestos Industriales")).strip() or "Repuestos Industriales"
        unidad = str(_get(row, "unidad_medida", "UND")).strip() or "UND"
        bodega = str(_get(row, "bodega", "Bodega Principal")).strip() or "Bodega Principal"
        tag_equipo = str(_get(row, "tag_equipo", "")).strip()
        area = str(_get(row, "area_operativa", tag_equipo or categoria)).strip() or categoria
        if not tag_equipo:
            tag_equipo = area
        planta_alterna = str(_get(row, "planta_alterna_excedente", "")).strip()
        criticidad = str(_get(row, "criticidad", "Esencial")).strip() or "Esencial"

        stock_actual = max(0, int(round(_parse_number(_get(row, "stock_actual", 5), 5.0))))
        stock_transito = max(0, int(round(_parse_number(_get(row, "stock_transito", 0), 0.0))))
        lead_time = max(1, int(round(_parse_number(_get(row, "lead_time_dias", 15), 15.0))))
        default_cost = 300.0 if currency == "USD" else 500000.0
        costo_unit = max(1.0, _parse_number(_get(row, "costo_unitario", default_cost), default_cost))
        costo_parada = max(0.0, _parse_number(_get(row, "costo_parada_dia", 0.0), 0.0))

        loc_raw = _get(row, "ubicacion", "")
        ubicacion, aisle, row_num, shelf_num = parse_location_components(
            str(loc_raw), categoria, sku
        )

        mat_dict = {
            "material_id": sku,
            "nombre": nombre,
            "categoria": categoria,
            "unidad_medida": unidad,
            "bodega": bodega,
            "ubicacion": ubicacion,
            "aisle": aisle,
            "row_num": row_num,
            "shelf_num": shelf_num,
            "stock_actual": stock_actual,
            "stock_transito": stock_transito,
            "lead_time_dias": lead_time,
            "costo_unitario": costo_unit,
            "costo_parada_dia": costo_parada,
            "criticidad": criticidad,
            "area_operativa": area,
            "tag_equipo": tag_equipo,
            "planta_alterna_excedente": planta_alterna,
            "currency": currency,
        }
        mat_dict["specs"] = parse_specs(_get(row, "especificaciones", ""), mat_dict)
        materials.append(mat_dict)

        if wide_month_cols:
            consumptions_by_sku[sku] = [
                max(0.0, _parse_number(row.get(c), 0.0)) for c in wide_month_cols
            ]
        elif "demanda_mensual" in auto_map:
            dm = max(0.0, _parse_number(_get(row, "demanda_mensual", 1.0), 1.0))
            consumptions_by_sku[sku] = [round(dm, 2)] * 12

    if cons_sheet is not None:
        cons_cols, cons_rows = cons_sheet
        cons_suggest = _suggest_mapping(cons_cols, CONSUMPTION_ALIASES)
        cons_id_col = auto_map.get("cons_material_id") or cons_suggest.get("material_id")
        cons_date_col = auto_map.get("cons_fecha") or cons_suggest.get("fecha")
        cons_qty_col = auto_map.get("cons_cantidad_consumida") or cons_suggest.get("cantidad_consumida")

        if cons_id_col and cons_qty_col:
            grouped: dict[tuple[str, str], float] = {}
            raw_by_sku: dict[str, list[float]] = {}
            parsed_yms: list[tuple[int, int]] = []

            for r in cons_rows:
                sku_val = str(r.get(cons_id_col) or "").strip()
                if not sku_val:
                    continue
                qty_val = max(0.0, _parse_number(r.get(cons_qty_col), 0.0))
                raw_by_sku.setdefault(sku_val, []).append(qty_val)
                if cons_date_col and cons_date_col in r:
                    ym_tuple = _parse_year_month(r.get(cons_date_col))
                    if ym_tuple:
                        parsed_yms.append(ym_tuple)
                        ym_key = f"{ym_tuple[0]:04d}-{ym_tuple[1]:02d}"
                        grouped[(sku_val, ym_key)] = grouped.get((sku_val, ym_key), 0.0) + qty_val

            if parsed_yms:
                all_periods = _month_span(min(parsed_yms), max(parsed_yms))
                for mat in materials:
                    sku = mat["material_id"]
                    consumptions_by_sku[sku] = [
                        float(grouped.get((sku, ym), 0.0)) for ym in all_periods
                    ]
            else:
                for sku, q_list in raw_by_sku.items():
                    consumptions_by_sku[sku] = q_list
        else:
            warnings.append("No se pudieron mapear columnas de SKU y cantidad en el archivo de consumos.")

    missing_hist = 0
    for mat in materials:
        sku = mat["material_id"]
        if sku not in consumptions_by_sku or len(consumptions_by_sku[sku]) == 0:
            missing_hist += 1
            base = max(1.0, round(mat["stock_actual"] * 0.2, 2))
            consumptions_by_sku[sku] = [base, 0.0, base, base, 0.0, base, base, 0.0, base, base, 0.0, base]
    if missing_hist > 0 and cons_sheet is not None:
        warnings.append(f"{missing_hist} materiales no tenían filas en consumos; se inicializaron con serie base.")

    if not any("ubicacion" == k for k in auto_map):
        warnings.append("Ubicación física generada automáticamente por categoría y código.")

    return materials, consumptions_by_sku, warnings
