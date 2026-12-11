# Repuestos a Tiempo — Inventarios Inteligentes (Ecopetrol S.A.)

Solución full-stack para el **Reto 3 · Startup Week (Cartagena)**: anticipación de demanda intermitente/regular, priorización operativa **ABC × VED**, optimización dinámica de inventario ($SS$, $ROP$, $EOQ$), control de sobrestock y operación en piso de bodega con cámara QR en tiempo real.

## Arquitectura

- **Backend (`backend/`) — Python 3.12 + FastAPI + SQLite:**
  - `app/services/forecasting.py`: clasificación automática **ADI / CV²** (Syntetos-Boylan) que selecciona **Croston-SBA** (intermitente), **TSB** (esporádica/obsolescencia) o **Holt-Winters amortiguado** (regular), con *backtesting* frente a promedio móvil simple (`SMA-3`).
  - `app/services/optimizer.py`: matriz **ABC × VED** con niveles de servicio objetivo (80%–99.5%), cálculo dinámico de Stock de Seguridad ($SS$), Punto de Reorden ($ROP$), lote óptimo ($EOQ$), fecha límite de pedido, índice de riesgo 0–100, detección de sobrestock, chequeo de impacto en vivo antes de retirar y simulador *What-If*.
  - `app/services/data_loader.py`: cargador flexible de `.csv` (autodetecta `,` / `;` / `\t` y codificación UTF-8/Latin-1) y `.xlsx` (multi-hoja o unificado) con mapeo automático de columnas y generación determinística de ubicación `PAS / FIL / EST` cuando el dataset no la trae.
  - `app/services/assistant.py`: asistente IA conversacional conectado a SQLite.
  - `app/services/exporter.py`: exportación SAP-ready en `.csv` (UTF-8 BOM) y `.xlsx` multi-hoja (`Pre-Ordenes_SAP`, `Sobrestock_Liberable`, `Backtesting_IA`).
- **Frontend (`frontend/`) — React 19 + TypeScript + Vite:**
  - **Cara 1 — Bodega & Escáner QR (`WarehouseView.tsx`):** lectura QR real por cámara web o imagen (`html5-qrcode`), ubicación física exacta, especificaciones técnicas, chequeo de impacto antes de retirar y confirmación en tiempo real con notificación automática al Planificador. Incluye generador imprimible de etiquetas QR (`QrLabelsModal.tsx`).
  - **Cara 2 — Panel del Planificador (`PlannerView.tsx` + `PartInspector.tsx`):** KPIs operativos, bandeja priorizada por riesgo, gráfico histórico vs pronóstico + ROP, mapa visual de estantería, simulador *What-If* en vivo y alertas automáticas desde bodega.
  - **Asistente IA & Sobrestock (`AssistantOverstockView.tsx`):** consultas en lenguaje natural y listado de capital inmovilizado liberable.
- **Dataset demostrativo (`data/`):** 24 repuestos industriales en 3 bodegas (`Refinería Cartagena · B-02`, `Barrancabermeja · B-01`, `Oleoducto Central · B-04`) con 24 meses de consumos generados determinísticamente por `data/generate_demo_dataset.py`.

## Cómo ejecutar

### Opción rápida (servidor unificado API + UI compilada)
```powershell
.\start.ps1
```
Abrir en el navegador: `http://127.0.0.1:8000` (usa `.\start.ps1 -Lan` para exponerlo en la red local y probar desde celular).

### Modo desarrollo (backend + frontend hot-reload)
Terminal 1 (backend):
```powershell
cd backend
..\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```
Terminal 2 (frontend):
```powershell
cd frontend
npm.cmd run dev
```

## Cómo cargar el dataset oficial de Ecopetrol (< 2 minutos)
1. En la barra superior de la aplicación, haz clic en **"Cargar Dataset Ecopetrol"**.
2. Sube el `.xlsx` (con hojas de catálogo y consumos) o los archivos `.csv` oficiales.
3. Haz clic en **"Inspeccionar Columnas"** para revisar o ajustar el mapeo automático.
4. Haz clic en **"Procesar y Cargar al Sistema"**. El motor ejecutará ADI/CV², Croston-SBA/TSB/Holt-Winters, ABC×VED y actualizará toda la plataforma al instante.

## Pruebas automatizadas
```powershell
.venv\Scripts\pytest.exe backend\tests -c backend\pytest.ini -v
cd frontend; npx.cmd tsc --noEmit; npm.cmd run build
```
