# Hackathon · Startup Week — Contexto del Proyecto

## Reto Seleccionado
- **Reto 3:** *Repuestos a tiempo* (Inventarios inteligentes · **Ecopetrol S.A.**)
- **Ficha original del reto:** `WhatsApp Image 2026-12-10 at 5.46.46 PM.jpeg`
- **Otras fichas evaluadas y descartadas:**
  - Reto 1 (*Turismo con sello local*): `WhatsApp Image 2026-12-10 at 5.37.42 PM.jpeg`
  - Reto 2 (*Reciclo y gano*): `WhatsApp Image 2026-12-10 at 5.44.04 PM.jpeg`

## Especificación y Planes
- Especificación maestra: `docs/superpowers/specs/2026-12-10-repuestos-a-tiempo-ecopetrol-design.md`
- Rediseño minimalista blanco + modo oscuro grafito (**implementado y verificado**): `docs/superpowers/specs/2026-12-11-rediseno-minimalista-blanco-modo-oscuro-design.md`
- Rediseño V4 Opción B — Simplificación agresiva y responsividad Web/Móvil (**implementado y verificado**): `docs/superpowers/specs/2026-12-11-rediseno-interfaz-web-movil-v4-design.md` y plan `docs/superpowers/plans/2026-12-11-rediseno-interfaz-web-movil-v4-plan.md` (`DESIGN.md` en raíz).
- Plan de implementación inicial (completado): `docs/superpowers/plans/2026-12-11-repuestos-a-tiempo-plan.md`
- Plan de fusión KRONOS MRO + Login dual Ecopetrol/Econova (**implementado y verificado**): `docs/superpowers/plans/2026-12-11-fusion-kronos-mro-y-roles-econova.md`

## Solución Implementada (Fusión KRONOS MRO + Rediseño Minimalista Blanco & Modo Oscuro, 2026-12-11)
Sistema full-stack responsive (**FastAPI + SQLite + React 19 / TypeScript / Vite**) con motor prescriptivo KRONOS MRO, bodega QR en tiempo real, estética minimalista blanca con modo oscuro grafito y autenticación dual:

1. **Autenticación, Diseño Minimalista y Modo Oscuro (`backend/app/services/auth.py`, `LoginView.tsx`, `ThemeToggle.tsx`, `index.html`, `styles.css`):**
   - **Estética minimalista blanca (`data-mode="light"` por defecto) + modo oscuro grafito/pizarra (`data-mode="dark"`):** menús laterales, Login y superficies en blanco/neutro limpio en modo claro, y grafito `#0d0f12` / `#14171c` en modo oscuro con botón Sol/Luna en el Login y la barra superior (`localStorage`: `kronos_color_mode` + script anti-flash en `index.html`). Gráficas SVG tokenizadas con variables CSS y QR preservados sobre fondo blanco.
   - **`admin` / `12345678` (Planificador MRO · Ecopetrol):** acentos institucionales verde Ecopetrol (`data-theme="ecopetrol"`), logos recortados limpios con variantes claro/oscuro (`scripts/process_logos.py`), flecha `←` para volver al Login, barra lateral desplegable/colapsable (`kronos_sidebar_open`), barra superior minimalista (`Bienvenido, [Usuario]` + avatar circular + selector Claro/Oscuro), menú lateral limpio (`Inicio`, `Bodega · Materiales`, `Asistente IA`) sin botones ni footer de estado, pantalla inicial **Inicio** (`AdminHomeView.tsx`), vista **Bodega · Materiales** (`AdminMaterialsView.tsx` con filtro por **categoría**, bodega, estado, alta `+ Nuevo producto` con foto, columna **Stock / Mínimo** y modal directo `EditMaterialModal` para editar/eliminar al hacer clic) y **Asistente IA** sin panel de Top Capital; además de `ErrorBoundary` y headers `no-cache` para compatibilidad con Microsoft Edge.
   - **`usuario` / `12345678` (Encargado de Bodega · Red Econova):** acentos morado Econova (`data-theme="econova"`, `#6d28d9`), menú lateral limpio con flecha `←` superior izquierda para volver al Login, vista inicial en Bodega & Escáner QR (incluyendo botón `+ Nuevo producto` con foto por archivo o cámara y edición de foto en ficha) y Asistente IA de Bodega (con endpoints administrativos protegidos por rol `403`).
