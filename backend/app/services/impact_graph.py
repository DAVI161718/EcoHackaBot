"""Motor de Grafo de Impacto Operativo Multicapa, IRC/RAO, Simulador What-If y Cascada de Fallas."""
from __future__ import annotations

from collections import deque
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import re
import sqlite3
import time
from typing import Any

from app.db import get_active_dataset, list_materials

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
EPA_CACHE_PATH = REPO_ROOT / "data" / "open_data_epa_cache.json"
ELECTRICITY_TARIFF_COP_KWH = 857.0

# ---------------------------------------------------------------------------
# Catálogo determinista de Procesos, Máquinas SAP PM, Dependencias y Mamonal
# ---------------------------------------------------------------------------
PROCESS_DEFINITIONS: list[dict[str, Any]] = [
    {
        "process_id": "PROC_CRUDO",
        "name": "Destilación Atmosférica y Vacío (Crudo)",
        "costo_parada_hora_cop": 48_000_000.0,
        "consumo_kw": 1450.0,
        "factor_transicion_energetica": 1.00,
        "tag": "U-200",
    },
    {
        "process_id": "PROC_HDT",
        "name": "Hidrotratamiento (HDT)",
        "costo_parada_hora_cop": 36_000_000.0,
        "consumo_kw": 1120.0,
        "factor_transicion_energetica": 1.00,
        "tag": "U-300",
    },
    {
        "process_id": "PROC_FCC",
        "name": "Craqueo Catalítico Fluidizado (FCC)",
        "costo_parada_hora_cop": 62_000_000.0,
        "consumo_kw": 1850.0,
        "factor_transicion_energetica": 1.00,
        "tag": "U-400",
    },
    {
        "process_id": "PROC_AZUFRE",
        "name": "Peletizado Húmedo de Azufre (Reficar 2026)",
        "costo_parada_hora_cop": 29_000_000.0,
        "consumo_kw": 820.0,
        "factor_transicion_energetica": 1.15,
        "tag": "U-600",
    },
    {
        "process_id": "PROC_SERVICIOS",
        "name": "Servicios Industriales (Vapor, Aire y Energía)",
        "costo_parada_hora_cop": 41_000_000.0,
        "consumo_kw": 2100.0,
        "factor_transicion_energetica": 1.15,
        "tag": "U-700",
    },
    {
        "process_id": "PROC_H2",
        "name": "Piloto Hidrógeno Verde y Descarbonización",
        "costo_parada_hora_cop": 24_000_000.0,
        "consumo_kw": 960.0,
        "factor_transicion_energetica": 1.25,
        "tag": "U-500",
    },
]

MACHINE_DEFINITIONS: list[dict[str, Any]] = [
    {
        "asset_id": "MAQ_P201A",
        "tag_equipo": "P-201A",
        "nombre_equipo": "Bomba Carga Crudo Principal P-201A",
        "unidad_proceso": "PROC_CRUDO",
        "familia_equipo": "Bombas API 610",
        "criticidad_ram": "Vital",
        "costo_parada_hora_cop": 22_000_000.0,
        "consumo_kw": 420.0,
        "mtbf_nominal_horas": 7200,
        "factor_sobrecarga": 1.12,
        "factor_transicion_energetica": 1.00,
        "fecha_ultimo_mant": "2026-07-14",
        "horas_operacion_desde_mant": 4100,
        "costo_base_pm_cop": 18_500_000.0,
        "costo_mano_obra_mes_cop": 9_200_000.0,
    },
    {
        "asset_id": "MAQ_P201B",
        "tag_equipo": "P-201B",
        "nombre_equipo": "Bomba Carga Crudo Respaldo P-201B (N+1)",
        "unidad_proceso": "PROC_CRUDO",
        "familia_equipo": "Bombas API 610",
        "criticidad_ram": "Esencial",
        "costo_parada_hora_cop": 16_000_000.0,
        "consumo_kw": 410.0,
        "mtbf_nominal_horas": 7400,
        "factor_sobrecarga": 1.00,
        "factor_transicion_energetica": 1.00,
        "fecha_ultimo_mant": "2026-09-02",
        "horas_operacion_desde_mant": 2400,
        "costo_base_pm_cop": 16_000_000.0,
        "costo_mano_obra_mes_cop": 8_000_000.0,
    },
    {
        "asset_id": "MAQ_E402",
        "tag_equipo": "E-402",
        "nombre_equipo": "Intercambiador de Carga Crudo/HDT E-402",
        "unidad_proceso": "PROC_CRUDO",
        "familia_equipo": "Intercambiadores",
        "criticidad_ram": "Vital",
        "costo_parada_hora_cop": 28_000_000.0,
        "consumo_kw": 260.0,
        "mtbf_nominal_horas": 8800,
        "factor_sobrecarga": 1.08,
        "factor_transicion_energetica": 1.00,
        "fecha_ultimo_mant": "2026-06-18",
        "horas_operacion_desde_mant": 4800,
        "costo_base_pm_cop": 24_000_000.0,
        "costo_mano_obra_mes_cop": 10_500_000.0,
    },
    {
        "asset_id": "MAQ_V104",
        "tag_equipo": "V-104",
        "nombre_equipo": "Válvula Control Cabeza HDT V-104",
        "unidad_proceso": "PROC_HDT",
        "familia_equipo": "Válvulas de Control",
        "criticidad_ram": "Vital",
        "costo_parada_hora_cop": 24_000_000.0,
        "consumo_kw": 75.0,
        "mtbf_nominal_horas": 6500,
        "factor_sobrecarga": 1.15,
        "factor_transicion_energetica": 1.00,
        "fecha_ultimo_mant": "2026-05-20",
        "horas_operacion_desde_mant": 5100,
        "costo_base_pm_cop": 14_200_000.0,
        "costo_mano_obra_mes_cop": 7_100_000.0,
    },
    {
        "asset_id": "MAQ_K301",
        "tag_equipo": "K-301",
        "nombre_equipo": "Compresor Principal Reciclo HDT K-301",
        "unidad_proceso": "PROC_HDT",
        "familia_equipo": "Compresores",
        "criticidad_ram": "Vital",
        "costo_parada_hora_cop": 34_000_000.0,
        "consumo_kw": 890.0,
        "mtbf_nominal_horas": 8000,
        "factor_sobrecarga": 1.18,
        "factor_transicion_energetica": 1.00,
        "fecha_ultimo_mant": "2026-04-28",
        "horas_operacion_desde_mant": 5900,
        "costo_base_pm_cop": 36_000_000.0,
        "costo_mano_obra_mes_cop": 14_000_000.0,
    },
    {
        "asset_id": "MAQ_FCC_R1",
        "tag_equipo": "R-301",
        "nombre_equipo": "Soplador Regenerador Catalizador R-301",
        "unidad_proceso": "PROC_FCC",
        "familia_equipo": "Turbomaquinaria FCC",
        "criticidad_ram": "Vital",
        "costo_parada_hora_cop": 45_000_000.0,
        "consumo_kw": 1240.0,
        "mtbf_nominal_horas": 7800,
        "factor_sobrecarga": 1.15,
        "factor_transicion_energetica": 1.00,
        "fecha_ultimo_mant": "2026-06-05",
        "horas_operacion_desde_mant": 5300,
        "costo_base_pm_cop": 42_000_000.0,
        "costo_mano_obra_mes_cop": 16_000_000.0,
    },
    {
        "asset_id": "MAQ_V305",
        "tag_equipo": "V-305",
        "nombre_equipo": "Válvula Deslizante Regenerador FCC V-305",
        "unidad_proceso": "PROC_FCC",
        "familia_equipo": "Válvulas Críticas",
        "criticidad_ram": "Vital",
        "costo_parada_hora_cop": 38_000_000.0,
        "consumo_kw": 110.0,
        "mtbf_nominal_horas": 6200,
        "factor_sobrecarga": 1.20,
        "factor_transicion_energetica": 1.00,
        "fecha_ultimo_mant": "2026-05-12",
        "horas_operacion_desde_mant": 4950,
        "costo_base_pm_cop": 22_000_000.0,
        "costo_mano_obra_mes_cop": 9_500_000.0,
    },
    {
        "asset_id": "MAQ_PZ601",
        "tag_equipo": "PZ-601",
        "nombre_equipo": "Unidad Peletizado Húmedo de Azufre PZ-601",
        "unidad_proceso": "PROC_AZUFRE",
        "familia_equipo": "Peletizado Azufre",
        "criticidad_ram": "Vital",
        "costo_parada_hora_cop": 29_000_000.0,
        "consumo_kw": 620.0,
        "mtbf_nominal_horas": 6000,
        "factor_sobrecarga": 1.10,
        "factor_transicion_energetica": 1.15,
        "fecha_ultimo_mant": "2026-08-19",
        "horas_operacion_desde_mant": 3100,
        "costo_base_pm_cop": 21_000_000.0,
        "costo_mano_obra_mes_cop": 9_800_000.0,
    },
    {
        "asset_id": "MAQ_M701",
        "tag_equipo": "M-701",
        "nombre_equipo": "Motor Crítico Subestación / Vapor M-701",
        "unidad_proceso": "PROC_SERVICIOS",
        "familia_equipo": "Potencia Eléctrica",
        "criticidad_ram": "Vital",
        "costo_parada_hora_cop": 31_000_000.0,
        "consumo_kw": 1350.0,
        "mtbf_nominal_horas": 9000,
        "factor_sobrecarga": 1.10,
        "factor_transicion_energetica": 1.15,
        "fecha_ultimo_mant": "2026-07-01",
        "horas_operacion_desde_mant": 4200,
        "costo_base_pm_cop": 19_500_000.0,
        "costo_mano_obra_mes_cop": 8_600_000.0,
    },
    {
        "asset_id": "MAQ_B304",
        "tag_equipo": "B-304",
        "nombre_equipo": "Aeroenfriador Servicios Auxiliares B-304",
        "unidad_proceso": "PROC_SERVICIOS",
        "familia_equipo": "Transferencia Térmica",
        "criticidad_ram": "Esencial",
        "costo_parada_hora_cop": 14_500_000.0,
        "consumo_kw": 380.0,
        "mtbf_nominal_horas": 7000,
        "factor_sobrecarga": 1.05,
        "factor_transicion_energetica": 1.15,
        "fecha_ultimo_mant": "2026-09-18",
        "horas_operacion_desde_mant": 2150,
        "costo_base_pm_cop": 11_000_000.0,
        "costo_mano_obra_mes_cop": 5_400_000.0,
    },
    {
        "asset_id": "MAQ_EL501",
        "tag_equipo": "EL-501",
        "nombre_equipo": "Electrolizador Hidrógeno Verde EL-501",
        "unidad_proceso": "PROC_H2",
        "familia_equipo": "Hidrógeno Verde",
        "criticidad_ram": "Vital",
        "costo_parada_hora_cop": 20_000_000.0,
        "consumo_kw": 680.0,
        "mtbf_nominal_horas": 5800,
        "factor_sobrecarga": 1.08,
        "factor_transicion_energetica": 1.25,
        "fecha_ultimo_mant": "2026-08-05",
        "horas_operacion_desde_mant": 3400,
        "costo_base_pm_cop": 26_000_000.0,
        "costo_mano_obra_mes_cop": 11_200_000.0,
    },
    {
        "asset_id": "MAQ_C502",
        "tag_equipo": "C-502",
        "nombre_equipo": "Compresor H2 Alta Presión & Microrred C-502",
        "unidad_proceso": "PROC_H2",
        "familia_equipo": "Hidrógeno Verde",
        "criticidad_ram": "Vital",
        "costo_parada_hora_cop": 18_500_000.0,
        "consumo_kw": 440.0,
        "mtbf_nominal_horas": 6100,
        "factor_sobrecarga": 1.10,
        "factor_transicion_energetica": 1.25,
        "fecha_ultimo_mant": "2026-07-22",
        "horas_operacion_desde_mant": 3700,
        "costo_base_pm_cop": 23_000_000.0,
        "costo_mano_obra_mes_cop": 9_900_000.0,
    },
]

