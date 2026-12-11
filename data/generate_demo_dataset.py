"""Generador determinístico del dataset demostrativo realista para Ecopetrol S.A."""
from __future__ import annotations

import json
import random
from pathlib import Path
from typing import Any

import pandas as pd

SEED = 42
MONTHS = [f"2025-{m:02d}" for m in range(1, 13)] + [f"2026-{m:02d}" for m in range(1, 13)]


def _catalog_items() -> list[dict[str, Any]]:
    return [
        # --- Refinería Cartagena · B-02 (12 SKUs) ---
        {
            "material_id": "VAL-CR-408",
            "nombre": 'Válvula Globo 4" ANSI 600',
            "categoria": "Válvulas de Proceso",
            "unidad_medida": "UND",
            "bodega": "Refinería Cartagena · B-02",
            "ubicacion": "PAS-C · FIL-04 · EST-02",
            "especificaciones": "Material: Acero Inox 316L | Presión: 600 PSI · Brida RF | Peso: 42.5 kg | Norma: API 623",
            "stock_actual": 3,
            "stock_transito": 0,
            "lead_time_dias": 35,
            "costo_unitario": 14200000,
            "costo_parada_dia": 380000000,
            "criticidad": "Vital",
            "area_operativa": "Unidad Cracking",
            "tag_equipo": "XV-2104A Cracking U-100",
            "planta_alterna_excedente": "Barrancabermeja · B-01",
            "pattern_type": "intermittent_high",
        },
        {
            "material_id": "SEL-MK-912",
            "nombre": "Sello Mecánico Doble Bomba P-14",
            "categoria": "Sellos Mecánicos",
            "unidad_medida": "JGO",
            "bodega": "Refinería Cartagena · B-02",
            "ubicacion": "PAS-B · FIL-02 · EST-01",
            "especificaciones": "Cara rotativa: Carburo de Silicio | Elastómero: Viton Alta Temp | Eje: 75 mm API 682 | Presión: 42 bar",
            "stock_actual": 1,
            "stock_transito": 1,
            "lead_time_dias": 42,
            "costo_unitario": 21800000,
            "costo_parada_dia": 460000000,
            "criticidad": "Vital",
            "area_operativa": "Bombas Carga Crudo",
            "tag_equipo": "P-14A Bomba Carga Crudo",
            "planta_alterna_excedente": "",
            "pattern_type": "intermittent_med",
        },
        {
            "material_id": "ROD-SKF-631",
            "nombre": "Rodamiento Axial Bomba Centrífuga",
            "categoria": "Rodamientos",
            "unidad_medida": "UND",
            "bodega": "Refinería Cartagena · B-02",
            "ubicacion": "PAS-D · FIL-05 · EST-03",
            "especificaciones": "Serie: 7318 BECBM | Jaula: Latón Mecanizado | RPM Máx: 3.600 RPM | Lubricación: Aceite ISO VG 68",
            "stock_actual": 4,
            "stock_transito": 0,
            "lead_time_dias": 22,
            "costo_unitario": 3900000,
            "costo_parada_dia": 195000000,
            "criticidad": "Vital",
            "area_operativa": "Torre Destilación",
            "tag_equipo": "K-301 Compresor Torre",
            "planta_alterna_excedente": "Oleoducto Central · B-04",
            "pattern_type": "lumpy",
        },
        {
            "material_id": "SEN-PT-204",
            "nombre": "Transmisor Presión Diferencial HART",
            "categoria": "Instrumentación",
            "unidad_medida": "UND",
            "bodega": "Refinería Cartagena · B-02",
            "ubicacion": "PAS-E · FIL-01 · EST-06",
            "especificaciones": "Rango: 0 - 400 bar | Protocolo: 4-20 mA / HART | Certificación: ATEX Ex ia | Precisión: ±0.04%",
            "stock_actual": 5,
            "stock_transito": 2,
            "lead_time_dias": 18,
            "costo_unitario": 6400000,
            "costo_parada_dia": 85000000,
            "criticidad": "Esencial",
            "area_operativa": "Instrumentación",
            "tag_equipo": "PDT-1108 Torre U-200",
            "planta_alterna_excedente": "",
            "pattern_type": "regular_med",
        },
        {
            "material_id": "ACT-NEU-05",
            "nombre": "Actuador Neumático Doble Efecto",
            "categoria": "Automatización",
            "unidad_medida": "UND",
            "bodega": "Refinería Cartagena · B-02",
            "ubicacion": "PAS-F · FIL-03 · EST-01",
            "especificaciones": "Torque: 450 Nm @ 6 bar | Montaje: ISO 5211 F10 | Cuerpo: Aluminio Anodizado | Temp: -20 a 90 °C",
            "stock_actual": 9,
            "stock_transito": 0,
            "lead_time_dias": 14,
            "costo_unitario": 2800000,
            "costo_parada_dia": 48000000,
            "criticidad": "Esencial",
            "area_operativa": "Patio Tanques",
            "tag_equipo": "XV-4402 Patio Tanques",
            "planta_alterna_excedente": "",
            "pattern_type": "regular_low",
        },
        {
            "material_id": "FIL-HY-112",
            "nombre": "Filtro Hidráulico Alta Presión 10µm",
            "categoria": "Filtración",
            "unidad_medida": "UND",
            "bodega": "Refinería Cartagena · B-02",
            "ubicacion": "PAS-A · FIL-01 · EST-05",
            "especificaciones": "Micraje: 10 µm Beta 200 | Elemento: Fibra de Vidrio | Caudal: 120 L/min | Colapso: 210 bar",
            "stock_actual": 140,
            "stock_transito": 0,
            "lead_time_dias": 10,
            "costo_unitario": 600000,
            "costo_parada_dia": 6000000,
            "criticidad": "Deseable",
            "area_operativa": "Lubricación General",
            "tag_equipo": "LUB-09 Unidad Auxiliar",
            "planta_alterna_excedente": "Barrancabermeja · B-01",
            "pattern_type": "dead_stock_recent",
        },
        {
            "material_id": "EMP-ES-209",
            "nombre": 'Empaque Espirometálico 6" Grafitado',
            "categoria": "Empaquetaduras",
            "unidad_medida": "UND",
            "bodega": "Refinería Cartagena · B-02",
            "ubicacion": "PAS-B · FIL-02 · EST-04",
            "especificaciones": "Diámetro: 6 in ANSI 300 | Aro interno: SS316 | Relleno: Grafito Flexible | Norma: ASME B16.20",
            "stock_actual": 210,
            "stock_transito": 0,
            "lead_time_dias": 12,
            "costo_unitario": 250000,
            "costo_parada_dia": 12000000,
            "criticidad": "Deseable",
            "area_operativa": "Líneas Auxiliares",
            "tag_equipo": "E-501A/B Intercambiadores",
            "planta_alterna_excedente": "Oleoducto Central · B-04",
            "pattern_type": "intermittent_low",
        },
        {
            "material_id": "TOR-A193-88",
            "nombre": 'Espárrago ASTM A193 B7 1-1/8"',
            "categoria": "Tornillería Especial",
            "unidad_medida": "UND",
            "bodega": "Refinería Cartagena · B-02",
            "ubicacion": "PAS-A · FIL-06 · EST-04",
            "especificaciones": "Grado: ASTM A193 B7 | Tuercas: 2H incluidas | Longitud: 220 mm | Recubrimiento: PTFE Fluoropolímero",
            "stock_actual": 680,
            "stock_transito": 0,
            "lead_time_dias": 7,
            "costo_unitario": 54000,
            "costo_parada_dia": 8000000,
            "criticidad": "Deseable",
            "area_operativa": "Paradas de Planta",
            "tag_equipo": "Bridas Alta Presión",
            "planta_alterna_excedente": "",
            "pattern_type": "erratic_med",
        },
        {
            "material_id": "BMB-DOS-310",
            "nombre": "Kit Diafragma Bomba Dosificadora Química",
            "categoria": "Bombas",
            "unidad_medida": "KIT",
            "bodega": "Refinería Cartagena · B-02",
            "ubicacion": "PAS-C · FIL-01 · EST-03",
            "especificaciones": "Material: PTFE Multicapa | Presión máx: 25 bar | Caudal nominal: 85 L/h | Incluye válvulas bola",
            "stock_actual": 2,
            "stock_transito": 0,
            "lead_time_dias": 28,
            "costo_unitario": 7800000,
            "costo_parada_dia": 210000000,
            "criticidad": "Vital",
            "area_operativa": "Tratamiento Químico",
            "tag_equipo": "P-930 Dosificadora Química",
            "planta_alterna_excedente": "Barrancabermeja · B-01",
            "pattern_type": "intermittent_med",
        },
        {
            "material_id": "REL-PRO-770",
            "nombre": "Relé de Protección Diferencial 13.8 kV",
            "categoria": "Eléctricos",
            "unidad_medida": "UND",
            "bodega": "Refinería Cartagena · B-02",
            "ubicacion": "PAS-E · FIL-04 · EST-02",
            "especificaciones": "Tensión aux: 110-250 VDC | Protocolo: IEC 61850 | Entradas: 8 binarias | Montaje: Rack 19 in",
            "stock_actual": 2,
            "stock_transito": 0,
            "lead_time_dias": 45,
            "costo_unitario": 18500000,
            "costo_parada_dia": 390000000,
            "criticidad": "Vital",
            "area_operativa": "Subestación Principal",
            "tag_equipo": "SUB-01 Barra 13.8 kV",
            "planta_alterna_excedente": "",
            "pattern_type": "lumpy",
        },
        {
            "material_id": "TER-TK-105",
            "nombre": "Termopar Tipo K Multipunto Horno H-201",
            "categoria": "Instrumentación",
            "unidad_medida": "UND",
            "bodega": "Refinería Cartagena · B-02",
            "ubicacion": "PAS-E · FIL-02 · EST-05",
            "especificaciones": "Rango: 0 - 1.150 °C | Termopozo: Inconel 600 | Puntos: 6 sensores | Longitud: 4.2 m",
            "stock_actual": 7,
            "stock_transito": 2,
            "lead_time_dias": 25,
            "costo_unitario": 4900000,
            "costo_parada_dia": 95000000,
            "criticidad": "Esencial",
            "area_operativa": "Hornos de Proceso",
            "tag_equipo": "H-201 Horno Viscorreducción",
            "planta_alterna_excedente": "",
            "pattern_type": "regular_low",
        },
        {
            "material_id": "ACO-FLE-502",
            "nombre": "Acople Flexible Láminas Inox Compresor C-02",
            "categoria": "Transmisión Mecánica",
            "unidad_medida": "UND",
            "bodega": "Refinería Cartagena · B-02",
            "ubicacion": "PAS-D · FIL-03 · EST-02",
            "especificaciones": "Norma: API 671 | Torque nominal: 12.5 kNm | Balanceo: ISO G2.5 | Diámetro eje: 110 mm",
            "stock_actual": 4,
            "stock_transito": 0,
            "lead_time_dias": 30,
            "costo_unitario": 11600000,
            "costo_parada_dia": 140000000,
            "criticidad": "Esencial",
            "area_operativa": "Compresión Gas",
            "tag_equipo": "C-02 Compresor Gas Húmedo",
            "planta_alterna_excedente": "",
            "pattern_type": "intermittent_low",
        },
        # --- Barrancabermeja · B-01 (6 SKUs) ---
        {
            "material_id": "VAL-SEG-801",
            "nombre": 'Válvula Alivio Seguridad 3"x4" Resorte',
            "categoria": "Válvulas de Proceso",
            "unidad_medida": "UND",
            "bodega": "Barrancabermeja · B-01",
            "ubicacion": "PAS-A · FIL-02 · EST-01",
            "especificaciones": "Set Pressure: 285 PSI | Cuerpo: Acero Carbono WCB | Orificio: J | Norma: ASME Sec VIII",
            "stock_actual": 2,
            "stock_transito": 0,
            "lead_time_dias": 38,
            "costo_unitario": 16400000,
            "costo_parada_dia": 310000000,
            "criticidad": "Vital",
            "area_operativa": "Unidad UOP II",
            "tag_equipo": "PSV-801 Unidad UOP II",
            "planta_alterna_excedente": "Refinería Cartagena · B-02",
            "pattern_type": "intermittent_med",
        },
        {
            "material_id": "IMP-BMB-415",
            "nombre": "Impulsor Cerrado Aleación Duplex Bomba P-08",
            "categoria": "Bombas",
            "unidad_medida": "UND",
            "bodega": "Barrancabermeja · B-01",
            "ubicacion": "PAS-C · FIL-05 · EST-04",
            "especificaciones": "Aleación: CD4MCuN Duplex | Diámetro: 340 mm | Balanceo: Dinámico G6.3 | Servicio: Hidrocarburo ácido",
            "stock_actual": 2,
            "stock_transito": 0,
            "lead_time_dias": 50,
            "costo_unitario": 27500000,
            "costo_parada_dia": 420000000,
            "criticidad": "Vital",
            "area_operativa": "Hidrotratamiento",
            "tag_equipo": "P-08B Bomba Carga HDT",
            "planta_alterna_excedente": "",
            "pattern_type": "lumpy",
        },
        {
            "material_id": "PLC-MOD-118",
            "nombre": "Módulo Entradas Analógicas SIL-3 SIS",
            "categoria": "Automatización",
            "unidad_medida": "UND",
            "bodega": "Barrancabermeja · B-01",
            "ubicacion": "PAS-E · FIL-01 · EST-02",
            "especificaciones": "Canales: 16 AI 4-20mA | Certificación: TÜV SIL-3 | Redundancia: Dual | Aislamiento: Galvánico 1.5 kV",
            "stock_actual": 5,
            "stock_transito": 1,
            "lead_time_dias": 21,
            "costo_unitario": 9200000,
            "costo_parada_dia": 280000000,
            "criticidad": "Vital",
            "area_operativa": "Sistema Instrumentado Seguridad",
            "tag_equipo": "SIS-09 Seguridad Alquilación",
            "planta_alterna_excedente": "",
            "pattern_type": "regular_low",
        },
        {
            "material_id": "COR-TRA-090",
            "nombre": "Juego Correas Trapeciales Aeroenfriador 5V",
            "categoria": "Transmisión Mecánica",
            "unidad_medida": "JGO",
            "bodega": "Barrancabermeja · B-01",
            "ubicacion": "PAS-B · FIL-03 · EST-06",
            "especificaciones": "Perfil: 5VX1400 | Set emparejado: 4 bandas | Antiestática: ISO 1813 | Temp máx: 95 °C",
            "stock_actual": 14,
            "stock_transito": 0,
            "lead_time_dias": 10,
            "costo_unitario": 1450000,
            "costo_parada_dia": 45000000,
            "criticidad": "Esencial",
            "area_operativa": "Aeroenfriadores",
            "tag_equipo": "FN-410 Aeroenfriador Crudo",
            "planta_alterna_excedente": "",
            "pattern_type": "regular_med",
        },
        {
            "material_id": "MAN-CAR-305",
            "nombre": "Manguera Hidráulica 4 Mallas Acero 25m",
            "categoria": "Hidráulica",
            "unidad_medida": "ROL",
            "bodega": "Barrancabermeja · B-01",
            "ubicacion": "PAS-F · FIL-04 · EST-03",
            "especificaciones": "Norma: SAE 100R13 | Diámetro: 1 in | Presión trabajo: 345 bar | Conexiones: JIC prensadas",
            "stock_actual": 32,
            "stock_transito": 0,
            "lead_time_dias": 8,
            "costo_unitario": 1950000,
            "costo_parada_dia": 7500000,
            "criticidad": "Deseable",
            "area_operativa": "Mantenimiento Talleres",
            "tag_equipo": "TALLER-MNT Auxiliar",
            "planta_alterna_excedente": "Refinería Cartagena · B-02",
            "pattern_type": "dead_stock_recent",
        },
        {
            "material_id": "CAB-INS-220",
            "nombre": "Cable Instrumentación Apantallado 2x16 AWG",
            "categoria": "Eléctricos",
            "unidad_medida": "ROL",
            "bodega": "Barrancabermeja · B-01",
            "ubicacion": "PAS-F · FIL-01 · EST-05",
            "especificaciones": "Longitud: 500 m | Aislamiento: XLPE/LSZH | Armadura: Trenza acero | Retardante llama IEC 60332-3",
            "stock_actual": 8,
            "stock_transito": 4,
            "lead_time_dias": 15,
            "costo_unitario": 3400000,
            "costo_parada_dia": 36000000,
            "criticidad": "Esencial",
            "area_operativa": "Campo e Instrumentación",
            "tag_equipo": "Lazos Campo Norte",
            "planta_alterna_excedente": "",
            "pattern_type": "erratic_med",
        },
        # --- Oleoducto Central · B-04 (6 SKUs) ---
        {
            "material_id": "ACT-MOT-610",
            "nombre": "Actuador Eléctrico Multivuelta Válvula Troncal",
            "categoria": "Automatización",
            "unidad_medida": "UND",
            "bodega": "Oleoducto Central · B-04",
            "ubicacion": "PAS-C · FIL-02 · EST-01",
            "especificaciones": "Alimentación: 440 VAC 3F | Protección: IP68 / Ex d IIB T4 | Torque: 1.800 Nm | Bus: Modbus RTU",
            "stock_actual": 1,
            "stock_transito": 0,
            "lead_time_dias": 40,
            "costo_unitario": 32000000,
            "costo_parada_dia": 520000000,
            "criticidad": "Vital",
            "area_operativa": "Estación Bombeo Vasconia",
            "tag_equipo": "MOV-610 Troncal Vasconia",
            "planta_alterna_excedente": "Barrancabermeja · B-01",
            "pattern_type": "intermittent_low",
        },
        {
            "material_id": "MED-COR-142",
            "nombre": 'Sensor Flujo Másico Coriolis 3"',
            "categoria": "Instrumentación",
            "unidad_medida": "UND",
            "bodega": "Oleoducto Central · B-04",
            "ubicacion": "PAS-E · FIL-03 · EST-02",
            "especificaciones": "Exactitud: ±0.10% líquido | Material tubo: SS316L | Brida: ANSI 300 RF | Salida: Pulsos + HART",
            "stock_actual": 2,
            "stock_transito": 0,
            "lead_time_dias": 32,
            "costo_unitario": 24500000,
            "costo_parada_dia": 340000000,
            "criticidad": "Vital",
            "area_operativa": "Medición Transferencia Custodia",
            "tag_equipo": "FE-142 Patín Medición",
            "planta_alterna_excedente": "",
            "pattern_type": "intermittent_med",
        },
        {
            "material_id": "PIG-COP-075",
            "nombre": 'Copas Poliuretano Raspador (PIG) 24"',
            "categoria": "Integridad Ductos",
            "unidad_medida": "JGO",
            "bodega": "Oleoducto Central · B-04",
            "ubicacion": "PAS-A · FIL-04 · EST-01",
            "especificaciones": "Diámetro ducto: 24 in | Dureza: 85 Shore A | Resistencia: Crudo pesado + aromáticos | Juego x 4 copas",
            "stock_actual": 6,
            "stock_transito": 2,
            "lead_time_dias": 16,
            "costo_unitario": 4200000,
            "costo_parada_dia": 78000000,
            "criticidad": "Esencial",
            "area_operativa": "Limpieza e Integridad",
            "tag_equipo": "TRAMPA-PIG-24",
            "planta_alterna_excedente": "",
            "pattern_type": "regular_med",
        },
        {
            "material_id": "KIT-RET-390",
            "nombre": "Kit Retenes Bomba Booster Multietapa",
            "categoria": "Sellos Mecánicos",
            "unidad_medida": "KIT",
            "bodega": "Oleoducto Central · B-04",
            "ubicacion": "PAS-B · FIL-01 · EST-03",
            "especificaciones": "Incluye: Anillos desgaste, O-rings FKM, bujes grafito | Temperatura: 140 °C | Presión: 90 bar",
            "stock_actual": 4,
            "stock_transito": 0,
            "lead_time_dias": 20,
            "costo_unitario": 5100000,
            "costo_parada_dia": 92000000,
            "criticidad": "Esencial",
            "area_operativa": "Estación Bombeo",
            "tag_equipo": "P-390 Booster Principal",
            "planta_alterna_excedente": "",
            "pattern_type": "erratic_med",
        },
        {
            "material_id": "ANO-SAC-510",
            "nombre": "Ánodo Sacrificio Magnesio Protección Catódica",
            "categoria": "Integridad Ductos",
            "unidad_medida": "UND",
            "bodega": "Oleoducto Central · B-04",
            "ubicacion": "PAS-D · FIL-06 · EST-05",
            "especificaciones": "Peso neto: 14.5 kg | Aleación: AZ63 High Potential | Backfill: Bentonita/Yeso | Cable: 3m #10 AWG",
            "stock_actual": 95,
            "stock_transito": 0,
            "lead_time_dias": 12,
            "costo_unitario": 480000,
            "costo_parada_dia": 5000000,
            "criticidad": "Deseable",
            "area_operativa": "Corrosión Externa",
            "tag_equipo": "LECHO-ANODICO-04",
            "planta_alterna_excedente": "Refinería Cartagena · B-02",
            "pattern_type": "dead_stock_recent",
        },
        {
            "material_id": "TRA-COR-288",
            "nombre": "Transformador de Corriente 1000/5A MT",
            "categoria": "Eléctricos",
            "unidad_medida": "UND",
            "bodega": "Oleoducto Central · B-04",
            "ubicacion": "PAS-F · FIL-02 · EST-04",
            "especificaciones": "Clase: 0.5S / 5P20 | Tensión máx: 24 kV | Resina epóxica interior | Frecuencia: 60 Hz",
            "stock_actual": 7,
            "stock_transito": 0,
            "lead_time_dias": 19,
            "costo_unitario": 3100000,
            "costo_parada_dia": 65000000,
            "criticidad": "Esencial",
            "area_operativa": "Subestación Estación",
            "tag_equipo": "CT-288 Celda 13.8 kV",
            "planta_alterna_excedente": "",
            "pattern_type": "regular_low",
        },
    ]


