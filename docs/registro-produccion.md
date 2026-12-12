# Registro de Producción · KRONOS MRO

## 2026-12-11 · Grafo de Correlación entre Materiales y Remoción de Estimaciones Monetarias

### Decisiones implementadas
1. **Grafo de Correlación de Materiales (`backend/app/services/impact_graph.py`, `frontend/src/components/ImpactGraphView.tsx`):**
   - Tabla SQLite `material_correlations` (`backend/app/db.py`) para relaciones `Material <-> Material` (`MONTAJE_CONJUNTO`, `COMPLEMENTO_MANTENIMIENTO`, `EQUIPO_COMPARTIDO`, `SUSTITUTO_TECNICO`) con `required_qty`, `note` y soporte manual (`is_manual`).
   - Seeding automático por rol físico de montaje (ej. tuberías/válvulas → tornillería/pernos, juntas/empaques, actuadores; bombas → sellos mecánicos, rodamientos, pernos) y equipo compartido, más hook automático al crear nuevos materiales (`POST /api/materials`) o recargar datasets.
   - Endpoints `POST /api/graph/correlations` y `DELETE /api/graph/correlations/{corr_id}` protegidos para rol `admin`.
   - Vista `ImpactGraphView.tsx` reconstruida con:
     - **Mapa de Correlaciones:** vista general o centrada en un material foco, inspección de materiales requeridos vs materiales que dependen de él, formulario inline `+ Vincular material`, y simulación operativa de bloqueo/faltantes sin montos monetarios.
     - **Simulador de Montaje:** evaluación de kits completos vs bloqueados por cantidad a montar (`1–20`) y retraso de proveedor (`+0–60d`), exportación CSV de lista de montaje (sin precios) y guardado de escenario.
     - **Depuración MDM:** detección de duplicados por similitud técnica y stock combinado, sin cifras de ahorro estimado.
2. **Remoción de estimaciones de precios fuera de Pre-Órdenes:**
   - Eliminadas cifras de `Capital congelado`, `Lucro cesante`, `Riesgo evitado`, `Riesgo residual`, `Ahorro estimado` y `Capital inmovilizado` de `impact_graph.py`, `ImpactGraphView.tsx`, `assistant.py`, `OrdersScenariosView.tsx` (pestaña `Escenarios`) y `AdminHomeView.tsx`.
   - **Pre-Órdenes (`OrdersScenariosView.tsx` → pestaña `Pre-órdenes` y exportación SAP `.csv`/`.xlsx`)** conserva `Costo estimado`.

### Archivos modificados / creados
- `backend/app/db.py`
- `backend/app/schemas.py`
- `backend/app/services/impact_graph.py`
- `backend/app/services/assistant.py`
- `backend/app/main.py`
- `backend/tests/test_api.py`
- `frontend/src/types.ts`
- `frontend/src/api.ts`
- `frontend/src/components/ImpactGraphView.tsx`
- `frontend/src/components/OrdersScenariosView.tsx`
- `frontend/src/components/AdminHomeView.tsx`
- `frontend/src/styles.css`
- `docs/superpowers/specs/2026-12-11-grafo-correlacion-materiales-design.md`
- `docs/superpowers/plans/2026-12-11-grafo-correlacion-materiales-plan.md`

### Verificaciones ejecutadas (post-edición)
- `.venv\Scripts\pytest.exe backend\tests -c backend\pytest.ini -v` → **27 passed** in 6.19s.
- `cd frontend; npx.cmd tsc --noEmit; npm.cmd run build` → **exit 0** (`vite build` → `frontend/dist/`).
- Búsqueda `rg` de frases de estimación de pérdidas en `ImpactGraphView.tsx`, `OrdersScenariosView.tsx`, `AdminHomeView.tsx`, `AssistantOverstockView.tsx`, `impact_graph.py` y `assistant.py` → **0 coincidencias**.


