"""Pruebas unitarias para la ingesta flexible de CSV y Excel de Ecopetrol."""
from __future__ import annotations

import io

import pandas as pd

from app.services.data_loader import (
    deterministic_location,
    inspect_uploaded_files,
    parse_and_build_dataset,
)


def test_csv_semicolon_spanish_columns_and_fallback_location():
    cat_csv = (
        "codigo_material;descripcion;familia;existencia;plazo_entrega;valor_unitario;nivel_criticidad;almacen\n"
        "BOM-100;Bomba Centrífuga API;Bombas;2;30;$14.200.000;Alta;Refinería Cartagena\n"
        "EMP-200;Empaque 4 Pulgadas;Empaquetaduras;50;7;$250.000;Baja;Refinería Cartagena\n"
    ).encode("latin-1")

    cons_csv = (
        "codigo_material;fecha;cantidad\n"
        "BOM-100;2026-01-10;1\n"
        "BOM-100;2026-02-10;0\n"
        "BOM-100;2026-03-10;2\n"
        "EMP-200;2026-01-10;4\n"
    ).encode("utf-8")

    insp = inspect_uploaded_files(cat_csv, "catalogo.csv", cons_csv, "consumos.csv")
    assert insp["suggested_mapping"]["material_id"] == "codigo_material"
    assert insp["suggested_mapping"]["costo_unitario"] == "valor_unitario"

    materials, series_map, warnings = parse_and_build_dataset(
        cat_csv, "catalogo.csv", cons_csv, "consumos.csv"
    )
    assert len(materials) == 2
    assert materials[0]["material_id"] == "BOM-100"
    assert materials[0]["costo_unitario"] == 14200000.0
    assert materials[0]["ubicacion"] == deterministic_location("Bombas", "BOM-100")[0]
    assert series_map["BOM-100"] == [1.0, 0.0, 2.0]
    assert series_map["EMP-200"] == [4.0, 0.0, 0.0]
    assert len(warnings) >= 1


def test_excel_multisheet_english_headers():
    df_cat = pd.DataFrame(
        [
            {
                "SKU": "VAL-900",
                "Name": "Gate Valve 6 in",
                "Category": "Valves",
                "Stock": 4,
                "Lead_Time": 25,
                "Unit_Cost": "8,500,000",
                "Criticality": "Vital",
                "Warehouse": "Barrancabermeja",
                "Location": "PAS-B · FIL-03 · EST-01",
            }
        ]
    )
    df_cons = pd.DataFrame(
        [
            {"SKU": "VAL-900", "Date": "2026-01-15", "Qty": 1},
            {"SKU": "VAL-900", "Date": "2026-02-15", "Qty": 2},
            {"SKU": "VAL-900", "Date": "2026-03-15", "Qty": 1},
        ]
    )
    buf = io.BytesIO()
    with pd.ExcelWriter(buf, engine="openpyxl") as writer:
        df_cat.to_excel(writer, sheet_name="Catalogo", index=False)
        df_cons.to_excel(writer, sheet_name="Consumos", index=False)

    insp = inspect_uploaded_files(buf.getvalue(), "ecopetrol.xlsx")
    assert insp["detected_mode"] == "excel_multi_sheet"
    assert insp["sheets"] == ["Catalogo", "Consumos"]

    materials, series_map, _ = parse_and_build_dataset(buf.getvalue(), "ecopetrol.xlsx")
    assert len(materials) == 1
    assert materials[0]["ubicacion"] == "PAS-B · FIL-03 · EST-01"
    assert materials[0]["aisle"] == "B"
    assert materials[0]["row_num"] == 3
    assert series_map["VAL-900"] == [1.0, 2.0, 1.0]


def test_kronos_mro_wide_and_transactional_csvs():
    from pathlib import Path

    kronos_data = Path(r"C:\Users\juand\Desktop\Nueva carpeta\repuestos-a-tiempo\data")
    cat_path = kronos_data / "ecopetrol_catalogo_mro_demo.csv"
    tx_path = kronos_data / "ecopetrol_transaccional_sap_demo.csv"
    assert cat_path.exists()
    assert tx_path.exists()

    insp_cat = inspect_uploaded_files(cat_path.read_bytes(), cat_path.name)
    assert insp_cat["detected_mode"] == "wide_columns"
    assert insp_cat["detected_currency"] == "USD"

    mats_cat, series_cat, _ = parse_and_build_dataset(cat_path.read_bytes(), cat_path.name)
    assert len(mats_cat) >= 14
    first_sku = mats_cat[0]
    assert first_sku["currency"] == "USD"
    assert len(series_cat[first_sku["material_id"]]) == 12
    # Verificar orden numérico mes_1..mes_12 (en ECP-SEL-1001 mes_1=0, mes_3=2, mes_10=2, mes_12=0)
    assert series_cat["ECP-SEL-1001"] == [0.0, 0.0, 2.0, 0.0, 0.0, 0.0, 3.0, 0.0, 0.0, 2.0, 0.0, 0.0]

    insp_tx = inspect_uploaded_files(tx_path.read_bytes(), tx_path.name)
    assert insp_tx["detected_mode"] == "transactional"
    assert insp_tx["detected_currency"] == "USD"

    mats_tx, series_tx, _ = parse_and_build_dataset(tx_path.read_bytes(), tx_path.name)
    assert len(mats_tx) == 4
    assert len(series_tx["SAP-8801"]) == 12
    assert series_tx["SAP-8801"][2] == 2.0
    assert series_tx["SAP-8801"][6] == 3.0
    assert series_tx["SAP-8801"][9] == 2.0


def test_official_ecopetrol_hackathon_workbook():
    from pathlib import Path

    official = Path(r"C:\Users\juand\Desktop\Hackaton\data\Hackathon_Datos_Reto_de_Bodegas.xlsx")
    assert official.exists()

    raw = official.read_bytes()
    insp = inspect_uploaded_files(raw, official.name)
    assert insp["detected_mode"] == "ecopetrol_official_workbook"
    assert "Parametros" in insp["sheets"]

    mats, series_map, warnings = parse_and_build_dataset(raw, official.name)
    assert len(mats) == 100
    assert len(series_map["MAT-001"]) == 60
    assert mats[0]["on_time_delivery_pct"] == 30.6
    assert mats[0]["pending_plans_count"] == 27
    assert sum(1 for m in mats if m["tipo_codigo"] == "Nuevo") == 10
    assert sum(1 for m in mats if m["ecopetrol_class"] in ("D", "E")) == 30
    assert any("100 SKUs" in w for w in warnings)
