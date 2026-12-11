# Especificación de Proyecto — Reto 3: Repuestos a tiempo (Ecopetrol S.A.)

- **Evento:** Hackathon · Startup Week (Cartagena)
- **Reto elegido:** Reto 3 — *Repuestos a tiempo (Inventarios inteligentes · Ecopetrol S.A.)*
- **Fecha de registro:** 2026-12-10
- **Estado:** Diseño cerrado y listo para implementar en cuanto Ecopetrol entregue el dataset oficial.
- **Fuente del reto:** [WhatsApp Image 2026-12-10 at 5.46.46 PM.jpeg](../../../WhatsApp%20Image%202026-12-10%20at%205.46.46%20PM.jpeg)

---

## 1. Objetivo y Reglas del Reto

- **Pregunta reto:** ¿Cómo podríamos usar la inteligencia artificial y la analítica para anticipar qué materiales y repuestos críticos necesitará la operación de Ecopetrol, priorizarlos según su impacto y mantener el inventario justo para que nunca falten y no sobren?
- **Qué exige el prototipo:** Tomar los datos entregados por Ecopetrol y entregar, en un flujo funcional, un **pronóstico de demanda** y una **recomendación accionable (qué pedir, cuánto y cuándo)**, priorizada según la criticidad de cada material.
- **Qué evitar (crítico para no perder puntos):**
  - Soluciones que solo digitalicen o visualicen la información sin generar recomendaciones accionables.
  - Propuestas que no consideren la criticidad operativa de los materiales.
  - Enfoques tradicionales (promedios simples) que no usen técnicas modernas de pronóstico y optimización.

---

## 2. Concepto de la Solución (2 Caras, 1 Solo Sistema)

Una **plataforma web responsive (funciona en PC y celular)** que une el control operativo en bodega con un motor de IA y optimización de inventarios en tiempo real.

### Cara 1 — Operación en Bodega (Celular / Web + Cámara QR)
*Usuarios: Administrador de bodega y responsables de mantenimiento/operación.*

1. **Registro de entradas y salidas con cámara (QR / Código de barras) o búsqueda manual:**
   - Funciona directamente en el navegador del celular o portátil (sin sensores físicos ni hardware externo).
   - Al escanear o seleccionar un repuesto se muestra su ficha completa: **especificaciones técnicas, ubicación exacta en bodega (bodega / pasillo / fila / estante), stock actual, tiempo de entrega del proveedor y nivel de criticidad**.
2. **Chequeo de impacto en vivo ANTES de retirar ("¿Qué pasa si me lo llevo?"):**
   - Al indicar cuántas unidades se van a retirar, el sistema calcula antes de confirmar:
     - Cuántas unidades quedarían en stock.
     - Qué tan crítico es hacer ese retiro (semáforo Verde / Amarillo / Rojo).
     - Si el retiro deja el repuesto por debajo del **Punto de Reorden (ROP)** o del **Stock de Seguridad (SS)**.
   - Al confirmar la salida, se actualiza el inventario en tiempo real y, si entra en zona de riesgo, **dispara automáticamente una recomendación de compra urgente** en el panel del planificador.
3. **Asistente IA conversacional de bodega:**
   - Permite preguntar en lenguaje natural:
     - *"¿En qué fila está la válvula X y cuántas quedan?"*
     - *"¿Qué repuestos críticos están en riesgo esta semana?"*
     - *"¿Por qué me recomiendas pedir 5 unidades de este material?"*

### Cara 2 — Panel del Planificador (Web + Motor de IA y Optimización)
*Usuarios: Planificador de inventarios y jefe de bodega.*

1. **Ingesta flexible del dataset de Ecopetrol (`.csv` / `.xlsx`):**
   - Cargador con mapeo de columnas para absorber el histórico de consumos, catálogo de materiales, tiempos de entrega (*lead times*), costos y criticidad en minutos.
2. **Motor de Pronóstico de Demanda (IA / Series de Tiempo):**
   - Clasifica automáticamente cada repuesto según su patrón de consumo (matriz **ADI / CV²**):
     - **Demanda regular / estacional:** LightGBM / Exponential Smoothing (Holt-Winters).
     - **Demanda intermitente / esporádica** (típica de repuestos críticos): **Croston / SBA (Syntetos-Boylan Approximation)** o **TSB**.
   - Incluye **validación (backtesting)** comparando el error del modelo contra un promedio móvil tradicional para demostrar superioridad técnica ante el jurado.
3. **Motor de Optimización por Criticidad (ABC × VED):**
   - Cruza **Criticidad Operativa (Vital / Esencial / Deseable)** con **Impacto Económico (ABC)** y **Lead Time**.
   - Asigna nivel de servicio objetivo según criticidad (ej.: Vital = 99%, Esencial = 95%, Deseable = 85%) y calcula:
     - **Stock de Seguridad dinámico ($SS$)**.
     - **Punto de Reorden ($ROP$)** = demanda proyectada durante el *lead time* + $SS$.
     - **Cantidad Óptima a Pedir** (EOQ / política Min-Max dinámica).
     - **Fecha límite de pedido** antes de caer en quiebre de stock.
     - **Índice de Riesgo Operativo** para priorizar qué comprar primero.