## 2026-12-11 · Fix de visibilidad inmediata al registrar productos (Admin + Vercel Blob)

### Causa raíz identificada
1. **Sincronización Vercel Blob entre instancias (`backend/app/services/blob_sync.py`, `backend/app/main.py`):** `_PULL_COOLDOWN_SECONDS = 1.0` evitaba que una segunda instancia serverless hiciera `GET` a Vercel Blob justo después de `POST /api/materials`, devolviendo la BD anterior en el `GET /api/dashboard` inmediato. Además, si fallaba transitoriamente un `pull` en arranque en frío, `load_demo_dataset_if_needed` podía sobrescribir la BD en Blob con la semilla inicial, y faltaban cabeceras `Cache-Control: no-store` en `/api/*`.
2. **Ordenamiento en BD (`backend/app/db.py`):** los productos nuevos con stock saludable (`status = ok`, `risk_index` bajo) quedaban enterrados en posiciones intermedias/bajas de la tabla (ej. fila 65 de 101) tras el orden por `risk_index DESC`.
3. **Estado React y filtros (`frontend/src/App.tsx`, `frontend/src/api.ts`, `frontend/src/components/AdminMaterialsView.tsx`):** `onCreated` no limpiaba `searchQuery`, llamaba `refreshDashboard()` antes de aplicar los resets de filtros (race condition con cierres viejos) y descartaba el `MaterialSummary` + `kpis` ya confirmados por `POST /api/materials`.

### Archivos modificados
- `backend/app/services/blob_sync.py` (alcance por petición HTTP vía `ContextVar` en lugar de cooldown de 1s, detección explícita de 404 vs error, reintento y logs de error en `stderr`).
- `backend/app/db.py` (columna `created_at` en `materials` con migración automática `ALTER TABLE`, poblada en `create_material_in_db`, y ordenamiento priorizando productos creados recientemente).
- `backend/app/schemas.py` y `frontend/src/types.ts` (campo `created_at`).
- `backend/app/main.py` y `vercel.json` (scope de sync por petición, protección contra sobrescritura de Blob en cold start, cabeceras `Cache-Control: no-store`).
- `frontend/src/api.ts` (`cache: "no-store"` en `fetch`), `frontend/src/App.tsx` (actualización optimista inmediata desde `MaterialCreateResponse`, reset de `searchQuery` y overrides explícitos + secuencia anti-race `fetchSeqRef`), `frontend/src/components/AdminMaterialsView.tsx` y `frontend/src/styles.css` (insignia `Nuevo`).
- `backend/tests/test_api.py` (2 pruebas de regresión nuevas).
- **Protocolo Vercel Blob v13 (`backend/app/services/blob_sync.py`):** al revisar los logs en vivo (`HTTP Error 400: Bad Request` en `PUT`), se detectó que el cliente REST usaba `https://blob.vercel-storage.com` y `x-access: private` en lugar del protocolo oficial v13 de `@vercel/blob` (`https://vercel.com/api/blob/?pathname=...`, `x-vercel-blob-access: private`, `x-vercel-blob-store-id`, parsing de `etag` desde el JSON de respuesta y `?cache=0` en lecturas privadas).
- **Despliegue y verificación en vivo (`https://repuestos-a-tiempo.vercel.app`):** desplegado (`dpl_9NtYHstnbxBtpugDpoy3GMqVr28y`) y verificado end-to-end contra producción (`POST /api/materials` -> `GET /api/dashboard` inmediato con nuevo producto en posición `0` -> `DELETE /api/materials/{sku}` -> `GET /api/dashboard` limpio).


## 2026-12-11 · Migración a base de datos remota Neon PostgreSQL en Vercel

