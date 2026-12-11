# Plan de Implementación — Repuestos a Tiempo (Ecopetrol S.A.)

> **Objetivo:** Construir la solución full-stack responsive (FastAPI + SQLite + React/TypeScript/Vite) para el Reto 3 (*Repuestos a tiempo*, Ecopetrol S.A.), conectando operación en piso de bodega (cámara QR + chequeo de impacto) con el motor de pronóstico de demanda (ADI/CV², Croston-SBA, TSB, Holt-Winters, backtesting vs promedio móvil) y optimización por criticidad (ABC × VED, $SS$, $ROP$, EOQ, sobrestock, *What-If*, asistente IA y exportación SAP).

**Spec de referencia:** [2026-12-10-repuestos-a-tiempo-ecopetrol-design.md](../specs/2026-12-10-repuestos-a-tiempo-ecopetrol-design.md)

## Pasos de Implementación

- [ ] **Paso 1:** Preparar entorno Python 3.12 (`.venv`) y `backend/requirements.txt`.
- [ ] **Paso 2:** Crear generador y dataset demostrativo realista (`data/generate_demo_dataset.py` + CSV/XLSX).
- [ ] **Paso 3:** Implementar motor de pronóstico (`backend/app/services/forecasting.py`) y `backend/tests/test_forecasting.py`.
- [ ] **Paso 4:** Implementar motor de optimización ABC×VED (`backend/app/services/optimizer.py`) y `backend/tests/test_optimizer.py`.
- [ ] **Paso 5:** Implementar cargador flexible CSV/Excel (`backend/app/services/data_loader.py`) y `backend/tests/test_data_loader.py`.
- [ ] **Paso 6:** Implementar persistencia SQLite (`db.py`), asistente IA (`assistant.py`), exportador SAP (`exporter.py`), API FastAPI (`main.py`, `schemas.py`) y `backend/tests/test_api.py`.
- [ ] **Paso 7:** Construir frontend React + TypeScript + Vite (`frontend/`) conectado al backend y compilar producción (`frontend/dist/`).
- [ ] **Paso 8:** Crear `start.ps1`, `README.md`, actualizar `AGENTS.md` y ejecutar verificación integral (pytest, tsc, build, HTTP smoke check).