def _generate_series(pattern_type: str, rng: random.Random) -> list[int]:
    series: list[int] = []
    for idx in range(len(MONTHS)):
        if pattern_type == "regular_med":
            seasonal = 1 if (idx % 6 == 0) else 0
            val = max(1, round(2.1 + seasonal + rng.choice([-1, 0, 0, 1])))
        elif pattern_type == "regular_low":
            val = rng.choices([0, 1, 2], weights=[0.18, 0.58, 0.24])[0]
        elif pattern_type == "erratic_med":
            val = rng.choices([1, 2, 3, 6, 9, 12], weights=[0.25, 0.25, 0.20, 0.14, 0.10, 0.06])[0]
        elif pattern_type == "intermittent_high":
            val = 0 if rng.random() < 0.45 else rng.choices([1, 2, 3], weights=[0.35, 0.45, 0.20])[0]
        elif pattern_type == "intermittent_med":
            val = 0 if rng.random() < 0.58 else rng.choices([1, 2], weights=[0.65, 0.35])[0]
        elif pattern_type == "intermittent_low":
            val = 0 if rng.random() < 0.65 else rng.choices([1, 2], weights=[0.75, 0.25])[0]
        elif pattern_type == "lumpy":
            val = 0 if rng.random() < 0.62 else rng.choices([1, 3, 5], weights=[0.45, 0.35, 0.20])[0]
        elif pattern_type == "dead_stock_recent":
            # Sin consumo durante los últimos 8 meses (>= 210 días sin giro)
            if idx >= len(MONTHS) - 8:
                val = 0
            else:
                val = rng.choices([0, 1, 2], weights=[0.55, 0.35, 0.10])[0]
        else:
            val = 1
        series.append(int(val))

    # Asegurar que las series regulares o intermitentes activas no queden todas en cero
    if pattern_type != "dead_stock_recent" and sum(series[-6:]) == 0:
        series[-2] = 1
        series[-1] = 2
    if pattern_type == "intermittent_high":
        # Garantizar demanda consistente para que VAL-CR-408 sea crítico claro
        series[-6:] = [2, 0, 2, 1, 2, 1]
    return series