2. **Backend (`backend/app/`):**
   - `services/auth.py`: sesiones en SQLite (`sessions` + `revoked_tokens`) y tokens firmados HMAC-SHA256 stateless para compatibilidad serverless (`Bearer` / `X-Session-Token`).
   - `services/forecasting.py`: clasificación ADI/CV², clase `XYZ`, detección de `Obsoleta`, auto-calibración *one-step-ahead* (SBA, Holt amortiguado, TSB) y backtesting vs. `SMA-3` en Python puro (sin dependencias pesadas).
   - `services/optimizer.py`: cuantiles discretos exactos (**Poisson Compuesto / Binomial Negativa**), *Insurance Spares* para ítems Vitales obsoletos, stock en tránsito (`net_position`), costo de parada evitado, ahorro anual de bodega (22%), benchmark contra ERP estático (`QUIEBRE_OCULTO` / `COMPRA_EXCESIVA`), reglas oficiales Ecopetrol por clase (`A/B/C/D/E`, prioridad `B > A > C`, códigos nuevos `RCA = 10% × cantidad_instalada`, protección `A/B` contra sobre-descarte, planes `D/E` por parada/proyecto) y **Optimizador Presupuestal Knapsack MRO** (`apply_knapsack_budget`).
   - `services/data_loader.py`: ingesta de la **Base Oficial Ecopetrol** (`data/Hackathon_Datos_Reto_de_Bodegas.xlsx`, 100 SKUs · Clases A/B/C/D/E, `Historico_mensual`, `Compras` con 30.6% entrega a tiempo, `Planes` con 27 planes pendientes) más ingesta universal `.csv` / `.xlsx` en Python + `openpyxl`, con detección automática de moneda (`COP` / `USD`).
   - `services/assistant.py` & `services/exporter.py`: IA conversacional local híbrida grounded en SQLite (`kronos-local-ai` + contexto RAG en vivo para **Ollama** en `127.0.0.1:11434` o **LM Studio** en `127.0.0.1:1234/v1`, con saludos, diagnóstico completo de bodega, memoria conversacional, alertas/movimientos, proveedores, planes D/E, clases A/B/C/D/E, sobrestock y `GET /api/assistant/status`) más exportación SAP-ready `.csv` / `.xlsx` multi-hoja.
   - `services/telegram.py`: alertas automáticas HTML vía Bot API de Telegram (`@ecopetrol_hackabot`) al detectar retiros con stock bajo/crítico (`POST /api/movements`), envío manual por SKU o resumen de bodega (`/api/telegram/*`) y auto-resolución/autodetección de `Chat ID` (`getUpdates`) con persistencia en SQLite (`telegram_config`) o variables encriptadas `TELEGRAM_BOT_TOKEN` / `TELEGRAM_BOT_USERNAME` / `TELEGRAM_CHAT_ID`.
   - `db.py` y `main.py`: persistencia SQLite (`backend/repuestos.db` local y `/tmp/repuestos.db` en Vercel) con migración automática de esquema, `POST /api/dataset/load-official`, filtro `ecopetrol_class` y SPA `frontend/dist`.
3. **Datasets (`data/`):**
   - **Dataset oficial activo por defecto:** `data/Hackathon_Datos_Reto_de_Bodegas.xlsx` (100 SKUs · Clases `A:20, B:20, C:30, D:15, E:15`) + reglas de `Instructivo_Reto_Bodegas y Materiales.docx`.
   - Dataset demostrativo sintético de respaldo: `data/generate_demo_dataset.py` (24 SKUs en 3 bodegas).