DEPENDENCY_DEFINITIONS: list[tuple[str, str, str, str, str, float, str]] = [
    ("MAQUINA", "MAQ_P201A", "PROCESO", "PROC_CRUDO", "REDUNDANTE_N1", 25.0, "Bombeo principal crudo con respaldo P-201B"),
    ("MAQUINA", "MAQ_P201B", "PROCESO", "PROC_CRUDO", "REDUNDANTE_N1", 25.0, "Bomba respaldo N+1 de carga a Crudo"),
    ("MAQUINA", "MAQ_E402", "PROCESO", "PROC_CRUDO", "SERIE_BLOQUEANTE", 100.0, "Precalentamiento crudo indispensable en serie"),
    ("MAQUINA", "MAQ_E402", "MAQUINA", "MAQ_K301", "APOYO_AUXILIAR", 20.0, "Carga térmica alimenta sección HDT"),
    ("MAQUINA", "MAQ_V104", "PROCESO", "PROC_HDT", "SERIE_BLOQUEANTE", 100.0, "Control de presión de cabeza HDT"),
    ("MAQUINA", "MAQ_K301", "PROCESO", "PROC_HDT", "SERIE_BLOQUEANTE", 100.0, "Reciclo de hidrógeno crítico para HDT"),
    ("MAQUINA", "MAQ_K301", "PROCESO", "PROC_FCC", "APOYO_AUXILIAR", 18.0, "Alimentación hidrotratada hacia FCC"),
    ("MAQUINA", "MAQ_V305", "MAQUINA", "MAQ_FCC_R1", "SERIE_BLOQUEANTE", 100.0, "Control flujo catalizador hacia regenerador"),
    ("MAQUINA", "MAQ_FCC_R1", "PROCESO", "PROC_FCC", "SERIE_BLOQUEANTE", 100.0, "Regeneración continua del catalizador FCC"),
    ("MAQUINA", "MAQ_PZ601", "PROCESO", "PROC_AZUFRE", "SERIE_BLOQUEANTE", 100.0, "Formación y solidificación de azufre húmedo"),
    ("MAQUINA", "MAQ_M701", "PROCESO", "PROC_SERVICIOS", "SERIE_BLOQUEANTE", 100.0, "Suministro eléctrico y vapor de servicios"),
    ("MAQUINA", "MAQ_M701", "MAQUINA", "MAQ_PZ601", "APOYO_AUXILIAR", 22.0, "Alimentación vapor y potencia a peletizado"),
    ("MAQUINA", "MAQ_B304", "PROCESO", "PROC_SERVICIOS", "APOYO_AUXILIAR", 15.0, "Disipación térmica auxiliar servicios"),
    ("MAQUINA", "MAQ_EL501", "MAQUINA", "MAQ_C502", "SERIE_BLOQUEANTE", 100.0, "Generación H2 verde alimenta compresor"),
    ("MAQUINA", "MAQ_C502", "PROCESO", "PROC_H2", "SERIE_BLOQUEANTE", 100.0, "Compresión y entrega de H2 verde"),
]

MAMONAL_SUPPLIERS: list[tuple[str, str, str, list[str], str, int, int, float, int]] = [
    ("SUP_MAM_01", "Astillero Naval Mamonal S.A.S.", "ASTILLERO", ["Rotación y Transmisión", "Transferencia Térmica", "Potencia Eléctrica y Auxiliares"], "ISO 9001, API 610", 9, 30, 0.94, 1),
    ("SUP_MAM_02", "Metalmecánica Bolívar PQP", "MAMONAL", ["Sellado y Contención", "Control y Regulación de Flujo", "Potencia Eléctrica y Auxiliares"], "ISO 9001, ASME VIII", 7, 45, 0.92, 1),
    ("SUP_MAM_03", "Sellos & Elastómeros Cartagena", "MAMONAL", ["Sellado y Contención"], "ISO 9001, API 682", 6, 60, 0.95, 1),
    ("SUP_MAM_04", "Mecanizados del Caribe S.A.S.", "MAMONAL", ["Rotación y Transmisión", "Control y Regulación de Flujo"], "ISO 9001", 8, 35, 0.91, 1),
    ("SUP_MAM_05", "Hidráulica Industrial Bahía", "CARTAGENA", ["Control y Regulación de Flujo", "Sellado y Contención"], "ISO 9001, ISO 4413", 10, 28, 0.89, 1),
    ("SUP_MAM_06", "Aceros y Bridas de Mamonal", "MAMONAL", ["Potencia Eléctrica y Auxiliares", "Transferencia Térmica"], "ASTM/ASME, ISO 9001", 5, 80, 0.96, 1),
    ("SUP_MAM_07", "Intercambiadores & Calderería CTG", "MAMONAL", ["Transferencia Térmica"], "ASME VIII, TEMA", 12, 16, 0.90, 1),
    ("SUP_MAM_08", "Automatización y Lazos Caribe", "CARTAGENA", ["Instrumentación y Protección"], "ISO 9001, ISA-84", 11, 24, 0.88, 1),
    ("SUP_MAM_09", "Electrobobinados Industrial Bolívar", "MAMONAL", ["Potencia Eléctrica y Auxiliares"], "IEEE, ISO 9001", 9, 20, 0.93, 1),
    ("SUP_MAM_10", "Turbos & Rodamientos Cartagena", "MAMONAL", ["Rotación y Transmisión"], "ISO 9001, ISO 1940", 7, 40, 0.92, 1),
    ("SUP_MAM_11", "Válvulas & Actuadores del Norte", "CARTAGENA", ["Control y Regulación de Flujo"], "API 598, ISO 9001", 11, 22, 0.90, 1),
    ("SUP_MAM_12", "Soldaduras Especiales C5-M", "ASTILLERO", ["Transferencia Térmica", "Potencia Eléctrica y Auxiliares"], "ISO 12944 C5-M, AWS", 8, 32, 0.94, 1),
    ("SUP_MAM_13", "Instrumentos & Protección Bahía", "CARTAGENA", ["Instrumentación y Protección"], "ATEX/IECEx, ISO 9001", 14, 18, 0.87, 1),
    ("SUP_MAM_14", "Empaquetaduras Espirometálicas CTG", "MAMONAL", ["Sellado y Contención", "Transferencia Térmica"], "API 601, ISO 9001", 5, 90, 0.96, 1),
    ("SUP_MAM_15", "Clúster Astillero Metalmecánico 4IR", "ASTILLERO", ["Rotación y Transmisión", "Control y Regulación de Flujo", "Potencia Eléctrica y Auxiliares"], "ISO 9001, ISO 55000", 10, 50, 0.91, 1),
]

