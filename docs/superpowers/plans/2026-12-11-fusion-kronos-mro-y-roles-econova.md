# Plan de Fusión — Motor KRONOS MRO + Login Dual (Ecopetrol Admin / Econova Bodega)

> **Estado:** Implementado y Verificado (2026-12-11).
> **Verificación:** `pytest` (18/18 pruebas aprobadas), `tsc --noEmit` (0 errores), `vite build` (compilación exitosa), smoke test HTTP (`24 SKUs`, `6 QUIEBRE_OCULTO`, roles `ecopetrol`/`econova`, Knapsack MRO y SPA `200`).
> **Base actual:** `C:\Users\juand\Desktop\Hackaton` (FastAPI + SQLite + React 19/Vite con Bodega QR, Asistente IA y Exportador SAP).
> **Origen de mejoras analíticas:** `C:\Users\juand\Desktop\Nueva carpeta\repuestos-a-tiempo` (**KRONOS MRO**).

---

## 1. Objetivo

Combinar lo mejor de ambos desarrollos en una sola plataforma full-stack para el **Reto 3 (Repuestos a Tiempo · Ecopetrol S.A.)**:

1. **Mantener toda la operación en tiempo real del proyecto actual:** persistencia SQLite, Bodega Móvil con cámara QR (`html5-qrcode`), etiquetas QR imprimibles, mapa físico de estantería (`PAS / FIL / EST`), chequeo de impacto antes de retirar, alertas automáticas al planificador, asistente IA conversacional y exportación SAP `.xlsx`/`.csv`.
2. **Integrar el rigor matemático y financiero de KRONOS MRO:** cuantiles discretos (**Poisson Compuesto / Binomial Negativa**), auto-calibración $\alpha$, clasificación **ABC-XYZ × VED**, stock en tránsito, *Insurance Spares*, costo de parada evitado ($), ahorro anual de almacenamiento (22%), **Optimizador Presupuestal Knapsack MRO**, **Mapa Syntetos-Boylan (ADI vs. CV²)**, **Benchmark Antes vs. Después (ERP Estático vs. Motor IA)** y explicabilidad estructurada de 4 bloques + fórmula.
3. **Añadir Login con Roles e Identidad Visual Dual (Ecopetrol ↔ Red Econova):**
   - **`admin` / `12345678` (Planificador / Administrador):** interfaz con los **colores institucionales de Ecopetrol S.A.** (`#00422D`, `#006837`, `#F5C400`) y acceso total.
   - **`usuario` / `12345678` (Encargado de Bodega):** interfaz con los **colores corporativos de Red Econova** (Azul Profundo `#00214D` PANTONE 282C, Azul Innovación `#0077B6`, Cian Tech `#00A896`, Naranja Energético `#FF5F00` PANTONE 166C) y flujo optimizado para operación en piso de bodega.

---

## 2. Sistema de Login, Roles y Temas Visuales

### 2.1 Credenciales y Roles
| Usuario | Contraseña | Rol | Tema UI (`data-theme`) | Vista Inicial | Permisos y Secciones Visibles |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `admin` | `12345678` | Planificador / Administrador | `ecopetrol` | Panel del Planificador | Panel Planificador (Tabla + Explicabilidad + Estantería), Mapa Syntetos-Boylan, Benchmark ERP vs. IA, Simulador What-If Global + Knapsack, Bodega QR, Asistente IA & Sobrestock, Cargar Dataset, Exportar OC SAP (`.xlsx`/`.csv`). |
| `usuario` | `12345678` | Encargado de Bodega | `econova` | Bodega & Escáner QR | Bodega & Escáner QR (cámara, imagen, chequeo de impacto, confirmación de entradas/salidas), Asistente IA de Bodega (consultas rápidas de ubicación y riesgo), Etiquetas QR imprimibles. Sin edición de políticas globales ni borrado/carga de dataset corporativo. |

### 2.2 Paleta de Colores por Rol
- **Tema `ecopetrol` (Admin):**
  - `--brand-primary-deep: #00422D` (Verde Pino Ecopetrol)
  - `--brand-primary: #006837` (Verde Institucional)
  - `--brand-accent: #F5C400` (Amarillo/Dorado Energético)
  - `--ground: #F4F6F3`
- **Tema `econova` (Usuario Encargado de Bodega — Red de Innovación Ecopetrol):**
  - `--brand-primary-deep: #00214D` (Azul Corporativo PANTONE 282C)
  - `--brand-primary: #0077B6` (Azul Innovación Tech)
  - `--brand-accent: #FF5F00` (Naranja Energético PANTONE 166C)
  - `--brand-secondary-tech: #00A896` (Cian / Energía Limpia)
  - `--ground: #F3F6FA`
  - Cabecera/Rail con marca **"Econova · Bodega Inteligente"** manteniendo coherencia del Grupo Ecopetrol.

