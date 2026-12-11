# Diseño: Rediseño Minimalista Blanco + Modo Oscuro Grafito (KRONOS MRO)

**Fecha:** 2026-12-11  
**Estado:** Implementado y verificado  
**Alcance:** Frontend (`frontend/index.html`, `frontend/src/types.ts`, `frontend/src/components/ThemeToggle.tsx`, `frontend/src/App.tsx`, `frontend/src/components/LoginView.tsx`, `frontend/src/styles.css` y componentes con gráficas SVG/inputs).

## Decisiones Tomadas

1. **Minimalismo total en modo claro (por defecto):**
   - Menú lateral (`.side-rail`), fondo del Login (`.login-shell`) y área de trabajo usan superficies blancas y neutras (`#ffffff`, `#fafafa`, `#f5f6f8`) con bordes finos (`#e6e8ec`).
   - Los colores institucionales (**verde Ecopetrol** `#006837` para `admin` y **morado Econova** `#6d28d9` para `usuario`) se aplican únicamente en acentos sutiles: botón primario, enlace activo lateral, badges, focus rings y franja superior de `3px` en el Login.
2. **Modo oscuro grafito/pizarra neutro (estilo Linear/Vercel):**
   - Activable con el botón Sol/Luna (`ThemeToggle`) ubicado en la esquina superior derecha del Login y en la barra superior (`topbar`) de la app.
   - Inicia siempre en modo claro (`light`) por defecto si el usuario no ha elegido preferencia; persiste en `localStorage` (`kronos_color_mode`) con script síncrono anti-flash en `index.html`.
3. **Arquitectura ortogonal de tokens:**
   - `data-theme="ecopetrol" | "econova"` controla el acento de marca (`--brand`, `--brand-hover`, `--brand-ink`, `--brand-soft`, `--brand-soft-border`).
   - `data-mode="light" | "dark"` controla superficies, textos, bordes, estados semánticos y variables de gráficas SVG (`--chart-*`).
   - Los logos PNG con fondo blanco mantienen placa clara (`#f8fafc`) en modo oscuro, y las tarjetas/etiquetas QR (`.qr-label-card`, `.qr-print-card`) conservan fondo `#ffffff` con alto contraste para escaneo con cámara e impresión.

## Archivos Creados y Editados

- `frontend/index.html`: `<meta name="theme-color" content="#ffffff">` + script anti-flash para `data-mode`.
- `frontend/src/types.ts`: tipo `ColorMode = "light" | "dark"`.
- `frontend/src/components/ThemeToggle.tsx`: botón accesible Sol/Luna reutilizable.
- `frontend/src/App.tsx`: estado `colorMode`, sincronización de `data-mode`, `localStorage`, `theme-color` y botón en `.topbar-actions`.
- `frontend/src/components/LoginView.tsx`: esquina superior con `ThemeToggle`, `.login-logo-frame` y franja superior dinámica según rol.
- `frontend/src/styles.css`: sistema completo de tokens `light`/`dark`, barra lateral minimalista, Login neutro, formularios nativos con `color-scheme` y soporte responsivo.
- `frontend/src/components/PartInspector.tsx`, `SyntetosBoylanChart.tsx`, `BenchmarkView.tsx`, `DatasetUploadModal.tsx`, `TelegramConfigModal.tsx`, `WarehouseView.tsx`: migración de hexadecimales fijos a variables CSS para soporte completo en modo oscuro (y `onJumpToWarehouse` opcional en `PartInspector` para uso en modal).
- `frontend/src/components/AdminHomeView.tsx`: dashboard inicial de bienvenida para `admin` con resumen interactivo (Total, Críticos, Preventivos, Sobrestock), accesos rápidos a **Bodega · Materiales** y **Asistente IA**, y lista de atención prioritaria.
- `frontend/src/components/AdminMaterialsView.tsx`: vista minimalista de **Bodega · Materiales** para `admin` con tabla única, buscador/filtros discretos y modal de detalle bajo demanda al hacer clic en una fila (reemplaza al antiguo Panel del Planificador).
- `scripts/process_logos.py` + `frontend/public/kronos-logo-*-dark.png`: recorte limpio con *color unmixing* desde `New_logo.jpeg` eliminando huecos blancos (entre piernas de la mascota, sombra de botas, interior del cronómetro y letras `KRONOS` / `MRO`), más variantes nativas `-dark.png` para modo oscuro.
- `vercel.json`, `frontend/vite.config.ts`, `frontend/index.html`, `frontend/src/components/ErrorBoundary.tsx`, `frontend/src/main.tsx`, `frontend/src/api.ts`: corrección de pantalla blanca en Edge (`Cache-Control: no-cache` en `/` e `/index.html`, build `target: ["es2020", "edge88", ...]`, recuperación automática ante chunks obsoletos, `ErrorBoundary` global y timeout `15s` en `fetch`).
- `frontend/src/components/AssistantOverstockView.tsx`: removido el panel **Top Capital Inmovilizado (Sobrestock)**; vista centrada de **Asistente IA**.
- `frontend/src/App.tsx`, `frontend/src/components/LoginView.tsx`, `frontend/src/styles.css`: menú lateral desplegable/colapsable en escritorio y móvil (`sidebarOpen` en `localStorage`), selector de logos claro/oscuro y botón flecha `←` visible incluso con la barra colapsada.

## Verificaciones

- `cd frontend; npx.cmd tsc --noEmit; npm.cmd run build`: exit code 0, bundle generado en `frontend/dist/`.
- `.\.venv\Scripts\pytest.exe backend\tests -c backend\pytest.ini -v`: 23/23 pruebas pasaron.
- `impeccable.cmd detect --json frontend/src/styles.css frontend/src/App.tsx frontend/src/components/AssistantOverstockView.tsx frontend/src/components/ErrorBoundary.tsx`: `[]` (0 hallazgos).