FUNCTIONAL_TEMPLATES: dict[str, dict[str, str]] = {
    "Sellado y Contención": {
        "funcion_fisica": "Contiene fluidos presurizados entre eje rotativo/brida y carcasa evitando fugas de hidrocarburo o gas.",
        "modo_falla_principal": "Desgaste abrasivo de caras de sello y cristalización de elastómeros por salinidad marina C5-M.",
        "importancia_flujo": "BLOQUEANTE_TOTAL",
    },
    "Rotación y Transmisión": {
        "funcion_fisica": "Soporta cargas radiales y axiales del rotor manteniendo alineación dinámica bajo operación continua.",
        "modo_falla_principal": "Fatiga de pistas, corrosión por humedad salina y gripado por vibración o pérdida de película lubricante.",
        "importancia_flujo": "BLOQUEANTE_TOTAL",
    },
    "Control y Regulación de Flujo": {
        "funcion_fisica": "Modula presión, caudal y corte seguro de corrientes de proceso mediante actuadores e internos calibrados.",
        "modo_falla_principal": "Erosión en asiento/obturador, histéresis del posicionador o corrosión del diafragma neumático.",
        "importancia_flujo": "BLOQUEANTE_TOTAL",
    },
    "Transferencia Térmica": {
        "funcion_fisica": "Intercambia energía térmica entre corrientes de proceso garantizando temperatura óptima sin coquificación.",
        "modo_falla_principal": "Ensuciamiento, picadura por cloruros (C5-M) o fuga en empaquetaduras espirometálicas.",
        "importancia_flujo": "DEGRADA_CAPACIDAD",
    },
    "Instrumentación y Protección": {
        "funcion_fisica": "Mide variables críticas de lazo (presión, vibración, gas, temperatura) y dispara enclavamientos de seguridad ESD.",
        "modo_falla_principal": "Deriva de calibración, falla de tarjeta electrónica por corrosión ambiental o pérdida de lazo 4-20 mA.",
        "importancia_flujo": "PROTECCION_SEGURIDAD",
    },
    "Potencia Eléctrica y Auxiliares": {
        "funcion_fisica": "Entrega torque motriz, ventilación forzada y soporte mecánico estructural a unidades de proceso y servicios.",
        "modo_falla_principal": "Sobrecalentamiento de aislamiento, corrosión en bornes C5-M o fatiga mecánica en sujeciones.",
        "importancia_flujo": "AUXILIAR",
    },
}


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")


def _classify_functional_category(material: dict[str, Any]) -> tuple[str, str]:
    txt = (
        f"{material.get('nombre', '')} {material.get('categoria', '')} "
        f"{material.get('tag_equipo', '')} {material.get('area_operativa', '')}"
    ).lower()
    if any(k in txt for k in ("sello", "empaque", "empaquet", "o-ring", "junta", "mecánico")):
        return "Sellado y Contención", "Sellos / Empaquetaduras"
    if any(k in txt for k in ("rodamiento", "cojinete", "eje", "acople", "impulsor", "rotor", "camisa")):
        return "Rotación y Transmisión", "Rodamientos / Rotativos"
    if any(k in txt for k in ("válvula", "valvula", "actuador", "posicionador", "diafragma", "regulador")):
        return "Control y Regulación de Flujo", "Válvulas y Actuadores"
    if any(k in txt for k in ("intercambiador", "tubo", "térmic", "calor", "enfriador", "ventilador")):
        return "Transferencia Térmica", "Intercambiadores / Enfriamiento"
    if any(k in txt for k in ("sensor", "detector", "transmisor", "termopar", "instrument", "módulo", "modulo", "protección", "proteccion", "relé")):
        return "Instrumentación y Protección", "Sensores y Lazos ESD"
    return "Potencia Eléctrica y Auxiliares", "Eléctrico / Bridas / Auxiliar"


def _classify_transition_tag(material: dict[str, Any], category_func: str) -> tuple[str, float]:
    txt = f"{material.get('nombre', '')} {material.get('tag_equipo', '')} {material.get('area_operativa', '')}".lower()
    if any(k in txt for k in ("azufre", "pelet", "pz-")):
        return "PELETIZADO_AZUFRE", 1.15
    if any(k in txt for k in ("h2", "hidróg", "hidrog", "electrol")):
        return "HIDROGENO_VERDE", 1.25
    if category_func in ("Potencia Eléctrica y Auxiliares", "Transferencia Térmica") or "subestación" in txt or "motor" in txt:
        return "EFICIENCIA_ENERGETICA_MICRORRED", 1.15
    return "ESTANDAR", 1.00


def _compute_local_sourcing(material: dict[str, Any], cat_func: str) -> tuple[str, float]:
    txt = f"{material.get('nombre', '')} {material.get('categoria', '')}".lower()
    is_oem = any(k in txt for k in ("plc", "esd", "chip", "firmware", "patent", "propietario", "oem"))
    if is_oem:
        return "OEM_PROPIETARIO_IMPORTADO", 0.22
    base = 0.78 if cat_func in ("Sellado y Contención", "Rotación y Transmisión", "Potencia Eléctrica y Auxiliares", "Transferencia Térmica") else 0.68
    if any(k in txt for k in ("brida", "empaque", "perno", "camisa", "acople", "ventilador", "válvula", "valvula", "junta")):
        base = min(0.96, base + 0.14)
    origen = "NO_PROPIETARIO_LOCALIZABLE" if base >= 0.70 else "OEM_PROPIETARIO_IMPORTADO"
    return origen, round(base, 2)


def _select_machines_for_material(
    material: dict[str, Any], cat_func: str, idx: int
) -> list[str]:
    txt = f"{material.get('nombre', '')} {material.get('tag_equipo', '')} {material.get('area_operativa', '')}".lower()
    links: list[str] = []
    if "azufre" in txt or "pelet" in txt:
        links.append("MAQ_PZ601")
    if "hidróg" in txt or "electrol" in txt or "h2" in txt:
        links.extend(["MAQ_EL501", "MAQ_C502"])
    if not links:
        if cat_func == "Sellado y Contención":
            # Sello compartido en bombas N+1 en algunos casos para modelar riesgo compartido
            links = ["MAQ_P201A", "MAQ_P201B"] if idx % 3 == 0 else ["MAQ_P201A"]
        elif cat_func == "Rotación y Transmisión":
            links = ["MAQ_K301"] if idx % 2 == 0 else ["MAQ_FCC_R1", "MAQ_P201A"]
        elif cat_func == "Control y Regulación de Flujo":
            links = ["MAQ_V104"] if idx % 2 == 0 else ["MAQ_V305"]
        elif cat_func == "Transferencia Térmica":
            links = ["MAQ_E402"] if idx % 2 == 0 else ["MAQ_B304"]
        elif cat_func == "Instrumentación y Protección":
            links = ["MAQ_PZ601", "MAQ_V104"] if idx % 3 == 0 else ["MAQ_EL501"]
        else:
            links = ["MAQ_M701"] if idx % 2 == 0 else ["MAQ_C502"]
    return list(dict.fromkeys(links))[:2]


def _normalize_tokens(text: str) -> set[str]:
    stop = {"de", "la", "el", "en", "para", "con", "y", "a", "del", "np", "s", "und", "kit"}
    words = re.findall(r"[a-z0-9áéíóúñ]+", (text or "").lower())
    return {w for w in words if len(w) > 1 and w not in stop}


