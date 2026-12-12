# Plan: Grafo de Correlación entre Materiales y Remoción de Estimaciones

1. **Esquema y API Backend (`db.py`, `schemas.py`, `main.py`):**
   - Agregar tabla `material_correlations` en `init_db()`.
   - Agregar esquemas Pydantic `MaterialCorrelationCreateRequest`, actualizar `GraphWhatIfRequest` / `GraphFailureRequest` manteniendo compatibilidad retroactiva en campos opcionales.
   - Exponer `POST /api/graph/correlations` y `DELETE /api/graph/correlations/{corr_id}` protegidos para `admin`, además de actualizar `/api/graph`, `/api/graph/what-if` y `/api/graph/simulate-failure`.
2. **Motor de Correlaciones (`backend/app/services/impact_graph.py`):**
   - Implementar `_classify_assembly_role` y `ensure_material_correlations_seeded` (reglas montaje/equipo + preservación de enlaces manuales).
   - Implementar `build_operational_graph` orientado a `SKU <-> SKU` (con soporte de `focus_sku` para vista ego-network de un material y vista global), sin `frozen_capital_cop`, `rao_asimetria` ni `ahorro_deduplicacion_cop`.
   - Implementar `run_graph_what_if` como simulador de montaje/retardo operativo (kits completos vs bloqueados y faltantes en unidades) y `simulate_cascade_failure` como propagación BFS de materiales bloqueados.
3. **Limpieza en Asistente IA (`backend/app/services/assistant.py`):**
   - Remover menciones a `Riesgo parada evitado`, `Capital inmovilizado`, `ahorro 22%` y `Valor inventario` en respuestas conversacionales; reemplazar por unidades, días de cobertura y métricas operativas.
   - Añadir intención de consulta de materiales correlacionados (`correlacion`, `depende`, `tornillo`, `montaje`, `kit`).
4. **Frontend (`types.ts`, `api.ts`, `ImpactGraphView.tsx`, `OrdersScenariosView.tsx`, `AdminHomeView.tsx`, `styles.css`):**
   - Actualizar tipos y cliente API para nodos/aristas de correlación y CRUD de correlaciones.
   - Rediseñar `ImpactGraphView.tsx`: Mapa de Correlaciones (selector/buscador de material foco, vista centrada o general, inspector con dependencias directas, formulario `+ Vincular material` y `Simular indisponibilidad`), Simulador de Montaje (cantidad a montar + retraso proveedor, sin montos), Depuración MDM (sin ahorros estimados).
   - Limpiar `OrdersScenariosView.tsx` (solo `Pre-órdenes` conserva `Costo estimado`; `Escenarios` muestra datos operativos).
5. **Verificación:**
   - Actualizar `backend/tests/test_api.py` para validar correlaciones automáticas/manuales, simulación sin precios y pre-órdenes con costo.
   - Correr `pytest`, `tsc --noEmit` y `vite build`.
