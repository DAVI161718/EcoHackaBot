# Rediseño V4 (Opción B: Simplificación & Responsividad Web/Móvil) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transformar la interfaz de KRONOS MRO en una aplicación web limpia, jerárquica y sin ruido en escritorio, y cómoda/legible en teléfonos sin compresión ni tablas rotas.

**Architecture:** Simplificar el shell de navegación (`App.tsx`), reordenar cada vista principal eliminando paneles redundantes y numeraciones decorativas, reemplazar la tabla rota en móvil por tarjetas dedicadas y unificar/depurar `styles.css` eliminando reglas contradictorias y estilos faltantes.

**Tech Stack:** React 19, TypeScript, Vite, CSS Custom Properties (`data-mode`, `data-theme`), Playwright/Python verification + `impeccable`.

**Spec:** `docs/superpowers/specs/2026-12-11-rediseno-interfaz-web-movil-v4-design.md`

## Global Constraints
- Mantener 100% la lógica funcional existente, API endpoints, roles (`admin` Ecopetrol / `usuario` Econova) y modos claro/oscuro.
- Altura de controles `36px` escritorio / `40px` móvil (`font-size: 16px` en inputs móviles).
- Máximo 4 destinos en la barra inferior móvil (`.mobile-bottom-nav`).
- Cero `white-space: nowrap` forzado sobre celdas de nombres de material; cero scroll horizontal en tablas en escritorio o teléfono.
- Verificar `tsc --noEmit`, `vite build`, `pytest`, `impeccable detect` y capturas/DOM reales en escritorio (`1440×900`) y móvil (`390×844`).

## Review Focus
- `WarehouseView` con `materials` vacío tanto en modo `embedded` como standalone no debe romper layout ni TS.
- Tabla de `AdminMaterialsView` en móvil (`390px`) con nombres largos y checkboxes seleccionados + `BulkActionBar` visible sobre `.mobile-bottom-nav`.
- `OrdersScenariosView` sin escenarios guardados y con múltiples pre-órdenes en móvil (`390px`).
- `ImpactGraphView` en móvil (`390px`) permitiendo inspeccionar nodos y simular fallas sin depender de precisión táctil milimétrica en el SVG.
- Menús desplegables ("Acciones" en cabecera) que no queden recortados por `overflow: hidden` ni solapados por sticky toolbars.

---

### Task 1: Reparar `WarehouseView.tsx` y consolidar/limpiar `styles.css`
**Files:**
- Modify: `frontend/src/components/WarehouseView.tsx`
- Modify: `frontend/src/styles.css`

- [ ] **Step 1:** Corregir el `if (!part) {` duplicado en `WarehouseView.tsx` y limpiar títulos numerados (`1.`, `2.`).
- [ ] **Step 2:** Consolidar las reglas globales de layout, `.toolbar-select`, `.wh-embedded-modebar`, `.app-shell`, `.topbar`, `.mobile-bottom-nav`, `.data-table`, `.sku-mobile-card`, `.admin-home-grid`, `.graph-*`, `.tabs-segmented` y una sola escalera coherente de `@media` (`<= 1120px`, `<= 900px`, `<= 768px`, `<= 640px`) en `styles.css`, eliminando duplicados conflictivos.
- [ ] **Step 3:** Ejecutar `cd frontend; npx.cmd tsc --noEmit` y confirmar compilación limpia sin errores.

### Task 2: Simplificar Shell Global (`App.tsx`)
**Files:**
- Modify: `frontend/src/App.tsx`

- [ ] **Step 1:** Reducir cabecera de `.side-rail` (logo compacto, botón único de colapso), agregar pie de sesión único (`avatar`, `display_name`, `@username`, botón `Salir / Cambiar cuenta`) y quitar flechas `←` duplicadas del rail y topbar.
- [ ] **Step 2:** Simplificar `.topbar` a `52px`: botón hamburguesa/toggle, título de la vista actual (`VIEW_TITLES[activeView]`), `ThemeToggle` y acceso de salida compacto en móvil.
- [ ] **Step 3:** Ajustar `.mobile-bottom-nav` a máximo 4 botones cómodos por rol (`Inicio`, `Bodega`, `Grafo`/`Órdenes`, `IA`).