def _detect_duplicates_nlp(materials: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Similitud léxica TF-token + coeficientes de atributo para detectar duplicados MDM."""
    dups: list[dict[str, Any]] = []
    tokens_cache = [(m, _normalize_tokens(f"{m['nombre']} {m['categoria']}")) for m in materials]
    seen_pairs: set[tuple[str, str]] = set()
    for i, (m1, t1) in enumerate(tokens_cache):
        if not t1:
            continue
        for j in range(i + 1, min(i + 18, len(tokens_cache))):
            m2, t2 = tokens_cache[j]
            if m1["categoria"] != m2["categoria"] or not t2:
                continue
            inter = len(t1 & t2)
            union = len(t1 | t2)
            if union == 0:
                continue
            jaccard = inter / union
            prefix_bonus = 0.15 if m1["nombre"].split(" ")[0].lower() == m2["nombre"].split(" ")[0].lower() else 0.0
            score = min(0.99, round(0.85 * jaccard + prefix_bonus, 3))
            if score >= 0.68:
                pair_key = tuple(sorted((m1["material_id"], m2["material_id"])))
                if pair_key in seen_pairs:
                    continue
                seen_pairs.add(pair_key)  # type: ignore[arg-type]
                overlap_qty = min(int(m1.get("stock_actual") or 0), int(m2.get("stock_actual") or 0))
                unit_cost = min(float(m1.get("costo_unitario") or 0), float(m2.get("costo_unitario") or 0))
                dups.append(
                    {
                        "source_sku": m1["material_id"],
                        "target_sku": m2["material_id"],
                        "score_similitud": score,
                        "ahorro_deduplicacion_cop": round(overlap_qty * unit_cost, 2),
                        "criterio": f"Coincidencia técnica {m1['categoria']} ({int(score * 100)}%)",
                    }
                )
    dups.sort(key=lambda d: (-d["score_similitud"], -d["ahorro_deduplicacion_cop"]))
    return dups[:12]


def _load_epa_records() -> list[dict[str, Any]]:
    if EPA_CACHE_PATH.exists():
        try:
            data = json.loads(EPA_CACHE_PATH.read_text(encoding="utf-8"))
            recs = data.get("records") or []
            if recs:
                return recs
        except Exception:
            pass
    return [
        {
            "fecha": "2026-12-01",
            "fuente": "EPA_CARTAGENA",
            "humedad_relativa_pct": 83.2,
            "temp_c": 32.6,
            "pm10_salinidad_idx": 0.76,
            "indice_corrosividad_calculado": 0.35,
            "demora_puerto_promedio_dias": 8.2,
        }
    ]


def ensure_graph_seeded(conn: sqlite3.Connection, force_relink: bool = False) -> None:
    """Sincroniza de forma determinista el grafo multicapa sobre los materiales activos."""
    has_machines = conn.execute("SELECT COUNT(*) FROM assets_machines").fetchone()[0]
    if has_machines == 0:
        with conn:
            for m in MACHINE_DEFINITIONS:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO assets_machines (
                        asset_id, tag_equipo, nombre_equipo, unidad_proceso, familia_equipo,
                        criticidad_ram, costo_parada_hora_cop, consumo_kw, mtbf_nominal_horas,
                        factor_sobrecarga, factor_transicion_energetica, fecha_ultimo_mant,
                        horas_operacion_desde_mant, costo_base_pm_cop, costo_mano_obra_mes_cop
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        m["asset_id"], m["tag_equipo"], m["nombre_equipo"], m["unidad_proceso"],
                        m["familia_equipo"], m["criticidad_ram"], m["costo_parada_hora_cop"],
                        m["consumo_kw"], m["mtbf_nominal_horas"], m["factor_sobrecarga"],
                        m["factor_transicion_energetica"], m["fecha_ultimo_mant"],
                        m["horas_operacion_desde_mant"], m["costo_base_pm_cop"],
                        m["costo_mano_obra_mes_cop"],
                    ),
                )

    has_deps = conn.execute("SELECT COUNT(*) FROM asset_dependencies").fetchone()[0]
    if has_deps == 0:
        with conn:
            for d in DEPENDENCY_DEFINITIONS:
                conn.execute(
                    """
                    INSERT INTO asset_dependencies (
                        origen_tipo, origen_id, destino_tipo, destino_id,
                        tipo_enlace, factor_degradacion_pct, descripcion_flujo
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    d,
                )

    has_sups = conn.execute("SELECT COUNT(*) FROM local_suppliers_mamonal").fetchone()[0]
    if has_sups == 0:
        with conn:
            for s in MAMONAL_SUPPLIERS:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO local_suppliers_mamonal (
                        supplier_id, nombre_proveedor, zona, especialidades_json,
                        certificaciones, lead_time_local_dias, capacidad_mensual,
                        indice_confiabilidad, es_mipyme_local
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (s[0], s[1], s[2], json.dumps(s[3], ensure_ascii=False), s[4], s[5], s[6], s[7], s[8]),
                )

    has_env = conn.execute("SELECT COUNT(*) FROM environmental_open_data").fetchone()[0]
    if has_env == 0:
        with conn:
            for rec in _load_epa_records():
                conn.execute(
                    """
                    INSERT INTO environmental_open_data (
                        fecha, fuente, humedad_relativa_pct, temp_c, pm10_salinidad_idx,
                        indice_corrosividad_calculado, demora_puerto_promedio_dias
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        rec["fecha"], rec["fuente"], rec["humedad_relativa_pct"],
                        rec["temp_c"], rec["pm10_salinidad_idx"],
                        rec["indice_corrosividad_calculado"], rec["demora_puerto_promedio_dias"],
                    ),
                )

    mats = list_materials(conn)
    missing_tax = conn.execute(
        "SELECT COUNT(*) FROM materials m LEFT JOIN part_taxonomy_catalog p ON m.material_id = p.sku_id WHERE p.sku_id IS NULL"
    ).fetchone()[0]
    missing_links = conn.execute(
        "SELECT COUNT(*) FROM materials m LEFT JOIN part_asset_links l ON m.material_id = l.sku_id WHERE l.sku_id IS NULL"
    ).fetchone()[0]
    orphan_tax = conn.execute(
        "SELECT COUNT(*) FROM part_taxonomy_catalog p LEFT JOIN materials m ON p.sku_id = m.material_id WHERE m.material_id IS NULL"
    ).fetchone()[0]

    if force_relink or missing_tax > 0 or missing_links > 0 or orphan_tax > 0:
        if orphan_tax > 0 and not force_relink:
            with conn:
                conn.execute("DELETE FROM part_taxonomy_catalog WHERE sku_id NOT IN (SELECT material_id FROM materials)")
                conn.execute("DELETE FROM part_asset_links WHERE sku_id NOT IN (SELECT material_id FROM materials)")
        existing_tax = {
            r["sku_id"] for r in conn.execute("SELECT sku_id FROM part_taxonomy_catalog").fetchall()
        }
        existing_links = {
            r["sku_id"] for r in conn.execute("SELECT DISTINCT sku_id FROM part_asset_links").fetchall()
        }
        with conn:
            if force_relink:
                conn.execute("DELETE FROM part_taxonomy_catalog")
                conn.execute("DELETE FROM part_asset_links")
                existing_tax.clear()
                existing_links.clear()
            for idx, m in enumerate(mats):
                sku = m["material_id"]
                cat_func, subcat = _classify_functional_category(m)
                trans_tag, _ = _classify_transition_tag(m, cat_func)
                origen, local_score = _compute_local_sourcing(m, cat_func)
                tpl = FUNCTIONAL_TEMPLATES[cat_func]
                if sku not in existing_tax:
                    conn.execute(
                        """
                        INSERT OR REPLACE INTO part_taxonomy_catalog (
                            sku_id, categoria_funcional, subcategoria, especificaciones_nlp_json,
                            funcion_fisica, modo_falla_principal, importancia_flujo,
                            origen_abastecimiento, etiqueta_transicion_energetica,
                            exposicion_c5m, local_sourcing_score
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            sku,
                            cat_func,
                            subcat,
                            json.dumps(m.get("specs") or [], ensure_ascii=False),
                            tpl["funcion_fisica"],
                            tpl["modo_falla_principal"],
                            tpl["importancia_flujo"],
                            origen,
                            trans_tag,
                            "ALTA_COSTA_MAMONAL" if m.get("ved_class") == "Vital" else "MEDIA",
                            local_score,
                        ),
                    )
                if sku not in existing_links:
                    target_machines = _select_machines_for_material(m, cat_func, idx)
                    detiene = 1 if tpl["importancia_flujo"] in ("BLOQUEANTE_TOTAL", "PROTECCION_SEGURIDAD") else 0
                    for a_id in target_machines:
                        conn.execute(
                            """
                            INSERT INTO part_asset_links (
                                sku_id, asset_id, cantidad_instalada, detiene_equipo,
                                dias_reparacion_instalacion, rol_en_maquina
                            ) VALUES (?, ?, ?, ?, ?, ?)
                            """,
                            (
                                sku,
                                a_id,
                                max(1, int(m.get("cantidad_instalada") or 2)),
                                detiene,
                                2 if detiene else 1,
                                cat_func,
                            ),
                        )


def _get_latest_env(conn: sqlite3.Connection) -> dict[str, Any]:
    row = conn.execute(
        "SELECT * FROM environmental_open_data ORDER BY reg_id DESC LIMIT 1"
    ).fetchone()
    if row:
        return dict(row)
    return _load_epa_records()[-1]


def _compute_sku_irc_and_metrics(
    m: dict[str, Any],
    tax: dict[str, Any],
    linked_machines: list[dict[str, Any]],
    suppliers: list[dict[str, Any]],
    corrosivity: float,
    delay_days: int = 0,
    service_level_target: float = 0.95,
) -> dict[str, Any]:
    net_pos = int(m.get("net_position", m.get("stock_actual", 0)))
    rop_base = max(1, int(m.get("rop") or 1))
    ss_base = max(0, int(m.get("safety_stock") or 0))
    daily_demand = max(0.01, float(m.get("daily_demand") or 0.02))
    base_lt = max(5, int(m.get("lead_time_dias") or 30))

    # Ajuste por nivel de servicio y retraso What-If
    z_mult = 1.0 if service_level_target <= 0.92 else (1.15 if service_level_target <= 0.96 else 1.35)
    c5m_wear_mult = 1.0 + max(0.0, corrosivity - 0.25) * 0.85
    sim_lt = max(3, int(round(base_lt + delay_days)))
    sim_ss = int(round(ss_base * z_mult * c5m_wear_mult))
    sim_rop = max(1, int(round(daily_demand * sim_lt + sim_ss)))

    # Probabilidad de quiebre P_quiebre ∈ [0, 1]
    coverage_days = net_pos / daily_demand if daily_demand > 0 else 999.0
    if net_pos <= 0:
        p_quiebre = 0.98
    elif net_pos < sim_rop:
        shortfall = (sim_rop - net_pos) / max(1.0, float(sim_rop))
        p_quiebre = min(0.95, max(0.28, 0.35 + 0.60 * shortfall))
    elif coverage_days < sim_lt:
        p_quiebre = min(0.65, max(0.18, (sim_lt - coverage_days) / max(1.0, float(sim_lt))))
    else:
        p_quiebre = max(0.02, 0.14 * (sim_rop / max(1.0, float(net_pos))))

    # Impacto lucro cesante agregado desde máquinas conectadas
    lucro_hora = 0.0
    max_aging = 0.2
    max_trans_mult = 1.0
    for maq in linked_machines:
        lucro_hora += float(maq.get("costo_parada_hora_cop") or 18_000_000.0)
        mtbf_nom = max(1000.0, float(maq.get("mtbf_nominal_horas") or 6000.0))
        sobrecarga = float(maq.get("factor_sobrecarga") or 1.0)
        mtbf_adj = mtbf_nom / (1.0 + 1.8 * corrosivity + 0.35 * max(0.0, sobrecarga - 1.0))
        ratio_desg = float(maq.get("horas_operacion_desde_mant") or 2400) / mtbf_adj
        max_aging = max(max_aging, min(1.0, ratio_desg))
        max_trans_mult = max(max_trans_mult, float(maq.get("factor_transicion_energetica") or 1.0))

    if not linked_machines:
        lucro_hora = max(8_000_000.0, float(m.get("costo_parada_dia") or 120_000_000.0) / 24.0)

    tag_t = tax.get("etiqueta_transicion_energetica") or "ESTANDAR"
    if tag_t == "HIDROGENO_VERDE":
        max_trans_mult = max(max_trans_mult, 1.25)
    elif tag_t in ("PELETIZADO_AZUFRE", "EFICIENCIA_ENERGETICA_MICRORRED"):
        max_trans_mult = max(max_trans_mult, 1.15)

    unit_cost = max(1.0, float(m.get("costo_unitario") or 500_000.0))
    rao = (24.0 * lucro_hora) / unit_cost
    asymmetry_norm = min(1.0, math.log10(1.0 + rao) / 5.0)
    lt_norm = min(1.0, sim_lt / 120.0)
    lucro_norm = min(1.0, lucro_hora / 60_000_000.0)

    # Fórmula exacta especificada: pesos (0.30, 0.20, 0.25, 0.15, 0.10)
    comp_q = 0.30 * p_quiebre
    comp_lt = 0.20 * lt_norm
    comp_in = 0.25 * lucro_norm
    comp_as = 0.15 * asymmetry_norm
    comp_c = 0.10 * max_aging
    irc_raw = 100.0 * (comp_q + comp_lt + comp_in + comp_as + comp_c)
    irc_final = round(min(100.0, max(1.0, irc_raw * max_trans_mult)), 1)

    total_sum = max(1e-6, comp_q + comp_lt + comp_in + comp_as + comp_c)
    xai_breakdown = {
        "prob_quiebre_pct": round(100.0 * comp_q / total_sum, 1),
        "lead_time_p85_pct": round(100.0 * comp_lt / total_sum, 1),
        "lucro_cesante_grafo_pct": round(100.0 * comp_in / total_sum, 1),
        "asimetria_pieza_barata_pct": round(100.0 * comp_as / total_sum, 1),
        "envejecimiento_c5m_pct": round(100.0 * comp_c / total_sum, 1),
        "multiplicador_transicion": max_trans_mult,
    }

    # Capital congelado (Slow-moving / sobrestock) + sugerencia STO
    stock_phys = int(m.get("stock_actual") or 0)
    excess = max(0, int(m.get("excess_units") or 0))
    cov_meses = float(m.get("days_of_coverage") or 0.0) / 30.0
    es_congelado = bool(
        (cov_meses > 24.0 or (excess > 0 and stock_phys > 2.0 * sim_rop))
        and float(m.get("adi") or 0.0) >= 1.32
        and (m.get("plan_type") or "") != "PM03"
    )
    cap_congelado = float(m.get("immobilized_capital") or 0.0) if es_congelado else 0.0

    # Match mejor proveedor local Mamonal cuando aplica
    cat_func = tax.get("categoria_funcional") or "Potencia Eléctrica y Auxiliares"
    local_score = float(tax.get("local_sourcing_score") or 0.0)
    best_sup = None
    for s in suppliers:
        specs = json.loads(s["especialidades_json"])
        if cat_func in specs:
            if not best_sup or s["lead_time_local_dias"] < best_sup["lead_time_local_dias"]:
                best_sup = s
    can_local = bool(local_score >= 0.70 and best_sup and (p_quiebre > 0.25 or delay_days >= 10))

    if irc_final >= 85:
        irc_band = "CRITICO"
    elif irc_final >= 65:
        irc_band = "ALTO"
    elif irc_final >= 40:
        irc_band = "ATENCION"
    else:
        irc_band = "NORMAL"

    order_qty_sim = max(0, sim_rop + int(round(daily_demand * 30)) - net_pos)
    if m.get("order_qty") and delay_days == 0 and abs(service_level_target - 0.95) < 0.02:
        order_qty_sim = int(m["order_qty"])

    sto_plant = m.get("planta_alterna_excedente") or (
        "CENIT_COV" if "Cartagena" not in str(m.get("bodega", "")) else "REF_BAR"
    )

    xai_text = (
        f"IRC {irc_final}/100 ({irc_band}) · P(quiebre) {int(p_quiebre * 100)}% en LT {sim_lt}d. "
        f"RAO={rao:,.0f}x ($ {unit_cost:,.0f} COP protegiendo ${lucro_hora:,.0f} COP/h). "
    )
    if can_local and best_sup:
        xai_text += (
            f"Localización recomendada con {best_sup['nombre_proveedor']} ({best_sup['zona']}) "
            f"bajando LT a {best_sup['lead_time_local_dias']}d."
        )
    elif es_congelado:
        xai_text += f"Capital congelado (${cap_congelado:,.0f} COP); priorizar traslado STO hacia {sto_plant}."

    return {
        "sku_id": m["material_id"],
        "irc_score": irc_final,
        "irc_band": irc_band,
        "rao_asimetria": round(rao, 1),
        "p_quiebre": round(p_quiebre, 3),
        "sim_lt_dias": sim_lt,
        "sim_rop": sim_rop,
        "sim_ss": sim_ss,
        "sim_order_qty": order_qty_sim,
        "lucro_cesante_hora_cop": round(lucro_hora, 2),
        "es_capital_congelado": es_congelado,
        "capital_congelado_cop": round(cap_congelado, 2),
        "sto_sugerido": sto_plant if es_congelado else "",
        "can_local_sourcing": can_local,
        "local_supplier_id": best_sup["supplier_id"] if best_sup else None,
        "local_supplier_name": best_sup["nombre_proveedor"] if best_sup else None,
        "local_lead_time_dias": best_sup["lead_time_local_dias"] if best_sup else None,
        "xai_breakdown": xai_breakdown,
        "xai_verdict": xai_text,
    }


def build_operational_graph(
    conn: sqlite3.Connection,
    warehouse: str = "ALL",
    process_filter: str = "ALL",
    only_critical: bool = False,
    only_frozen: bool = False,
    delay_days: int = 0,
    corrosivity_index: float | None = None,
    service_level_target: float = 0.95,
    max_skus: int = 36,
) -> dict[str, Any]:
    """Construye el grafo multicapa completo para visualización y simulaciones."""
    t0 = time.perf_counter()
    ensure_graph_seeded(conn)
    ds = get_active_dataset(conn)
    currency = ds.get("currency", "COP") if ds else "COP"
    latest_env = _get_latest_env(conn)
    eff_corr = (
        float(corrosivity_index)
        if corrosivity_index is not None
        else float(latest_env.get("indice_corrosividad_calculado") or 0.35)
    )

    machines = [dict(r) for r in conn.execute("SELECT * FROM assets_machines").fetchall()]
    deps = [dict(r) for r in conn.execute("SELECT * FROM asset_dependencies").fetchall()]
    tax_map = {
        r["sku_id"]: dict(r)
        for r in conn.execute("SELECT * FROM part_taxonomy_catalog").fetchall()
    }
    links = [dict(r) for r in conn.execute("SELECT * FROM part_asset_links").fetchall()]
    suppliers = [dict(r) for r in conn.execute("SELECT * FROM local_suppliers_mamonal").fetchall()]
    materials = list_materials(conn, warehouse=warehouse if warehouse != "ALL" else None)

    machines_by_id = {m["asset_id"]: m for m in machines}
    links_by_sku: dict[str, list[dict[str, Any]]] = {}
    for lk in links:
        links_by_sku.setdefault(lk["sku_id"], []).append(lk)

    # Calcular IRC/RAO para todos los materiales filtrados
    enriched_skus: list[dict[str, Any]] = []
    for m in materials:
        sku = m["material_id"]
        tax = tax_map.get(sku) or {
            "sku_id": sku,
            "categoria_funcional": "Potencia Eléctrica y Auxiliares",
            "subcategoria": m.get("categoria", "General"),
            "funcion_fisica": "Componente de soporte operativo.",
            "modo_falla_principal": "Desgaste operativo.",
            "importancia_flujo": "AUXILIAR",
            "origen_abastecimiento": "NO_PROPIETARIO_LOCALIZABLE",
            "etiqueta_transicion_energetica": "ESTANDAR",
            "exposicion_c5m": "MEDIA",
            "local_sourcing_score": 0.72,
        }
        linked_maqs = [
            machines_by_id[lk["asset_id"]]
            for lk in links_by_sku.get(sku, [])
            if lk["asset_id"] in machines_by_id
        ]
        if process_filter != "ALL":
            if not any(mq["unidad_proceso"] == process_filter for mq in linked_maqs):
                continue
        metrics = _compute_sku_irc_and_metrics(
            m,
            tax,
            linked_maqs,
            suppliers,
            corrosivity=eff_corr,
            delay_days=delay_days,
            service_level_target=service_level_target,
        )
        if only_critical and metrics["irc_score"] < 65 and m.get("status") != "critical":
            continue
        if only_frozen and not metrics["es_capital_congelado"]:
            continue
        enriched_skus.append({"material": m, "taxonomy": tax, "metrics": metrics, "machines": linked_maqs})

    # Ordenar por IRC y prioridad operativa para mostrar el subgrafo más informativo sin saturar
    enriched_skus.sort(
        key=lambda x: (
            -x["metrics"]["irc_score"],
            -x["metrics"]["rao_asimetria"],
        )
    )
    shown_skus = enriched_skus[: max(6, min(60, max_skus))]

    duplicates = _detect_duplicates_nlp([x["material"] for x in shown_skus])

    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []
    seen_nodes: set[str] = set()

    def _add_node(node: dict[str, Any]) -> None:
        if node["id"] not in seen_nodes:
            seen_nodes.add(node["id"])
            nodes.append(node)

    # Capa 1: Procesos
    for proc in PROCESS_DEFINITIONS:
        if process_filter != "ALL" and proc["process_id"] != process_filter:
            continue
        _add_node(
            {
                "id": proc["process_id"],
                "layer": "PROCESO",
                "label": proc["tag"],
                "title": proc["name"],
                "status_color": "#22C55E",
                "operational_state": "OPERATIVO",
                "irc_score": 0.0,
                "costo_parada_hora_cop": proc["costo_parada_hora_cop"],
                "consumo_kw": proc["consumo_kw"],
                "factor_transicion_energetica": proc["factor_transicion_energetica"],
                "details": proc,
            }
        )

    # Capa 2: Máquinas
    sku_scores_by_machine: dict[str, list[float]] = {}
    for item in enriched_skus:
        for mq in item["machines"]:
            sku_scores_by_machine.setdefault(mq["asset_id"], []).append(item["metrics"]["irc_score"])

    for mq in machines:
        if process_filter != "ALL" and mq["unidad_proceso"] != process_filter:
            continue
        scores = sku_scores_by_machine.get(mq["asset_id"], [25.0])
        mq_irc = round(0.65 * max(scores) + 0.35 * (sum(scores) / max(1, len(scores))), 1)
        mtbf_adj = mq["mtbf_nominal_horas"] / (
            1.0 + 1.8 * eff_corr + 0.35 * max(0.0, mq["factor_sobrecarga"] - 1.0)
        )
        color = "#EF4444" if mq_irc >= 85 else ("#F97316" if mq_irc >= 65 else ("#EAB308" if mq_irc >= 40 else "#22C55E"))
        _add_node(
            {
                "id": mq["asset_id"],
                "layer": "MAQUINA",
                "label": mq["tag_equipo"],
                "title": mq["nombre_equipo"],
                "status_color": color,
                "operational_state": "OPERATIVO",
                "irc_score": mq_irc,
                "costo_parada_hora_cop": mq["costo_parada_hora_cop"],
                "consumo_kw": mq["consumo_kw"],
                "factor_transicion_energetica": mq["factor_transicion_energetica"],
                "details": {
                    **mq,
                    "mtbf_ajustado_horas": round(mtbf_adj, 0),
                    "linked_skus_count": len(scores),
                },
            }
        )

    # Aristas Máquina <-> Máquina / Proceso
    for dep in deps:
        src = dep["origen_id"]
        dst = dep["destino_id"]
        if src in seen_nodes and dst in seen_nodes:
            edges.append(
                {
                    "id": f"DEP_{dep['dep_id']}",
                    "source": src,
                    "target": dst,
                    "type": dep["tipo_enlace"],
                    "label": dep["tipo_enlace"].replace("_", " "),
                    "degradation_pct": dep["factor_degradacion_pct"],
                }
            )

    # Capas 3, 4 y 5: Categorías Funcionales, SKUs y Bodegas/Proveedores
    used_categories: dict[str, dict[str, Any]] = {}
    used_warehouses: set[str] = set()
    used_suppliers: dict[str, dict[str, Any]] = {}
    sup_by_id = {s["supplier_id"]: s for s in suppliers}

    for item in shown_skus:
        m = item["material"]
        tax = item["taxonomy"]
        met = item["metrics"]
        cat_name = tax["categoria_funcional"]
        cat_id = "CAT_" + re.sub(r"[^A-Z0-9]+", "_", cat_name.upper()).strip("_")

        if cat_id not in used_categories:
            used_categories[cat_id] = {
                "id": cat_id,
                "name": cat_name,
                "count": 0,
                "max_irc": 0.0,
            }
        used_categories[cat_id]["count"] += 1
        used_categories[cat_id]["max_irc"] = max(used_categories[cat_id]["max_irc"], met["irc_score"])

        sku_node_id = f"SKU_{m['material_id']}"
        irc = met["irc_score"]
        color = "#EF4444" if irc >= 85 else ("#F97316" if irc >= 65 else ("#EAB308" if irc >= 40 else "#22C55E"))
        _add_node(
            {
                "id": sku_node_id,
                "layer": "SKU",
                "label": m["material_id"],
                "title": m["nombre"],
                "category_id": cat_id,
                "category_name": cat_name,
                "status_color": color,
                "operational_state": "OPERATIVO",
                "frozen_halo": met["es_capital_congelado"],
                "irc_score": irc,
                "rao_asimetria": met["rao_asimetria"],
                "costo_parada_hora_cop": met["lucro_cesante_hora_cop"],
                "details": {
                    "material": m,
                    "taxonomy": tax,
                    "metrics": met,
                },
            }
        )

        # Arista Categoría -> SKU y SKU -> Máquina
        edges.append(
            {
                "id": f"CAT_{cat_id}_{sku_node_id}",
                "source": cat_id,
                "target": sku_node_id,
                "type": "PERTENECE_A",
                "label": cat_name,
            }
        )
        for mq in item["machines"]:
            edges.append(
                {
                    "id": f"INS_{sku_node_id}_{mq['asset_id']}",
                    "source": sku_node_id,
                    "target": mq["asset_id"],
                    "type": "INSTALADO_EN",
                    "label": tax["importancia_flujo"],
                }
            )

        # Capa 5: Bodega interna + Proveedor local Mamonal sugerido si aplica
        wh_name = m["bodega"] or "REFICAR_CTG"
        wh_id = "BOD_" + re.sub(r"[^A-Z0-9]+", "_", wh_name.upper()).strip("_")
        used_warehouses.add(wh_id)
        _add_node(
            {
                "id": wh_id,
                "layer": "ABASTECIMIENTO",
                "label": wh_name,
                "title": f"Bodega Interna · {wh_name}",
                "status_color": "#0EA5E9",
                "operational_state": "OPERATIVO",
                "irc_score": 15.0,
                "details": {"tipo": "BODEGA_INTERNA", "bodega": wh_name},
            }
        )
        edges.append(
            {
                "id": f"SUM_{wh_id}_{sku_node_id}",
                "source": wh_id,
                "target": sku_node_id,
                "type": "SUMINISTRA_A",
                "label": f"LT {met['sim_lt_dias']}d",
            }
        )
        if met["can_local_sourcing"] and met["local_supplier_id"] in sup_by_id:
            sup = sup_by_id[met["local_supplier_id"]]
            used_suppliers[sup["supplier_id"]] = sup
            edges.append(
                {
                    "id": f"LOC_{sup['supplier_id']}_{sku_node_id}",
                    "source": sup["supplier_id"],
                    "target": sku_node_id,
                    "type": "SUSTITUTO_LOCAL",
                    "label": f"Mamonal {sup['lead_time_local_dias']}d",
                }
            )

    for cat_id, cat_info in used_categories.items():
        c_irc = cat_info["max_irc"]
        c_col = "#EF4444" if c_irc >= 85 else ("#F97316" if c_irc >= 65 else ("#EAB308" if c_irc >= 40 else "#22C55E"))
        _add_node(
            {
                "id": cat_id,
                "layer": "CATEGORIA",
                "label": cat_info["name"],
                "title": f"{cat_info['name']} ({cat_info['count']} repuestos)",
                "status_color": c_col,
                "operational_state": "OPERATIVO",
                "irc_score": round(c_irc, 1),
                "details": cat_info,
            }
        )

    for sup_id, sup in used_suppliers.items():
        _add_node(
            {
                "id": sup_id,
                "layer": "ABASTECIMIENTO",
                "label": sup["nombre_proveedor"],
                "title": f"Proveedor Local {sup['zona']} · LT {sup['lead_time_local_dias']}d",
                "status_color": "#10B981",
                "operational_state": "OPERATIVO",
                "irc_score": 10.0,
                "details": {**sup, "tipo": "PROVEEDOR_LOCAL_MAMONAL"},
            }
        )

    for dup in duplicates:
        s_id = f"SKU_{dup['source_sku']}"
        t_id = f"SKU_{dup['target_sku']}"
        if s_id in seen_nodes and t_id in seen_nodes:
            edges.append(
                {
                    "id": f"DUP_{s_id}_{t_id}",
                    "source": s_id,
                    "target": t_id,
                    "type": "DUPLICADO_DE",
                    "label": f"Sim {int(dup['score_similitud'] * 100)}%",
                }
            )

    total_frozen_cap = sum(x["metrics"]["capital_congelado_cop"] for x in enriched_skus)
    frozen_count = sum(1 for x in enriched_skus if x["metrics"]["es_capital_congelado"])
    crit_irc_count = sum(1 for x in enriched_skus if x["metrics"]["irc_score"] >= 65)
    local_candidates = sum(1 for x in enriched_skus if x["metrics"]["can_local_sourcing"])
    dup_savings = sum(d["ahorro_deduplicacion_cop"] for d in duplicates)

    # Actualizar puntuaciones agregadas en sku_analytics_results si existen columnas o devolver KPIs
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return {
        "currency": currency,
        "compute_ms": elapsed_ms,
        "environment": {
            **latest_env,
            "corrosivity_used": round(eff_corr, 3),
            "electricity_tariff_cop_kwh": ELECTRICITY_TARIFF_COP_KWH,
        },
        "summary": {
            "total_nodes": len(nodes),
            "total_edges": len(edges),
            "evaluated_skus": len(enriched_skus),
            "shown_skus": len(shown_skus),
            "critical_irc_skus": crit_irc_count,
            "frozen_capital_skus": frozen_count,
            "frozen_capital_cop": round(total_frozen_cap, 2),
            "local_sourcing_candidates": local_candidates,
            "duplicate_pairs": len(duplicates),
            "duplicate_savings_cop": round(dup_savings, 2),
            "max_irc": max((x["metrics"]["irc_score"] for x in enriched_skus), default=0.0),
        },
        "nodes": nodes,
        "edges": edges,
        "top_skus": [
            {
                "material_id": x["material"]["material_id"],
                "nombre": x["material"]["nombre"],
                "bodega": x["material"]["bodega"],
                "ubicacion": x["material"]["ubicacion"],
                "categoria_funcional": x["taxonomy"]["categoria_funcional"],
                "stock_actual": x["material"]["stock_actual"],
                "costo_unitario": x["material"]["costo_unitario"],
                "machines": [mq["tag_equipo"] for mq in x["machines"]],
                **x["metrics"],
            }
            for x in enriched_skus[:25]
        ],
        "duplicates": duplicates,
        "processes": PROCESS_DEFINITIONS,
        "local_suppliers_count": len(suppliers),
    }


def run_graph_what_if(
    conn: sqlite3.Connection,
    delay_days: int = 0,
    budget_cap: float | None = None,
    corrosivity_index: float | None = None,
    service_level_target: float = 0.95,
    warehouse: str = "ALL",
    process_filter: str = "ALL",
) -> dict[str, Any]:
    """Simulador What-If (< 50 ms) con mochila Knapsack, retrasos aduaneros y severidad C5-M."""
    t0 = time.perf_counter()
    ensure_graph_seeded(conn)
    latest_env = _get_latest_env(conn)
    base_corr = float(latest_env.get("indice_corrosividad_calculado") or 0.35)
    sim_corr = float(corrosivity_index) if corrosivity_index is not None else base_corr

    machines = {r["asset_id"]: dict(r) for r in conn.execute("SELECT * FROM assets_machines").fetchall()}
    tax_map = {r["sku_id"]: dict(r) for r in conn.execute("SELECT * FROM part_taxonomy_catalog").fetchall()}
    links = [dict(r) for r in conn.execute("SELECT * FROM part_asset_links").fetchall()]
    suppliers = [dict(r) for r in conn.execute("SELECT * FROM local_suppliers_mamonal").fetchall()]
    mats = list_materials(conn, warehouse=warehouse if warehouse != "ALL" else None)

    links_by_sku: dict[str, list[dict[str, Any]]] = {}
    for lk in links:
        links_by_sku.setdefault(lk["sku_id"], []).append(lk)

    items: list[dict[str, Any]] = []
    base_crit = 0
    sim_crit = 0
    base_cap_req = 0.0
    sim_cap_req = 0.0
    base_risk_cop = 0.0
    sim_risk_cop = 0.0
    processes_base_risk: set[str] = set()
    processes_sim_risk: set[str] = set()
    lt_sum = 0.0

    for m in mats:
        sku = m["material_id"]
        tax = tax_map.get(sku) or {"categoria_funcional": "Potencia Eléctrica y Auxiliares", "local_sourcing_score": 0.7}
        linked_maqs = [machines[lk["asset_id"]] for lk in links_by_sku.get(sku, []) if lk["asset_id"] in machines]
        if process_filter != "ALL" and not any(mq["unidad_proceso"] == process_filter for mq in linked_maqs):
            continue

        base_m = _compute_sku_irc_and_metrics(
            m, tax, linked_maqs, suppliers, corrosivity=base_corr, delay_days=0, service_level_target=0.95
        )
        sim_m = _compute_sku_irc_and_metrics(
            m, tax, linked_maqs, suppliers, corrosivity=sim_corr, delay_days=delay_days, service_level_target=service_level_target
        )

        unit_cost = float(m.get("costo_unitario") or 0.0)
        base_cost = base_m["sim_order_qty"] * unit_cost
        sim_cost = sim_m["sim_order_qty"] * unit_cost
        base_cap_req += base_cost
        sim_cap_req += sim_cost

        b_risk = base_m["p_quiebre"] * base_m["lucro_cesante_hora_cop"] * 24.0
        s_risk = sim_m["p_quiebre"] * sim_m["lucro_cesante_hora_cop"] * 24.0
        base_risk_cop += b_risk
        sim_risk_cop += s_risk
        lt_sum += sim_m["sim_lt_dias"]

        if base_m["irc_score"] >= 65:
            base_crit += 1
            for mq in linked_maqs:
                processes_base_risk.add(mq["unidad_proceso"])
        if sim_m["irc_score"] >= 65:
            sim_crit += 1
            for mq in linked_maqs:
                processes_sim_risk.add(mq["unidad_proceso"])

        if sim_m["sim_order_qty"] > 0 or sim_m["irc_score"] >= 40:
            net_cost = sim_cost
            channel = "COMPRA_DIRECTA"
            if sim_m["es_capital_congelado"] or (m.get("planta_alterna_excedente") or "").strip():
                net_cost = sim_cost * 0.12
                channel = "STO_INTERBODEGA"
            elif sim_m["can_local_sourcing"]:
                net_cost = sim_cost * 0.85
                channel = "LOCAL_MAMONAL"

            items.append(
                {
                    "material_id": sku,
                    "nombre": m["nombre"],
                    "bodega": m["bodega"],
                    "irc_base": base_m["irc_score"],
                    "irc_sim": sim_m["irc_score"],
                    "rao_asimetria": sim_m["rao_asimetria"],
                    "sim_order_qty": sim_m["sim_order_qty"],
                    "gross_cost_cop": round(sim_cost, 2),
                    "net_cost_cop": round(net_cost, 2),
                    "avoided_risk_cop": round(s_risk, 2),
                    "ratio_eficiencia": round(s_risk / max(1.0, net_cost), 3),
                    "channel": channel,
                    "local_supplier_name": sim_m["local_supplier_name"],
                    "sto_sugerido": sim_m["sto_sugerido"],
                    "machines": [mq["tag_equipo"] for mq in linked_maqs],
                    "processes": list({mq["unidad_proceso"] for mq in linked_maqs}),
                }
            )

    # Optimización mochila (Knapsack greedy por ratio ΔRiesgo / Costo Neto)
    sto_or_local = [it for it in items if it["channel"] in ("STO_INTERBODEGA", "LOCAL_MAMONAL")]
    buy_pool = [it for it in items if it["channel"] == "COMPRA_DIRECTA"]
    buy_pool.sort(key=lambda it: (-it["ratio_eficiencia"], -it["irc_sim"]))
    sto_or_local.sort(key=lambda it: (-it["irc_sim"], -it["avoided_risk_cop"]))

    prioritize_buy: list[dict[str, Any]] = []
    postpone_items: list[dict[str, Any]] = []
    budget_used = 0.0
    residual_risk_cop = 0.0
    uncovered_processes: set[str] = set()

    # Primero contabilizar las soluciones STO/Mamonal en presupuesto si hay tope
    remaining_budget = float(budget_cap) if budget_cap is not None else float("inf")
    resolved_alt: list[dict[str, Any]] = []
    for it in sto_or_local:
        if it["net_cost_cop"] <= remaining_budget:
            remaining_budget -= it["net_cost_cop"]
            budget_used += it["net_cost_cop"]
            resolved_alt.append(it)
        else:
            postpone_items.append(it)
            residual_risk_cop += it["avoided_risk_cop"]
            uncovered_processes.update(it["processes"])

    for it in buy_pool:
        if it["net_cost_cop"] <= remaining_budget:
            remaining_budget -= it["net_cost_cop"]
            budget_used += it["net_cost_cop"]
            prioritize_buy.append(it)
        else:
            postpone_items.append(it)
            residual_risk_cop += it["avoided_risk_cop"]
            uncovered_processes.update(it["processes"])

    count_eval = max(1, len(mats))
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return {
        "compute_ms": elapsed_ms,
        "params": {
            "delay_days": delay_days,
            "budget_cap": budget_cap,
            "corrosivity_index": round(sim_corr, 3),
            "service_level_target": service_level_target,
        },
        "deltas": {
            "base_critical_skus": base_crit,
            "sim_critical_skus": sim_crit,
            "delta_critical_skus": sim_crit - base_crit,
            "base_capital_cop": round(base_cap_req, 2),
            "sim_capital_cop": round(sim_cap_req, 2),
            "delta_capital_cop": round(sim_cap_req - base_cap_req, 2),
            "base_risk_cop": round(base_risk_cop, 2),
            "sim_risk_cop": round(sim_risk_cop, 2),
            "delta_risk_cop": round(sim_risk_cop - base_risk_cop, 2),
            "base_processes_at_risk": len(processes_base_risk),
            "sim_processes_at_risk": len(processes_sim_risk),
            "delta_processes_at_risk": len(processes_sim_risk) - len(processes_base_risk),
            "avg_lead_time_dias": round(lt_sum / count_eval, 1),
            "budget_used_cop": round(budget_used, 2),
            "residual_uncovered_risk_cop": round(residual_risk_cop, 2),
            "uncovered_processes": sorted(uncovered_processes),
        },
        "prioritize_buy": prioritize_buy[:12],
        "resolve_via_sto_or_local": resolved_alt[:12],
        "postpone_items": postpone_items[:12],
    }


def simulate_cascade_failure(
    conn: sqlite3.Connection,
    node_id: str,
    delay_days: int = 0,
    corrosivity_index: float | None = None,
) -> dict[str, Any]:
    """Propagación BFS/DFS en cascada al simular falla de una pieza (SKU) o máquina."""
    t0 = time.perf_counter()
    ensure_graph_seeded(conn)
    latest_env = _get_latest_env(conn)
    eff_corr = (
        float(corrosivity_index)
        if corrosivity_index is not None
        else float(latest_env.get("indice_corrosividad_calculado") or 0.35)
    )

    clean_id = (node_id or "").strip()
    machines = {r["asset_id"]: dict(r) for r in conn.execute("SELECT * FROM assets_machines").fetchall()}
    processes = {p["process_id"]: p for p in PROCESS_DEFINITIONS}
    deps = [dict(r) for r in conn.execute("SELECT * FROM asset_dependencies").fetchall()]
    links = [dict(r) for r in conn.execute("SELECT * FROM part_asset_links").fetchall()]
    tax_map = {r["sku_id"]: dict(r) for r in conn.execute("SELECT * FROM part_taxonomy_catalog").fetchall()}
    suppliers = [dict(r) for r in conn.execute("SELECT * FROM local_suppliers_mamonal").fetchall()]
    mats = {m["material_id"]: m for m in list_materials(conn)}

    node_states: dict[str, str] = {}
    node_colors: dict[str, str] = {}
    domino_steps: list[dict[str, str]] = []
    highlighted_edges: list[str] = []

    adj: dict[str, list[dict[str, Any]]] = {}
    for dep in deps:
        adj.setdefault(dep["origen_id"], []).append(dep)

    queue: deque[tuple[str, str]] = deque()
    origin_label = clean_id
    sku_focus: dict[str, Any] | None = None
    sku_metrics: dict[str, Any] | None = None

    raw_sku = clean_id[4:] if clean_id.startswith("SKU_") else clean_id
    if raw_sku in mats:
        sku_focus = mats[raw_sku]
        sku_node = f"SKU_{raw_sku}"
        node_states[sku_node] = "FALLA"
        node_colors[sku_node] = "#EF4444"
        origin_label = f"{raw_sku} ({sku_focus['nombre']})"
        sku_links = [lk for lk in links if lk["sku_id"] == raw_sku and lk["asset_id"] in machines]
        linked_maqs = [machines[lk["asset_id"]] for lk in sku_links]
        sku_metrics = _compute_sku_irc_and_metrics(
            sku_focus,
            tax_map.get(raw_sku) or {},
            linked_maqs,
            suppliers,
            corrosivity=eff_corr,
            delay_days=delay_days,
        )
        for lk in sku_links:
            a_id = lk["asset_id"]
            mq = machines[a_id]
            state = "EN_PAUSA" if lk["detiene_equipo"] else "DEGRADADO"
            node_states[a_id] = state
            node_colors[a_id] = "#F97316" if state == "EN_PAUSA" else "#EAB308"
            highlighted_edges.append(f"INS_{sku_node}_{a_id}")
            domino_steps.append(
                {
                    "step": len(domino_steps) + 1,
                    "from": raw_sku,
                    "to": mq["tag_equipo"],
                    "link_type": "BLOQUEANTE" if lk["detiene_equipo"] else "DEGRADACION",
                    "impact": f"Quiebre de {raw_sku} deja {mq['nombre_equipo']} en estado {state}.",
                }
            )
            queue.append((a_id, state))
    elif clean_id in machines:
        mq = machines[clean_id]
        node_states[clean_id] = "FALLA"
        node_colors[clean_id] = "#EF4444"
        origin_label = f"{mq['tag_equipo']} ({mq['nombre_equipo']})"
        queue.append((clean_id, "EN_PAUSA"))
    else:
        raise LookupError(f"Nodo '{node_id}' no encontrado en el grafo de KRONOS.")

    # BFS de propagación sobre dependencias de máquinas y procesos
    visited_edges: set[int] = set()
    while queue:
        curr_id, curr_state = queue.popleft()
        for dep in adj.get(curr_id, []):
            if dep["dep_id"] in visited_edges:
                continue
            visited_edges.add(dep["dep_id"])
            dst = dep["destino_id"]
            ltype = dep["tipo_enlace"]

            if ltype == "SERIE_BLOQUEANTE" and curr_state in ("FALLA", "EN_PAUSA"):
                next_state = "EN_PAUSA"
            elif ltype == "REDUNDANTE_N1":
                # Si otra bomba/respaldo ya falló o está en pausa, colapsa a EN_PAUSA; si hay respaldo sano, DEGRADADO
                prev_dst_state = node_states.get(dst)
                next_state = "EN_PAUSA" if prev_dst_state == "DEGRADADO" else "DEGRADADO"
            else:
                next_state = "DEGRADADO"

            # Escalar solo si el nuevo estado es más severo
            rank = {"OPERATIVO": 0, "DEGRADADO": 1, "EN_PAUSA": 2, "FALLA": 3}
            if rank.get(next_state, 0) >= rank.get(node_states.get(dst, "OPERATIVO"), 0):
                node_states[dst] = next_state
                node_colors[dst] = "#F97316" if next_state == "EN_PAUSA" else "#EAB308"
                highlighted_edges.append(f"DEP_{dep['dep_id']}")
                dst_name = (
                    processes[dst]["name"] if dst in processes else machines.get(dst, {}).get("nombre_equipo", dst)
                )
                domino_steps.append(
                    {
                        "step": len(domino_steps) + 1,
                        "from": curr_id.replace("MAQ_", ""),
                        "to": dst_name,
                        "link_type": ltype,
                        "impact": f"{dep['descripcion_flujo']} -> estado {next_state}.",
                    }
                )
                if dst in machines:
                    queue.append((dst, next_state))

    # Calcular pérdidas horarias, por minuto y sobrecosto energético ($857 COP/kWh)
    stopped_procs = [pid for pid, p in processes.items() if node_states.get(pid) == "EN_PAUSA"]
    degraded_procs = [pid for pid, p in processes.items() if node_states.get(pid) == "DEGRADADO"]
    paused_machines = [aid for aid in machines if node_states.get(aid) in ("FALLA", "EN_PAUSA")]
    degraded_machines = [aid for aid in machines if node_states.get(aid) == "DEGRADADO"]

    downtime_hour_cop = 0.0
    energy_surcharge_hour_cop = 0.0
    for pid in stopped_procs:
        downtime_hour_cop += processes[pid]["costo_parada_hora_cop"]
    for pid in degraded_procs:
        downtime_hour_cop += processes[pid]["costo_parada_hora_cop"] * 0.25
        energy_surcharge_hour_cop += processes[pid]["consumo_kw"] * 0.18 * ELECTRICITY_TARIFF_COP_KWH
    for aid in degraded_machines:
        energy_surcharge_hour_cop += machines[aid]["consumo_kw"] * 0.15 * ELECTRICITY_TARIFF_COP_KWH

    total_loss_hour = downtime_hour_cop + energy_surcharge_hour_cop
    total_loss_minute = total_loss_hour / 60.0

    # Comparación de horizonte de reposición: Importar vs STO vs Local Mamonal
    import_days = (sku_metrics["sim_lt_dias"] if sku_metrics else 60)
    sto_days = 3
    local_days = (sku_metrics["local_lead_time_dias"] if sku_metrics and sku_metrics["local_lead_time_dias"] else 10)
    import_loss = total_loss_hour * 24.0 * import_days
    sto_loss = total_loss_hour * 24.0 * sto_days
    local_loss = total_loss_hour * 24.0 * local_days

    preventive_text = (
        f"Intervenir antes del quiebre protege {len(stopped_procs) + len(degraded_procs)} unidad(es) de proceso "
        f"y evita perder ${total_loss_hour:,.0f} COP/hora (${import_loss:,.0f} COP si se espera importación de {import_days}d)."
    )
    recommended_action = (
        f"Ejecutar traslado STO interna (3 días, ahorra ${import_loss - sto_loss:,.0f} COP)"
        if (sku_metrics and sku_metrics["es_capital_congelado"])
        else (
            f"Activar proveedor certificado Mamonal ({sku_metrics['local_supplier_name']}, {local_days}d)"
            if (sku_metrics and sku_metrics["can_local_sourcing"] and sku_metrics["local_supplier_name"])
            else "Priorizar compra urgente y adelantar orden PM02 con confirmación del planeador."
        )
    )

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return {
        "compute_ms": elapsed_ms,
        "origin_node_id": clean_id,
        "origin_label": origin_label,
        "node_states": node_states,
        "node_colors": node_colors,
        "highlighted_edges": highlighted_edges,
        "domino_steps": domino_steps,
        "processes_stopped_count": len(stopped_procs),
        "processes_degraded_count": len(degraded_procs),
        "total_processes": len(PROCESS_DEFINITIONS),
        "blocked_tasks_count": len(paused_machines) * 2 + len(degraded_machines),
        "loss_per_hour_cop": round(total_loss_hour, 2),
        "loss_per_minute_cop": round(total_loss_minute, 2),
        "energy_surcharge_hour_cop": round(energy_surcharge_hour_cop, 2),
        "horizon_comparison": {
            "import_days": import_days,
            "import_loss_cop": round(import_loss, 2),
            "sto_days": sto_days,
            "sto_loss_cop": round(sto_loss, 2),
            "local_days": local_days,
            "local_loss_cop": round(local_loss, 2),
            "savings_local_vs_import_cop": round(max(0.0, import_loss - local_loss), 2),
            "savings_sto_vs_import_cop": round(max(0.0, import_loss - sto_loss), 2),
        },
        "preventive_purpose": preventive_text,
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
    ensure_graph_seeded(conn)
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
    ensure_graph_seeded(conn)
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
                "sim_id": int(r["id"]),
                "fecha_simulacion": str(r["fecha_simulacion"]),
                "tipo_escenario": str(r["tipo_escenario"]),
                "params": params if isinstance(params, dict) else {},
                "result_summary": res_summary if isinstance(res_summary, dict) else {},
                "responsible_user": str(r["usuario_responsable"]),
                "human_decision": str(r["decision_humana"]),
            }
        )
    return out