### 2.3 Endpoints y Componentes de Autenticación
- **Backend (`backend/app/services/auth.py` + `main.py`):**
  - `POST /api/auth/login` → valida `username` y `password`, devuelve `{ token, username, role, display_name, theme }`.
  - `GET /api/auth/me` → valida token de sesión en memoria/SQLite y retorna perfil activo.
  - `POST /api/auth/logout` → invalida token activo.
  - Protección ligera por rol en endpoints administrativos (`/api/dataset/upload`, `/api/dataset/reset-demo`) cuando se envíe token de rol `warehouse`, manteniendo retrocompatibilidad con pruebas unitarias o header de sesión.
- **Frontend (`frontend/src/components/LoginView.tsx` + `App.tsx`):**
  - Pantalla de ingreso limpia con selector rápido de demo (1 clic para autocompletar `admin` o `usuario` durante el pitch, además del formulario clásico usuario/contraseña).
  - Aplicación dinámica de `document.documentElement.setAttribute("data-theme", user.theme)`.
  - Botón visible en la barra lateral para **Cerrar Sesión / Cambiar de Rol** (permite pasar de `usuario` Econova a `admin` Ecopetrol en vivo durante la demo).

---

## 3. Fusión del Motor Matemático y Analítico (KRONOS MRO -> Backend Python)

### 3.1 Pronóstico Adaptativo (`backend/app/services/forecasting.py`)
- Mantener la clasificación Syntetos-Boylan (`ADI >= 1.32`, `CV² >= 0.49`) añadiendo:
  - Clase `XYZ` (`X`: regular, `Y`: errática, `Z`: intermitente/lumpy/obsoleta).
  - Detección de **`Obsolete`**: racha final larga en cero (`>= 65%` de la serie y `<= 2` meses con consumo) o todos en cero.
- Auto-calibración por validación cronológica *one-step-ahead* (MAE):
  - **SBA (Syntetos-Boylan Approximation):** prueba $\alpha \in [0.12, 0.20, 0.28]$ e incorpora suavemente el intervalo abierto de ceros recientes.
  - **Holt Doble Amortiguado:** prueba $\alpha \in [0.25, 0.38, 0.50]$ con $\phi = 0.85$.
  - **TSB (Teunter-Syntetos-Babai):** cuando hay obsolescencia o `>= 6` meses finales en cero, decae la probabilidad $p_t$ en cada cero.
- Campos adicionales en `ForecastResult`:
  - `xyz_class` (`X` | `Y` | `Z`)
  - `demand_30d`, `demand_90d`
  - `demand_probability` ($p_t$) y `expected_order_size` ($z_t$)
  - `smoothing_alpha` seleccionado
  - `trailing_zero_months` y `non_zero_months`

### 3.2 Optimización MRO, Binomial Negativa, Benchmark ERP y Knapsack (`backend/app/services/optimizer.py`)
1. **Cuantiles Discretos Exactos (`discrete_compound_quantile`):**
   - Para ítems `Intermitente`, `Esporádica (Lumpy)` y `Errática`: calcula media y varianza compuesta durante el *Lead Time* (incluyendo $\sigma_{LT}$ por Ley de Varianza Total) y obtiene el entero mínimo $ROP$ mediante **Poisson** (si varianza $\le 1.03\cdot\mu$) o **Binomial Negativa** (sobredispersión) hasta alcanzar el nivel de servicio objetivo (`99%` Vital, `95%` Esencial, `85%` Deseable).
   - Para `Regular (Smooth)`: aproximación Gaussiana bivariada demanda + *Lead Time*.
   - **Insurance Spares:** si un ítem es `Vital` y `Obsolete` con historial previo > 0, mantiene `ROP = 1` y `SS = 1` como respaldo ante falla catastrófica.
2. **Posición Neta e Impacto Financiero:**
   - `net_position = stock_actual + stock_transito`.
   - Incorpora `costo_parada_dia` (leído del dataset o estimado por criticidad/costo) para calcular **`expected_downtime_risk_avoided`** y **`risk_per_dollar_ratio`**.
   - Costo anual de almacenamiento evitado (`annual_holding_cost_saved = immobilized_capital * 0.22`).
3. **Benchmark contra ERP Estático (`QUIEBRE_OCULTO` / `COMPRA_EXCESIVA` / `ALINEADO`):**
   - Calcula `static_erp_rop` y `static_erp_order_qty` basados en promedio móvil simple (`SMA-3`).
   - Marca **`QUIEBRE_OCULTO`** cuando un ítem `Vital`/`Esencial` tiene `rop > static_erp_rop` y `net_position <= rop` pero `> static_erp_rop` (el ERP tradicional NO avisaría a tiempo).
   - Marca **`COMPRA_EXCESIVA`** cuando el ERP seguiría pidiendo o reteniendo exceso en ítems con sobrestock/obsolescencia TSB.
4. **Optimizador Presupuestal (`apply_knapsack_budget`):**
   - Cuando el simulador *What-If* recibe un `budget_cap` (tope semanal de orden de compra), asigna presupuesto priorizando urgentes vitales y mayor ratio **Riesgo Operativo Evitado / Costo de Compra**, reportando `budget_approved_qty`, `approved_order_cost` y `budget_cut`.
