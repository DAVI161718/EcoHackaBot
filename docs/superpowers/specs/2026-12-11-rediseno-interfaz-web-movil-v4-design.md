# Diseño V4: Simplificación y Reorganización Responsiva Web & Móvil (KRONOS MRO)

**Fecha:** 2026-12-11  
**Estado:** Implementado y verificado  
**Enfoque elegido:** Opción B — Simplificación agresiva y reorganización visual completa (Escritorio + Teléfono)  
**Alcance:** Frontend (`frontend/src/styles.css`, `frontend/src/App.tsx`, `LoginView.tsx`, `AdminHomeView.tsx`, `AdminMaterialsView.tsx`, `WarehouseView.tsx`, `ImpactGraphView.tsx`, `OrdersScenariosView.tsx`, `AssistantOverstockView.tsx`, `SettingsView.tsx`, `BulkActionBar.tsx`, `DESIGN.md`).

---

## 1. Diagnóstico Actual (Problemas Observados)

1. **Error de compilación e inconcluso:** `frontend/src/components/WarehouseView.tsx` tiene un `if (!part) {` duplicado (líneas 341-342) que rompe `tsc --noEmit`, y clases usadas en JSX (`.toolbar-select`, `.wh-embedded-modebar`) carecen de definición CSS.
2. **CSS fragmentado y contradictorio (`styles.css`, 5,696 líneas):**
   - Múltiples capas históricas acumuladas con ~18 bloques `@media` superpuestos y reglas duplicadas (`.whatif-controls-grid`, `.kpi-grid-4`, `.xai-bars-card`, `.materials-search`).
   - `.data-table td:nth-child(2..7)` fuerza `white-space: nowrap`, colisionando con `.materials-table-5col` (`table-layout: fixed` cuya suma `36px + 28% + 18% + 15% + 19% + 20%` supera `100%`), truncando nombres de repuestos y comprimiendo botones.
3. **Desorganización en Web Escritorio:**
   - Redundancia entre barra lateral (logo grande de `125px` + botón volver + botón colapsar + 3 grupos), topbar (`Bienvenido, ...` + botón volver + toggle lateral) y encabezado de `Inicio` (repite saludo).
   - Vistas sobrecargadas: `Inicio` apila 5 bloques verticales; `Bodega · Materiales` expone demasiados botones en cabecera, filtros sin estilo unificado y menús `⋮` dentro de la tabla; `Grafo & Simulador` muestra tarjetas KPI grandes encima del lienzo y barras pegajosas que reducen el área útil; `Órdenes` apila dos tablas completas sin pestañas; `Configuración` muestra todos los formularios largos a la vez.
4. **Apretado y roto en Teléfono (`<= 820px` / `<= 640px`):**
   - La transformación de tabla a tarjetas (`<= 768px`) apunta a clases obsoletas (`.td-primary`, `.td-status`, `.mobile-inspect-btn`) inexistentes en `AdminMaterialsView` y `OrdersScenariosView`, dejando filas comprimidas en 2 columnas rotas y celdas de checkbox deformadas.
   - `.mobile-bottom-nav` mete 5 botones en una sola fila estrecha mientras duplican al menú lateral y al topbar.
   - Cabeceras con 3-4 botones + filtros apilados consumen casi toda la primera pantalla móvil.

---

## 2. Arquitectura de Diseño Propuesta (Opción B)

### 2.1 Sistema Visual y Tokens (`DESIGN.md` + `styles.css` consolidado)
- **Identidad preservada:** Modo claro minimalista (`#ffffff` / `#f7f8fa`) por defecto y modo oscuro grafito (`#0d0f12` / `#14171c`), con acento institucional **verde Ecopetrol** (`#006837`) para `admin` y **morado Econova** (`#6d28d9`) para `usuario`.
- **Limpieza de `styles.css`:** Reescribir/consolidar la hoja de estilos eliminando duplicados, reglas muertas y `@media` en conflicto. Mantener una única jerarquía clara de breakpoints:
  - Desktop amplio: `> 1120px`
  - Tablet / Laptop estrecha: `<= 1120px`
  - Móvil / Drawer: `<= 900px`
  - Teléfono compacto: `<= 640px`
- **Controles consistentes (Operate Mode):**
  - Altura estándar `36px` en escritorio y `40px` en táctil (`<= 640px`), `font-size: 16px` en inputs móviles para evitar zoom en iOS.
  - Estilos completos para `.toolbar-select`, inputs, botones primarios/secundarios, badges de estado, dropdowns y drawers.
  - Eliminar numeración artificial (`1.`, `2.`, `3.`) y kickers decorativos innecesarios.

### 2.2 Shell de Navegación Unificado (`App.tsx`)
- **Barra lateral (Desktop):**
  - Ancho limpio `240px`. Logo compacto horizontal/centrado (`max-height: 68px`) sin tarjeta sobredimensionada.
  - Lista de navegación limpia (`Inicio`, `Bodega · Materiales`, `Grafo & Simulador`, `Órdenes y Escenarios`, `Asistente IA`, `Configuración`) con separadores sutiles.
  - **Pie de sesión único** en la barra lateral (avatar, nombre, `@usuario`, botón `Cambiar cuenta / Salir`) eliminando las flechas duplicadas `←` del sidebar y del topbar.
- **Topbar (`52px`):**
  - Izquierda: botón menú móvil (`<= 900px`) / toggle sidebar (`> 900px`) + título corto de la sección actual (sin duplicar `"Bienvenido, Planificador"`).
  - Derecha: selector claro/oscuro (`ThemeToggle`) y acceso rápido a salir en móvil cuando el drawer está cerrado.
