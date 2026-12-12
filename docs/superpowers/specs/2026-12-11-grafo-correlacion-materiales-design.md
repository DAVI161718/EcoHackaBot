# Diseño: Grafo de Correlación entre Materiales y Remoción de Estimaciones Monetarias

## Objetivo
1. Rediseñar **Grafo & Simulador** (`impact_graph.py` + `ImpactGraphView.tsx`) para representar **correlaciones y co-dependencias físicas entre materiales** (ej.: al montar una tubería o válvula, qué tornillos/pernos, juntas, sellos o actuadores dependen de ese montaje y si hay stock completo).
2. Eliminar todas las estimaciones de precios aproximados a perderse (`Capital congelado`, `Lucro cesante`, `Riesgo evitado`, `Riesgo residual`, `Ahorro estimado`, `Asimetría RAO`) fuera de **Pre-Órdenes** (`OrdersScenariosView.tsx` → pestaña `Pre-órdenes` y exportación SAP).

## Arquitectura Elegida (Híbrida)
- **Base de datos (`backend/app/db.py`):** Nueva tabla `material_correlations` (`corr_id`, `source_sku`, `target_sku`, `relation_type`, `required_qty`, `note`, `is_manual`, `created_at`).
- **Motor de correlaciones (`backend/app/services/impact_graph.py`):**
  - Seeding determinista por familia física de montaje (`TUBERIA_CONDUCCION`, `VALVULA`, `BOMBA`, `MOTOR_ROTATIVO`, `FIJACION`, `SELLO_JUNTA`, `RODAMIENTO_ACOPLE`, `ACTUADOR`, `INSTRUMENTO_CONTROL`, `FILTRO_CONSUMIBLE`) y equipo compartido (`tag_equipo`).
  - CRUD manual (`POST /api/graph/correlations`, `DELETE /api/graph/correlations/{corr_id}`) para que el administrador vincule o desvincule materiales libremente.
  - Simulador de montaje/indisponibilidad (`POST /api/graph/what-if`, `POST /api/graph/simulate-failure`) estrictamente operativo: unidades necesarias, faltantes por kit, materiales bloqueados y cobertura en días, sin montos estimados de pérdida ni presupuestos.
- **Limpieza de estimaciones fuera de Pre-Órdenes:**
  - `ImpactGraphView.tsx`: sin montos monetarios en mapa, inspector, simulador ni depuración MDM.
  - `OrdersScenariosView.tsx`: pestaña `Pre-órdenes` conserva `Costo estimado` y descargas SAP; pestaña `Escenarios` muestra métricas operativas sin dinero.
  - `backend/app/services/assistant.py`: respuestas conversacionales de bodega y sobrestock reportan cantidades, cobertura y estado operativo (sin capital inmovilizado ni riesgo de parada en dinero), más soporte para consultas sobre materiales correlacionados.