def build_demo_data() -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    rng = random.Random(SEED)
    items = _catalog_items()
    catalog_rows: list[dict[str, Any]] = []
    consumption_rows: list[dict[str, Any]] = []

    for item in items:
        series = _generate_series(item["pattern_type"], rng)
        catalog_rows.append({k: v for k, v in item.items() if k != "pattern_type"})
        for month, qty in zip(MONTHS, series):
            consumption_rows.append(
                {
                    "material_id": item["material_id"],
                    "fecha": f"{month}-15",
                    "cantidad_consumida": qty,
                    "bodega": item["bodega"],
                }
            )
    return catalog_rows, consumption_rows


def generate_files(out_dir: Path | None = None) -> dict[str, str]:
    target_dir = out_dir or Path(__file__).resolve().parent
    target_dir.mkdir(parents=True, exist_ok=True)
    catalog_rows, consumption_rows = build_demo_data()

    df_cat = pd.DataFrame(catalog_rows)
    df_cons = pd.DataFrame(consumption_rows)

    cat_csv = target_dir / "demo_ecopetrol_catalogo.csv"
    cons_csv = target_dir / "demo_ecopetrol_consumos.csv"
    xlsx_path = target_dir / "demo_ecopetrol_repuestos.xlsx"

    df_cat.to_csv(cat_csv, index=False, encoding="utf-8-sig")
    df_cons.to_csv(cons_csv, index=False, encoding="utf-8-sig")

    with pd.ExcelWriter(xlsx_path, engine="openpyxl") as writer:
        df_cat.to_excel(writer, sheet_name="Catalogo", index=False)
        df_cons.to_excel(writer, sheet_name="Consumos", index=False)

    summary = {
        "catalogo_csv": str(cat_csv),
        "consumos_csv": str(cons_csv),
        "excel": str(xlsx_path),
        "skus": str(len(df_cat)),
        "registros_consumo": str(len(df_cons)),
    }
    return summary


if __name__ == "__main__":
    info = generate_files()
    print(json.dumps(info, indent=2, ensure_ascii=False))