4. **Bandeja de Recomendaciones Accionables:**
   - Tabla priorizada que responde explícitamente **qué pedir, cuánto pedir, cuándo pedirlo y por qué**, con botón para **exportar la orden de compra sugerida (Excel / CSV listo para ERP/SAP)**.
5. **Control de Sobrestock y Simulador "Qué pasa si..." (*What-If*):**
   - Identifica repuestos con exceso de inventario o sin movimiento (*dead stock*) y cuantifica el **capital inmovilizado liberable ($)**.
   - Deslizadores para simular retrasos de proveedores (ej. *+15 días de lead time*) o cambios en nivel de servicio y recalcular riesgo y presupuesto en vivo.

---

## 3. Arquitectura Técnica Lista para Implementar

- **Backend (Python 3.11+ / FastAPI):**
  - `data_loader.py`: ingesta y limpieza de CSV/Excel de Ecopetrol + generador de ubicaciones por fila/estante si el dataset no incluye columna de ubicación.
  - `forecasting.py`: clasificación ADI/CV² + modelos Croston/SBA y Holt-Winters/LightGBM + backtesting.
  - `optimizer.py`: matriz ABC×VED, cálculo de $SS$, $ROP$, EOQ/cantidad sugerida, fecha límite de pedido, detección de sobrestock y recálculo instantáneo tras cada entrada/salida.
  - `api.py`: endpoints REST para inventario, movimientos (entrada/salida), simulación *what-if*, asistente IA y exportación CSV/Excel.
  - Persistencia ligera: **SQLite** (cero configuración, soporta movimientos en vivo y recarga instantánea del dataset).
- **Frontend (Next.js / React + Tailwind CSS, diseño responsive móvil + escritorio):**
  - **Vista Móvil / Bodega:** lector de QR/código de barras con cámara web (`html5-qrcode`), buscador rápido, ficha de ubicación (fila/estante) + especificaciones, simulador de impacto al retirar y botón de confirmar entrada/salida.
  - **Vista Escritorio / Planificador:** KPIs de riesgo y ahorro, bandeja priorizada de órdenes recomendadas, gráfico de pronóstico vs. histórico por repuesto, alertas de sobrestock, simulador *What-If*, chat con asistente IA y exportación a Excel/CSV.
  - **Generador de etiquetas QR:** utilidad integrada para imprimir/mostrar en pantalla los QR de 3–5 repuestos críticos reales del dataset de Ecopetrol para la demo en vivo.

---

## 4. Contrato de Datos Esperado (Dataset de Ecopetrol)

Según la ficha del reto, Ecopetrol entregará:
1. **Histórico de consumos:** `material_id`, `fecha`, `cantidad_consumida` (y opcionalmente `bodega`/`planta`).
2. **Catálogo de materiales:** `material_id`, `nombre`/`descripcion`, `categoria`, `unidad_medida`, `especificaciones` (opcional), `stock_actual`.
3. **Tiempos de entrega:** `lead_time_dias` (y variabilidad si existe).
4. **Costos:** `costo_unitario`.
5. **Criticidad:** nivel de criticidad operativa (Alta/Media/Baja o V/E/D o escala numérica).
6. **Ubicación en bodega (opcional):** si no viene en el dataset, el cargador asignará determinísticamente `Pasillo / Fila / Estante` según categoría para habilitar el mapa y búsqueda física en bodega.

---

## 5. Flujo de Demo en Vivo (Guion "Efecto WOW")

1. **Carga real:** se muestra el dataset oficial de Ecopetrol ya procesado (KPIs de repuestos en riesgo crítico, capital inmovilizado en sobrestock y precisión del pronóstico vs. método tradicional).
2. **Búsqueda y consulta con IA:** se pregunta por un repuesto crítico → el sistema indica en qué fila/estante está, sus especificaciones y cuánto queda.
3. **Salida en vivo con cámara QR (celular o portátil):** se escanea el QR de un repuesto crítico del dataset → antes de confirmar, la app advierte: *"Si te llevas 1 unidad quedan 2; 🔴 criticidad ALTA, cae bajo el stock seguro"*.
4. **Reacción instantánea del planificador:** al confirmar la salida, el panel del planificador dispara automáticamente la recomendación accionable (*qué pedir, cuánto y antes de qué fecha*) y se exporta la pre-orden de compra en Excel/CSV.
5. **Cierre de escalabilidad:** implementación inmediata con los datos actuales de ERP/SAP (cero hardware) y arquitectura lista para conectarse a sensores IoT en planta en Fase 2.

---

## 6. Próximo Paso Inmediato (Apenas Llegue el Dataset)

1. Copiar los archivos entregados por Ecopetrol en `data/` dentro de este workspace.
2. Inspeccionar columnas reales y ajustar `data_loader.py` en <15 minutos.
3. Levantar backend FastAPI + motores de pronóstico/optimización y verificar métricas con los datos reales.
4. Levantar frontend responsive (Bodega QR + Panel Planificador + Asistente IA) y probar el flujo completo de demo.