4. **Frontend (`frontend/src/`) y Diseño Visual:**
   - `LoginView.tsx`: pantalla partida / degradada mitad verde/dorado (Ecopetrol) y mitad morado/blanco (Red Econova), con los dos logotipos oficiales de gran formato desde `New_logo.jpeg` (**muñequita azul grande** + emblema iguana verde/amarillo para Ecopetrol y cronómetro tecnológico morado/blanco para Econova en `frontend/public/kronos-{icon,logo}-{ecopetrol,econova}.png`), integrados en el Login (`max-height: 185px`), tarjeta hero del menú lateral (`App.tsx`), favicon dinámico (`index.html`) y Bodega QR (`WarehouseView.tsx`).
   - `PlannerView.tsx`, `PartInspector.tsx`, `BenchmarkView.tsx`, `AssistantOverstockView.tsx`, `WarehouseView.tsx`, `WhatIfPortfolioBar.tsx`, `SyntetosBoylanChart.tsx`, `DatasetUploadModal.tsx`, `QrLabelsModal.tsx`, `TelegramConfigModal.tsx`.
   - Scroll interno dedicado en todas las tablas y tarjetas largas (`styles.css`), selector de clase oficial (`B / A / C / D / E`), botón **Cargar Base Oficial (100 SKUs · A/B/C/D/E)** y botón **Volver al Login**.
   - **Adaptación móvil completa (`<= 820px`, `<= 768px`, `<= 640px`, `<= 420px`):** barra inferior fija móvil (`.mobile-bottom-nav`), drawer lateral con backdrop y cierre (`App.tsx`), tabla responsiva transformada en tarjetas sin scroll horizontal con botón **Ver detalle ↓** (`PlannerView.tsx`), simulador What-If colapsable en móvil (`WhatIfPortfolioBar.tsx`), grid KPI `2×2`, Bodega QR nativa sin marco falso en pantallas pequeñas, inputs `16px` anti-zoom iOS y modales tipo *bottom-sheet* (`index.html`, `styles.css`).
   - **Bodega unificada, Etiquetas QR específicas y Llamadas de Voz Fontumi MCP:**
     - `WarehouseView.tsx`: panel único simplificado (sin marco de teléfono simulado) con búsqueda directa en base de datos, cámara QR bajo demanda y campo numérico editable para entradas/salidas.
     - `QrLabelsModal.tsx`: selección granular de etiquetas QR por buscador, categoría, bodega y casillas individuales (además de vista previa filtrada para `@media print`).
     - `services/fontumi.py`, `FontumiCallModal.tsx`, `/api/fontumi/*` y `/api/kronos-mcp`: integración bidireccional MCP con `https://agents.fontumi.ai/mcp` (`Kronos assistant` `#24573`, llamadas `make-call` con variables de stock crítico, auto-llamada opcional al bajar a crítico en `POST /api/movements`, refresco OAuth desde `~/.mcp-auth` o token/env) más servidor MCP entrante JSON-RPC 2.0 (`get-critical-materials`, `get-material-detail`, `acknowledge-alert`) y registro global `fontumi` en `~/.gemini/config/mcp_config.json` vía `mcp-remote`.
   - **Grafo de Impacto Operativo KRONOS V2 (`services/impact_graph.py`, `ImpactGraphView.tsx`, `data/open_data_epa_cache.json`):**
     - Tablas SQLite analíticas en `db.py` (`part_taxonomy_catalog`, `assets_machines`, `asset_dependencies`, `part_asset_links`, `maintenance_schedules`, `local_suppliers_mamonal`, `environmental_open_data`, `simulation_audit_log`).
     - Grafo multicapa en Python ligero (`< 50 ms`, compatible con Vercel sin Docker): `ABASTECIMIENTO -> CATEGORIA -> SKU -> MAQUINA (SAP PM con redundancia N+1) -> PROCESO` (6 unidades Reficar + Peletizado Húmedo de Azufre + Hidrógeno Verde).
     - Cálculo explicable XAI de `IRC` (`0-100`), `RAO`, multiplicador de transición energética (`1.00/1.15/1.25`), capital congelado (`#38BDF8`), duplicados NLP, 15 proveedores locales Mamonal (`Local_Sourcing_Score`), simulador **What-If Knapsack** (`POST /api/graph/what-if`), propagación **Cascada de Fallas BFS/DFS** con reloj financiero en vivo (`POST /api/graph/simulate-failure`, `$857 COP/kWh`) y bitácora Human-in-the-Loop (`POST /api/graph/audit-decision`).
     - **Grafo de Correlaciones UI (`ImpactGraphView.tsx`, `styles.css`, `impact_graph.py`):** propagación BFS bidireccional (hacia arriba y hasta 2 saltos hacia abajo sin duplicados en `highlighted_edges`), cadenas balanceadas de 3 columnas (`Principal -> Puente -> Dependiente`), arcos curvos separados para aristas en la misma columna o recíprocas (`buildEdgeGeometry`), simulación dinámica temporal de caída progresiva de stock (`6 → 5 → ... → 0` cada `750 ms`, propagando a puentes y dependientes al llegar a `0`) con rotación multi-escenario en el botón **Simular impacto / Siguiente simulación**, y panel lateral minimalista.

## Despliegue en Producción (Vercel) y Repositorio GitHub
- **URL Pública:** `https://repuestos-a-tiempo.vercel.app`
- **Repositorio GitHub:** `https://github.com/DAVI161718/EcoHackaBot`
- **Configuración:** `vercel.json` (Vite build `frontend/dist`, rewrite `/api/(.*)` -> `/api/index.py?__vercel_path=/api/$1`, y exclusión de `/kronos-*.png` en el fallback SPA), `api/index.py` (`VercelPathRewriteMiddleware` ASGI + `includeFiles` para `backend/app/**` y `data/**`), y `requirements.txt` ligero para Python Serverless.

## Cómo Arrancar y Verificar
- Arranque unificado local (API + UI en `http://127.0.0.1:8000`): `npm start` (o `npm.cmd start` en PowerShell, o `.\start.ps1`)
- Arranque accesible en red local (LAN): `npm run start:lan`
- Pruebas backend (26 pruebas): `npm test` (o `.venv\Scripts\pytest.exe backend\tests -c backend\pytest.ini -v`)
- Typecheck y build frontend: `cd frontend; npx.cmd tsc --noEmit; npm.cmd run build`
