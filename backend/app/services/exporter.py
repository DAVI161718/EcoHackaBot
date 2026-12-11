"""Exportador de pre-órdenes de compra SAP en CSV (UTF-8 BOM) y Excel multi-hoja."""
from __future__ import annotations

import csv
import io
from typing import Any

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill


def export_purchase_orders_csv(
    materials: list[dict[str, Any]],
    only_recommended: bool = True,
    currency: str = "COP",
) -> bytes:
    rows = [m for m in materials if (m["order_qty"] > 0 if only_recommended else True)]
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Material_ID_SAP",
            "Nombre_Repuesto",
            "Bodega",
            "Ubicacion_Fisica",
            "Matriz_ABC_XYZ_VED",
            "Estado_Operativo",
            "Stock_Actual",
            "Stock_En_Transito",
            "Stock_Seguridad",
            "Metodo_SS",
            "Punto_Reorden_ROP",
            "Lead_Time_Dias",
            "Cantidad_Sugerida_Pedir",
            "Unidad",
            "Fecha_Limite_Pedido",
            f"Costo_Unitario_{currency}",
            f"Valor_PreOrden_{currency}",
            f"Riesgo_Parada_Evitado_{currency}",
            "Vulnerabilidad_ERP",
            f"Ahorro_Anual_Bodega_22pct_{currency}",
            "Modelo_Pronostico",
            "Indice_Riesgo",
            "Justificacion_IA",
        ]
    )
    for m in rows:
        writer.writerow(
            [
                m["material_id"],
                m["nombre"],
                m["bodega"],
                m["ubicacion"],
                m["matrix_label"],
                m["status_label"],
                m["stock_actual"],
                m.get("stock_transito", 0),
                m["safety_stock"],
                m.get("safety_stock_method", ""),
                m["rop"],
                m["lead_time_dias"],
                m["order_qty"],
                m["unidad_medida"],
                m["deadline_label"],
                round(m["costo_unitario"], 2),
                round(m["estimated_order_cost"], 2),
                round(m.get("expected_downtime_risk_avoided", 0.0), 2),
                m.get("static_erp_vulnerability", "ALINEADO"),
                round(m.get("annual_holding_cost_saved", 0.0), 2),
                m["model_used"],
                m["risk_index"],
                m["reason"],
            ]
        )
    return buf.getvalue().encode("utf-8-sig")


def _style_header(ws: openpyxl.worksheet.worksheet.Worksheet) -> None:
    fill = PatternFill(start_color="00422D", end_color="00422D", fill_type="solid")
    font = Font(color="FFFFFF", bold=True, size=10)
    for cell in ws[1]:
        cell.fill = fill
        cell.font = font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    ws.row_dimensions[1].height = 26


def _autosize(ws: openpyxl.worksheet.worksheet.Worksheet) -> None:
    for col in ws.columns:
        max_len = 10
        col_letter = col[0].column_letter
        for cell in col:
            val_len = len(str(cell.value or ""))
            if val_len > max_len:
                max_len = val_len
        ws.column_dimensions[col_letter].width = min(max_len + 4, 46)


def export_purchase_orders_xlsx(
    materials: list[dict[str, Any]],
    only_recommended: bool = True,
    currency: str = "COP",
) -> bytes:
    wb = openpyxl.Workbook()

    # Hoja 1: Pre-Órdenes SAP
    ws_orders = wb.active
    ws_orders.title = "Pre-Ordenes_SAP"
    ws_orders.append(
        [
            "SKU / Material",
            "Nombre Repuesto",
            "Bodega",
            "Ubicación Física",
            "Matriz ABC-XYZ×VED",
            "Estado",
            "Stock Físico",
            "Stock en Tránsito",
            "Stock Seguro",
            "Método SS",
            "ROP",
            "Lead Time (d)",
            "Cantidad a Pedir",
            "Fecha Límite",
            f"Valor Pre-Orden ({currency})",
            f"Riesgo Parada Evitado ({currency})",
            "Vulnerabilidad ERP",
            "Justificación IA",
        ]
    )
    order_rows = [m for m in materials if (m["order_qty"] > 0 if only_recommended else True)]
    for m in order_rows:
        ws_orders.append(
            [
                m["material_id"],
                m["nombre"],
                m["bodega"],
                m["ubicacion"],
                m["matrix_label"],
                m["status_label"],
                m["stock_actual"],
                m.get("stock_transito", 0),
                m["safety_stock"],
                m.get("safety_stock_method", ""),
                m["rop"],
                m["lead_time_dias"],
                m["order_qty"],
                m["deadline_label"],
                round(m["estimated_order_cost"], 2),
                round(m.get("expected_downtime_risk_avoided", 0.0), 2),
                m.get("static_erp_vulnerability", "ALINEADO"),
                m["reason"],
            ]
        )
    _style_header(ws_orders)
    _autosize(ws_orders)

    # Hoja 2: Sobrestock Liberable
    ws_over = wb.create_sheet("Sobrestock_Liberable")
    ws_over.append(
        [
            "SKU / Material",
            "Nombre Repuesto",
            "Bodega",
            "Ubicación",
            "Stock Actual",
            "Máximo Óptimo",
            "Exceso (uds)",
            "Días sin Consumo",
            f"Capital Inmovilizado ({currency})",
            f"Ahorro Anual Bodega 22% ({currency})",
            "Acción Recomendada",
        ]
    )
    over_rows = sorted(
        [m for m in materials if m["status"] == "overstock"],
        key=lambda x: x["immobilized_capital"],
        reverse=True,
    )
    for m in over_rows:
        ws_over.append(
            [
                m["material_id"],
                m["nombre"],
                m["bodega"],
                m["ubicacion"],
                m["stock_actual"],
                m["max_optimal_stock"],
                m["excess_units"],
                m["days_since_last_consumption"],
                round(m["immobilized_capital"], 2),
                round(m.get("annual_holding_cost_saved", m["immobilized_capital"] * 0.22), 2),
                "Bloquear reposición automática y evaluar redistribución",
            ]
        )
    _style_header(ws_over)
    _autosize(ws_over)

    # Hoja 3: Backtesting IA
    ws_bt = wb.create_sheet("Backtesting_IA")
    ws_bt.append(
        [
            "SKU / Material",
            "Nombre Repuesto",
            "Patrón ADI/CV²",
            "ADI",
            "CV²",
            "Modelo Seleccionado",
            "MAE Modelo IA",
            "MAE Promedio Móvil",
            "Precisión IA (%)",
            "Precisión Promedio Móvil (%)",
            "ROP ERP Estático",
            "ROP Motor MRO",
            "Diagnóstico ERP",
        ]
    )
    for m in materials:
        ws_bt.append(
            [
                m["material_id"],
                m["nombre"],
                m["pattern"],
                m["adi"],
                m["cv2"],
                m["model_used"],
                m["backtest_mae"],
                m["sma_mae"],
                m["accuracy_pct"],
                m["sma_accuracy_pct"],
                m.get("static_erp_rop", 0),
                m["rop"],
                m.get("static_erp_vulnerability", "ALINEADO"),
            ]
        )
    _style_header(ws_bt)
    _autosize(ws_bt)

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()
