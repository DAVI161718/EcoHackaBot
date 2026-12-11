# DESIGN.md — KRONOS MRO (Repuestos a Tiempo)

## Mode & Surface Direction
- **Mode:** Operate (industrial MRO inventory planning, warehouse QR operations, impact topology).
- **Theme Architecture:**
  - `data-mode="light"` (default): crisp white `#ffffff` surfaces, subtle `#fafafa` / `#f5f6f8` layers, `1px` borders `#e6e8ec`, ink `#111318` / `#4b5262` / `#6b7280`.
  - `data-mode="dark"`: graphite/slate `#0d0f12` ground, `#14171c` surface, `#1b1f26` muted surface, `#262b35` border, ink `#f3f5f8` / `#a9b2c1` / `#7c8698`.
  - `data-theme="ecopetrol"`: institutional green `#006837` (dark `#047857` / `#34d399` ink) for Ecopetrol MRO planner.
  - `data-theme="econova"`: purple `#6d28d9` (dark `#7c3aed` / `#c4b5fd` ink) for Red Econova warehouse operator.
- **Accent Restraint:** Brand colors only on primary CTAs, active nav states, focus rings, and selected states. Semantic status tokens (`danger`, `warn`, `ok`, `info`) strictly for stock/operational health.

## Typography & Scale
- **Sans:** `"Public Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
- **Mono:** `"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace` (used strictly for SKUs, coordinates, tabular figures, and financial tickers).
- **Scale:** `h1: 22px (700)`, `h2: 15px (700)`, `body: 14px`, `table/controls: 13px`, `meta: 12px`. Mobile inputs use `16px` to prevent iOS auto-zoom.

## Layout & Breakpoints
- **Desktop (`> 900px`):** `240px` collapsible side rail + `52px` sticky topbar + max-width `1440px` workspace (`24px` padding).
- **Tablet / Narrow Desktop (`<= 1120px`):** 2-column grids collapse cleanly to `1fr` or `2×2` KPI grids.
- **Mobile (`<= 900px`):** Slide-over navigation drawer + `52px` topbar (max 3 controls) + `4`-button fixed bottom bar (`56px + safe-area-inset-bottom`).
- **Phone (`<= 640px`):** Tables render as scannable card lists (`.sku-mobile-card` / `[data-label]` grid), secondary filters collapse under a toggle button, modals dock as bottom sheets.