### Decisión de arquitectura
- Para eliminar por completo la dependencia de SQLite local en `/tmp/repuestos.db` (efímero entre lambdas y despliegues en Vercel), se aprovisionó **Neon Serverless PostgreSQL** (`kronos-mro-pg`, plan `free_v3`, región `iad1`) directamente conectado al proyecto Vercel `repuestos-a-tiempo` (`DATABASE_URL` / `POSTGRES_URL`).
- Se mantiene SQLite local para desarrollo offline y pruebas unitarias (`pytest`), y cuando `DATABASE_URL` / `POSTGRES_URL` está presente, el backend opera directamente contra PostgreSQL remoto sin sincronización por archivos Blob.

### Archivos creados y modificados
- `backend/app/db_pg.py` (nuevo): adaptador `PgCompatConnection` sobre `psycopg[binary]>=3.2.0` (`prepare_threshold=None` para compatibilidad con pooler PgBouncer de Neon) con traducción transparente de `PRAGMA table_info`, `AUTOINCREMENT`, `REAL` → `DOUBLE PRECISION`, `INSERT OR IGNORE` → `ON CONFLICT DO NOTHING`, `RETURNING <pk>` para `lastrowid`, `executemany`, `executescript` y filas compatibles con acceso por clave e índice (`PgRow`).
- `backend/app/db.py`: selección automática de Neon PostgreSQL en `get_connection()`, bloqueo consultivo `pg_advisory_lock(948271)` en `init_db()` y reemplazo de `rowid` por `material_id` + microsegundos en `created_at` para ordenamiento portable.
- `backend/app/main.py`, `backend/app/services/auth.py`, `backend/app/services/blob_sync.py`, `requirements.txt`: `pg_advisory_lock(948272)` al sembrar el dataset oficial en arranque en frío, omisión de DDL repetida tras inicializar esquema en el proceso, desactivación de sync por Blob cuando hay PostgreSQL remoto y dependencia `psycopg[binary]>=3.2.0`.
- `backend/tests/test_db_pg.py` (nuevo): pruebas unitarias del traductor SQL, `PgRow`, `executemany` y semántica transaccional de `PgCompatConnection`.

### Verificación ejecutada
- `.venv\Scripts\pytest.exe backend\tests -c backend\pytest.ini -v` → **32 passed** in 4.59s.
- `cd frontend; npx.cmd tsc --noEmit; npm.cmd run build` → exit 0.
- Despliegue en Vercel (`npx.cmd vercel --prod --yes` → `dpl_8Tt3G2dVYrkG8tS5XDdxqL1rtK5J` en `https://repuestos-a-tiempo.vercel.app`) y validación en vivo contra Neon PostgreSQL:
  - `/api/health` (`total: 100`), `POST /api/materials` (`MAT-NEON-VERIFY`, `kpis_total: 101`), `GET /api/dashboard` (`dash top: MAT-NEON-VERIFY`, `total: 101`), `GET /api/graph` (`graph nodes: 24`, `edges: 44`), `POST /api/assistant/query` (`ok: True`), `DELETE /api/materials/MAT-NEON-VERIFY` y `GET /api/dashboard` posterior (`total: 100`).

## 2026-12-11 · Simplificación de columna Stock (sin Stock vs. Mínimo / barra)
- En [AdminMaterialsView.tsx](file:///C:/Users/juand/Desktop/Hackaton/frontend/src/components/AdminMaterialsView.tsx) y [AdminHomeView.tsx](file:///C:/Users/juand/Desktop/Hackaton/frontend/src/components/AdminHomeView.tsx) se eliminó la comparación `Stock vs. Mínimo`, la barra de progreso y la cifra `/ ROP` en tabla, tarjetas móviles y lista de Inicio, mostrando únicamente `Hay X unidades` (con unidad correspondiente cuando no es `UND`).
- Ajuste en [AdminMaterialsView.tsx](file:///C:/Users/juand/Desktop/Hackaton/frontend/src/components/AdminMaterialsView.tsx) y [AdminHomeView.tsx](file:///C:/Users/juand/Desktop/Hackaton/frontend/src/components/AdminHomeView.tsx): la columna **Stock** muestra únicamente el número (`stock_actual`).