- **Barra inferior móvil (`<= 900px`):**
  - Máximo **4 botones** cómodos (`grid-template-columns: repeat(4, 1fr)`):
    - `admin`: `Inicio`, `Bodega`, `Grafo`, `IA` (dejando `Órdenes` y `Configuración` en el drawer hamburguesa).
    - `usuario`: `Inicio`, `Bodega`, `Órdenes`, `IA`.

### 2.3 Simplificación por Vista (Web + Móvil)

1. **`Inicio` (`AdminHomeView.tsx`):**
   - Cabecera concisa (`h1` + subtítulo breve).
   - Si hay alertas activas, **1 único banner resumen colapsable** ("N alertas pendientes de bodega" con botón `Ver alertas` / `Ir a críticos`) en lugar de 3 banners apilados.
   - Tira de **4 métricas clave** (`4×1` en escritorio, `2×2` en móvil).
   - **Layout 2 columnas en Web (`65% / 35%`, 1 columna en móvil):**
     - Izquierda: **Atención prioritaria** (top 5 SKUs críticos/preventivos en filas limpias con acción directa `Ficha` / `Llamar`).
     - Derecha: **Salud por bodega** (lista compacta sin tarjetas anidadas) + **2 accesos directos** principales (`Bodega · Materiales`, `Asistente IA` o `Grafo`).

2. **`Bodega · Materiales` (`AdminMaterialsView.tsx` + `WarehouseView.tsx`):**
   - **Cabecera limpia:** Título + botón primario `+ Nuevo producto` + **1 menú compacto `"Acciones"`** (`Etiquetas QR`, `Llamada Fontumi`) en escritorio y móvil; para `usuario`, switch `Lista | Escáner QR`.
   - **Barra de filtros simplificada:** Buscador + selects estilizados (`.toolbar-select`) de Bodega y Categoría + pills de estado. En `<= 640px`, los dos `<select>` se ocultan bajo un botón `"Filtros"` con contador activo para no aplastar la pantalla.
   - **Tabla Escritorio (`> 768px`):** 5 columnas reales y holgadas (`Checkbox 40px`, `Material / SKU` con título en 2 líneas max + sublínea con categoría/marca/clase, `Ubicación`, `Stock / Mínimo`, `Estado y + / -`). Se elimina el menú `⋮` redundante de cada fila (al hacer clic en la fila abre `FichaTecnicaDrawer`, que ya concentra edición, eliminación y Fontumi).
   - **Tarjetas Móvil (`<= 768px`):** En lugar de forzar `<table>` en grid roto, renderizar tarjetas móviles dedicadas (`.sku-mobile-card`) o `<tr>` explícitamente diseñadas para tarjeta: fila superior (checkbox + SKU + badge), nombre completo legible, metadatos (`Bodega · Ubicación · Clase`), barra de progreso `Stock / Mínimo`, y pie táctil con botones `+ / - Movimiento` y `Ficha`.
   - **Escáner QR (`WarehouseView.tsx`):** Corregir el error de sintaxis, estilizar `.wh-embedded-modebar`, agrupar acciones de cámara/archivo/etiquetas en botones equilibrados y apilar limpiamente cantidad + impacto en móvil.

3. **`Grafo & Simulador` (`ImpactGraphView.tsx`):**
   - Sub-pestañas limpias sin numeración: `Mapa Operativo`, `Simulador What-If`, `Depuración MDM`.
   - **Mapa Operativo:** Integrar los 2 KPIs (`SKUs IRC ≥ 65`, `Capital Congelado`) como chips/resumen compacto junto a los filtros; dar protagonismo al grafo (`72% / 28%` en Web, apilado en móvil con selector rápido de nodos críticos cuando la pantalla es estrecha).
   - **Simulador What-If:** Controles en panel compacto no-sticky en móvil, 4 deltas (`2×2` en móvil), y tabla de decisiones Knapsack con soporte de tarjetas en móvil.
   - **Depuración MDM:** Tarjetas limpias de comparación lado a lado (`1fr auto 1fr` en Web, apiladas en móvil).

4. **`Órdenes y Escenarios` (`OrdersScenariosView.tsx`):**
   - **2 pestañas limpias** (`Pre-órdenes recomendadas` | `Escenarios guardados`) en vez de apilar dos tablas gigantes una debajo de otra.
   - Tablas con `data-label` y vista de tarjetas en móvil; botones de exportación SAP agrupados en cabecera.

5. **`Asistente IA` (`AssistantOverstockView.tsx`) & `Configuración` (`SettingsView.tsx`):**
   - **Asistente IA:** Contenedor adaptable a la altura disponible (`min-height` / `calc(100dvh - ...)`), prompts rápidos con scroll horizontal limpio en móvil e input `16px`.
   - **Configuración:** Dividida en 2 pestañas (`Datos y Umbrales` | `Fontumi y Telegram`) para evitar un formulario interminable y desordenado.

---

## 3. Verificación Planificada

1. `cd frontend; npx.cmd tsc --noEmit; npm.cmd run build` (0 errores TS y bundle limpio).
2. `npm test` (pruebas backend sin regresiones).
3. `C:\Users\juand\.gemini\config\skills\impeccable\scripts\impeccable.cmd detect --json ...` sobre los archivos modificados.
4. Revisión visual real en navegador (Desktop ~1366px / 1440px y Móvil ~390px en modo claro y oscuro) arrancando el servidor local o Playwright/headless si está disponible para validar que no haya desbordes, solapes ni compresión.