### Task 3: Simplificar `AdminHomeView.tsx` (Inicio)
**Files:**
- Modify: `frontend/src/components/AdminHomeView.tsx`

- [ ] **Step 1:** Consolidar alertas en un único banner colapsable cuando `alerts.length > 0` (expandible bajo demanda).
- [ ] **Step 2:** Mantener la tira de 4 KPIs (`Total`, `Críticos`, `Preventivos`, `En tránsito`) y reemplazar los bloques inferiores apilados por un grid de 2 columnas en Web (`65%` Atención Prioritaria / `35%` Salud por bodega + 2 accesos rápidos principales).

### Task 4: Rehacer `AdminMaterialsView.tsx` (Tabla Holgada + Menú Acciones + Tarjetas Móviles)
**Files:**
- Modify: `frontend/src/components/AdminMaterialsView.tsx`

- [ ] **Step 1:** Agrupar `Etiquetas QR` y `Llamada Fontumi` dentro de un menú compacto `"Acciones"` junto al botón `+ Nuevo producto` (y toggle `Lista | Escáner QR` para `usuario`).
- [ ] **Step 2:** Agregar botón `"Filtros"` en móvil para colapsar los selects de Bodega y Categoría; mantener buscador y pills horizontales limpios.
- [ ] **Step 3:** Limpiar la tabla de escritorio (`Check`, `Material / SKU` con `Clasificación` integrada, `Ubicación`, `Stock / Mínimo`, `Estado y + / -` sin kebab `⋮`), y renderizar `.sku-mobile-cards` limpias para `<= 768px`.

### Task 5: Simplificar `ImpactGraphView.tsx`, `OrdersScenariosView.tsx`, `AssistantOverstockView.tsx` y `SettingsView.tsx`
**Files:**
- Modify: `frontend/src/components/ImpactGraphView.tsx`
- Modify: `frontend/src/components/OrdersScenariosView.tsx`
- Modify: `frontend/src/components/AssistantOverstockView.tsx`
- Modify: `frontend/src/components/SettingsView.tsx`

- [ ] **Step 1:** En `ImpactGraphView.tsx`: quitar numeración de sub-tabs, integrar los 2 KPIs en la barra de filtros, añadir selector rápido de nodos críticos para móvil y hacer no-sticky la barra What-If en móvil.
- [ ] **Step 2:** En `OrdersScenariosView.tsx`: cambiar a 2 pestañas (`Pre-órdenes recomendadas` | `Escenarios guardados`), agregar `data-label` a todas las celdas y tarjetas responsivas en móvil.
- [ ] **Step 3:** En `SettingsView.tsx`: organizar en 2 pestañas (`Datos y Umbrales` | `Fontumi y Telegram`) y usar `.toolbar-select` consistente.
- [ ] **Step 4:** En `AssistantOverstockView.tsx`: ajustar altura fluida y spacing del chat para desktop y móvil.

### Task 6: Verificación Integral, Auditoría `impeccable` y Revisión Visual Web/Móvil
**Files:**
- Update: `docs/superpowers/specs/2026-12-11-rediseno-interfaz-web-movil-v4-design.md`
- Update: `AGENTS.md`

- [ ] **Step 1:** Ejecutar `cd frontend; npx.cmd tsc --noEmit; npm.cmd run build` y `npm test`.
- [ ] **Step 2:** Ejecutar `C:\Users\juand\.gemini\config\skills\impeccable\scripts\impeccable.cmd detect --json ...` sobre los archivos modificados y corregir cualquier hallazgo real.
- [ ] **Step 3:** Levantar la app local y verificar con navegador headless (Desktop `1440×900` y Móvil `390×844`, claro y oscuro) cero desbordes horizontales (`scrollWidth <= innerWidth`), botones/inputs accesibles y capturas/métricas limpias.
- [ ] **Step 4:** Actualizar estado en spec y `AGENTS.md`.