5. **Explicabilidad Estructurada + Traspaso Inter-Planta:**
   - Genera `explanation`: `headline`, `why_model`, `why_quantity`, `consequence_if_ignored`, `transfer_suggestion` (si hay excedente o planta alterna), `formula_summary`.

### 3.3 Ingesta Universal y Dataset Demo Enriquecido (`data_loader.py` & `data/generate_demo_dataset.py`)
- Añadir soporte en `data_loader.py` para:
  - Columnas opcionales de KRONOS MRO: `stock_transito` (`in_transit`), `costo_parada_dia` (`downtime_cost`), `tag_equipo` (`equipment_tag`), `planta_alterna_excedente` (`alternate_plant`), y columnas mensuales anchas `mes_1..mes_12` además de `YYYY-MM`.
  - Autodetección de moneda del dataset (`COP` por defecto, o `USD` si las columnas incluyen `_usd` o el usuario lo selecciona).
- Enriquecer `data/generate_demo_dataset.py` con `stock_transito`, `costo_parada_dia`, `tag_equipo` y `planta_alterna` manteniendo las 3 bodegas y los 24 SKUs compatibles con QR y mapa de estantería.

---

## 4. Nuevos Componentes Frontend (`frontend/src/components/`)

1. **`LoginView.tsx`:**
   - Acceso para `admin` / `12345678` (Tema Ecopetrol) y `usuario` / `12345678` (Tema Econova), con botones de acceso rápido de demostración y validaciones claras.
2. **Panel del Planificador (`PlannerView.tsx`, solo `admin`):**
   - **Sub-pestañas analíticas:**
     1. *Plan Prescriptivo & OC* (tabla actual enriquecida con patrón XYZ, stock+tránsito, riesgo 0-100 y riesgo evitado $).
     2. *Mapa Syntetos-Boylan (`SyntetosBoylanChart.tsx`)*: gráfico SVG interactivo `ADI` vs. `CV²` con líneas de corte `ADI = 1.32` y `CV² = 0.49`, tarjetas de conteo por cuadrante y clic directo para abrir el inspector del SKU.
     3. *Antes vs. Después (`BenchmarkView.tsx`)*: KPIs comparativos contra ERP tradicional (*Quiebres Invisibles Evitados*, *Capital Liberable + Ahorro 22% bodega/año*, *Reducción de error MAE*) y gráfica de barras `ROP ERP Tradicional vs. ROP Motor IA MRO`.
   - **`WhatIfPortfolioBar.tsx`:**
     - Presets 1-clic para el pitch (*«Demo Pitch: Proveedor +15 días»*, *«Parada Mayor (CSL 99.5% · Demanda +25%)»*, *«Restaurar Base»*).
     - Sliders en vivo de *Shock Lead Time*, *Meta Nivel de Servicio Vital*, *Variación de Demanda* y **Tope Presupuestal OC (Knapsack MRO)** recalculando todo el portafolio.
   - **`PartInspector.tsx` enriquecido:**
     - Mantiene el gráfico histórico + pronóstico + ROP, **Mapa de Estantería (`PAS / FIL / EST`)** y botón a Bodega QR.
     - Suma los 4 bloques de explicabilidad de KRONOS MRO (*Decisión*, *Por qué ese modelo*, *Por qué esa cantidad + fórmula*, *Impacto si no se actúa*), insignia de *Quiebre Oculto vs. ERP* y *Sugerencia de Traspaso Inter-Planta*.
3. **Vista de Bodega (`WarehouseView.tsx`, vista principal de `usuario` con tema Econova, y accesible por `admin`):**
   - Mantiene lector QR real (`html5-qrcode`), carga de imagen QR, generación/impresión de etiquetas QR, especificaciones, chequeo de impacto antes de retirar y confirmación en tiempo real.

---

## 5. Verificación Planificada

1. **Pruebas Backend (`pytest`):**
   - `test_forecasting.py`: clasificación XYZ/Obsolete, auto-calibración SBA/Holt, decaimiento TSB.
   - `test_optimizer.py`: cuantiles Poisson/Binomial Negativa, *Insurance Spares*, benchmark `QUIEBRE_OCULTO`, optimización presupuestal Knapsack y stock en tránsito.
   - `test_data_loader.py`: ingesta de `ecopetrol_catalogo_mro_demo.csv` (formato `mes_1..mes_12`) y `ecopetrol_transaccional_sap_demo.csv` de KRONOS MRO además de nuestros CSV/XLSX.
   - `test_api.py`: flujo de login (`admin` y `usuario`), rechazo con credenciales inválidas, What-If de portafolio con Knapsack, endpoints de dashboard, movimientos y exportación.
2. **Frontend (`npx.cmd tsc --noEmit` y `npm.cmd run build`):** 0 errores de compilación.
3. **Verificación visual y de flujo:** probar sesión `admin` (tema Ecopetrol + 3 sub-pestañas + Knapsack) y sesión `usuario` (tema Econova + Bodega QR + Asistente IA).
