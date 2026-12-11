"""Genera recortes limpios con transparencia real (sin halos blancos) desde New_logo.jpeg."""
from __future__ import annotations

from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC_IMG = ROOT / "New_logo.jpeg"
OUT_DIR = ROOT / "frontend" / "public"
VERIFY_PATH = Path(
    r"C:\Users\juand\.gemini\antigravity-cli\brain\02680e0a-e37b-429e-9442-0a6109545207\scratch\logo_verify.png"
)


def flood_fill_bg(
    rgb: np.ndarray,
    bg: np.ndarray,
    seed_mask: np.ndarray,
    tol_main: float = 24.0,
    shadow_y_min: int | None = None,
) -> np.ndarray:
    """BFS 4-conectado desde seed_mask sobre pixeles compatibles con el fondo."""
    h, w, _ = rgb.shape
    dist = np.linalg.norm(rgb - bg, axis=2)

    # También permite remover sombra neutra clara debajo de las botas
    cmin = rgb.min(axis=2)
    cmax = rgb.max(axis=2)
    sat = cmax - cmin
    neutral_light = (cmin >= 198.0) & (sat <= 24.0)

    eligible = dist <= tol_main
    if shadow_y_min is not None:
        ys = np.arange(h)[:, None]
        eligible = eligible | ((ys >= shadow_y_min) & neutral_light)

    visited = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()

    sy, sx = np.where(seed_mask & eligible)
    for y, x in zip(sy.tolist(), sx.tolist()):
        visited[y, x] = True
        q.append((y, x))

    while q:
        y, x = q.popleft()
        if y > 0 and not visited[y - 1, x] and eligible[y - 1, x]:
            visited[y - 1, x] = True
            q.append((y - 1, x))
        if y + 1 < h and not visited[y + 1, x] and eligible[y + 1, x]:
            visited[y + 1, x] = True
            q.append((y + 1, x))
        if x > 0 and not visited[y, x - 1] and eligible[y, x - 1]:
            visited[y, x - 1] = True
            q.append((y, x - 1))
        if x + 1 < w and not visited[y, x + 1] and eligible[y, x + 1]:
            visited[y, x + 1] = True
            q.append((y, x + 1))

    return visited


def unmix_edges(
    rgb: np.ndarray, bg_mask: np.ndarray, bg: np.ndarray, t_low: float = 14.0, t_high: float = 52.0
) -> np.ndarray:
    """Suaviza bordes adyacentes al fondo y elimina franjas blancas via color unmixing."""
    h, w, _ = rgb.shape
    rgba = np.zeros((h, w, 4), dtype=np.float32)
    rgba[..., :3] = rgb
    rgba[..., 3] = np.where(bg_mask, 0.0, 255.0)

    # Detectar píxeles de primer plano a distancia <= 2 del fondo
    near1 = np.zeros((h, w), dtype=bool)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dy == 0 and dx == 0:
                continue
            shifted = np.roll(np.roll(bg_mask, dy, axis=0), dx, axis=1)
            near1 |= shifted
    near2 = near1.copy()
    for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
        near2 |= np.roll(np.roll(near1, dy, axis=0), dx, axis=1)
    edge_band = (~bg_mask) & near2

    dist = np.linalg.norm(rgb - bg, axis=2)
    ys, xs = np.where(edge_band)
    for y, x in zip(ys.tolist(), xs.tolist()):
        d = dist[y, x]
        if d <= t_low:
            rgba[y, x, 3] = 0.0
        elif d < t_high:
            a = (d - t_low) / (t_high - t_low)
            a_safe = max(a, 0.12)
            unmixed = np.clip((rgb[y, x] - (1.0 - a_safe) * bg) / a_safe, 0.0, 255.0)
            rgba[y, x, :3] = unmixed
            rgba[y, x, 3] = a * 255.0

    # Cero RGB donde alpha == 0
    rgba[rgba[..., 3] < 1.0] = 0.0
    return rgba


def process_mascot_zone(rgb: np.ndarray, bg: np.ndarray) -> np.ndarray:
    """Recorta la mascota y estrella preservando el casco blanco."""
    h, w, _ = rgb.shape
    dist = np.linalg.norm(rgb - bg, axis=2)

    seed = np.zeros((h, w), dtype=bool)
    seed[0, :] = True
    seed[-1, :] = True
    seed[:, 0] = True
    seed[:, -1] = True

    # Semillas en huecos cerrados debajo del cuello (entre piernas, brazos, laptop, estrella)
    # y > 130 en coordenadas locales (~y > 380 en imagen completa) nunca toca el casco ni los ojos.
    hole_zone = np.zeros((h, w), dtype=bool)
    hole_zone[135:, :] = True
    seed |= hole_zone & (dist <= 16.0)

    # Zona inferior debajo de tobillos para sombra del piso
    bg_mask = flood_fill_bg(rgb, bg, seed, tol_main=24.0, shadow_y_min=int(h * 0.85))
    return unmix_edges(rgb, bg_mask, bg, t_low=16.0, t_high=50.0)


def process_text_emblem_zone(
    rgb: np.ndarray, bg: np.ndarray, pill_y0: int
) -> np.ndarray:
    """Recorta emblema, KRONOS, subtitulo y pildora eliminando huecos internos."""
    h, w, _ = rgb.shape
    dist = np.linalg.norm(rgb - bg, axis=2)

    # En emblema + letras KRONOS + MRO (arriba de la píldora), cualquier pixel cercano al fondo es fondo
    # (limpia instantáneamente huecos dentro de R, O, P, A, E, D y cronómetro).
    # En la banda de la píldora (y >= pill_y0), usamos flood-fill exterior para preservar el relleno suave de la píldora.
    rgba = np.zeros((h, w, 4), dtype=np.float32)

    # 1. Banda superior (emblema + KRONOS + MRO):
    top_rgb = rgb[:pill_y0]
    top_dist = dist[:pill_y0]
    t_low, t_high = 22.0, 44.0
    alpha_top = np.clip((top_dist - t_low) / (t_high - t_low), 0.0, 1.0)

    # Unmixing para anti-aliasing limpio sin halo blanco
    a_safe = np.maximum(alpha_top[..., None], 0.20)
    unmixed_top = np.clip((top_rgb - (1.0 - a_safe) * bg) / a_safe, 0.0, 255.0)
    rgba[:pill_y0, :, :3] = np.where(alpha_top[..., None] >= 0.99, top_rgb, unmixed_top)
    rgba[:pill_y0, :, 3] = alpha_top * 255.0

    # 2. Banda de píldora ANALITICA PRESCRIPTIVA (termina antes de las barras de color):
    bot_rgb = rgb[pill_y0:]
    bh, bw, _ = bot_rgb.shape
    seed = np.zeros((bh, bw), dtype=bool)
    seed[0, :] = True
    seed[-1, :] = True
    seed[:, 0] = True
    seed[:, -1] = True
    bot_bg = flood_fill_bg(bot_rgb, bg, seed, tol_main=20.0)
    rgba[pill_y0:] = unmix_edges(bot_rgb, bot_bg, bg, t_low=14.0, t_high=32.0)

    # Limpiar cualquier resto por debajo de la píldora (las 3 barras de muestra de paleta)
    pill_end_local = pill_y0 + 48
    if pill_end_local < h:
        rgba[pill_end_local:, :, :] = 0.0

    rgba[rgba[..., 3] < 2.0] = 0.0
    return rgba


def trim_rgba(rgba: np.ndarray, pad: int = 6) -> np.ndarray:
    ys, xs = np.where(rgba[..., 3] > 6)
    if len(ys) == 0:
        return rgba
    y0 = max(0, int(ys.min()) - pad)
    y1 = min(rgba.shape[0], int(ys.max()) + 1 + pad)
    x0 = max(0, int(xs.min()) - pad)
    x1 = min(rgba.shape[1], int(xs.max()) + 1 + pad)
    return rgba[y0:y1, x0:x1]


def make_square_icon(rgba: np.ndarray, size: int = 196, pad: int = 12) -> Image.Image:
    trimmed = trim_rgba(rgba, pad=2)
    pil_src = Image.fromarray(np.clip(trimmed, 0, 255).astype(np.uint8), "RGBA")
    inner = size - 2 * pad
    pil_src.thumbnail((inner, inner), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ox = (size - pil_src.width) // 2
    oy = (size - pil_src.height) // 2
    canvas.paste(pil_src, (ox, oy), pil_src)
    return canvas


def make_dark_variant(
    rgba: np.ndarray,
    text_x0: int,
    kronos_y0: int,
    kronos_y1: int,
    sub_y0: int,
    sub_y1: int,
    theme: str,
) -> np.ndarray:
    """Aclara las letras oscuras de KRONOS y subtitulo para lectura nitida en fondo grafito."""
    out = rgba.copy()
    rgb = out[..., :3]
    alpha = out[..., 3]

    # Zona KRONOS (manteniendo los detalles amarillos en ecopetrol)
    k_rgb = rgb[kronos_y0:kronos_y1, text_x0:]
    k_a = alpha[kronos_y0:kronos_y1, text_x0:]
    lum = 0.299 * k_rgb[..., 0] + 0.587 * k_rgb[..., 1] + 0.114 * k_rgb[..., 2]

    if theme == "ecopetrol":
        # No tocar los destellos amarillo/dorado (R > 160 y G > 130 y B < 110)
        is_gold = (k_rgb[..., 0] > 160) & (k_rgb[..., 1] > 130) & (k_rgb[..., 2] < 110)
        mask_k = (k_a > 6) & (~is_gold)
        k_rgb[mask_k] = np.array([74.0, 222.0, 128.0])  # #4ade80 uniforme sin halo
    else:
        mask_k = k_a > 6
        k_rgb[mask_k] = np.array([196.0, 181.0, 253.0])  # #c4b5fd uniforme sin halo

    # Zona subtitulo MRO · REPUESTOS A TIEMPO
    s_rgb = rgb[sub_y0:sub_y1, text_x0:]
    s_a = alpha[sub_y0:sub_y1, text_x0:]
    mask_s = s_a > 6
    s_rgb[mask_s] = np.array([226.0, 232.0, 240.0])  # #e2e8f0 uniforme sin halo

    return out


def process_panel(
    full_rgb: np.ndarray,
    panel_box: tuple[int, int, int, int],
    split_x_top: int,
    split_x_bot: int,
    split_y: int,
    pill_y: int,
    emblem_y1: int,
    theme: str,
) -> tuple[Image.Image, Image.Image, Image.Image]:
    px0, py0, px1, py1 = panel_box
    panel = full_rgb[py0:py1, px0:px1]
    ph, pw, _ = panel.shape

    # Muestrear fondo real en la esquina superior izquierda limpia del panel
    bg = np.median(panel[20:60, 4:24], axis=(0, 1))

    # Mascara de zona mascota vs zona texto+emblema en coordenadas locales del panel
    split_y_loc = split_y - py0
    x_top_loc = split_x_top - px0
    x_bot_loc = split_x_bot - px0

    # Recortamos dos sub-imagenes limpias y las componemos en el lienzo del panel
    mascot_w = max(x_top_loc, x_bot_loc) + 4
    mascot_rgba = process_mascot_zone(panel[:, :mascot_w], bg)

    text_x0 = min(x_top_loc, x_bot_loc) - 4
    text_rgba = process_text_emblem_zone(
        panel[:, text_x0:], bg, pill_y0=(pill_y - py0)
    )

    combined = np.zeros((ph, pw, 4), dtype=np.float32)
    # Poner primero texto/emblema desde text_x0
    combined[:, text_x0:] = text_rgba

    # Poner mascota respetando la frontera exacta por fila
    for y in range(ph):
        limit_x = x_top_loc if y < split_y_loc else x_bot_loc
        # Solo copiar donde hay alpha de mascota
        m_row = mascot_rgba[y, :limit_x]
        has_m = m_row[:, 3] > 0
        combined[y, :limit_x][has_m] = m_row[has_m]

    # Icono (solo emblema superior derecho, antes de KRONOS)
    emblem_local_y1 = emblem_y1 - py0
    icon_rgba = text_rgba[:emblem_local_y1, (x_top_loc - text_x0):]
    icon_img = make_square_icon(icon_rgba, size=196, pad=12)

    # Variante modo oscuro sobre el mismo combined sin recortar todavía para usar coords absolutas
    kronos_y0 = 480 - py0
    kronos_y1 = 536 - py0
    sub_y0 = 536 - py0
    sub_y1 = 562 - py0
    combined_dark = make_dark_variant(
        combined,
        text_x0=text_x0,
        kronos_y0=kronos_y0,
        kronos_y1=kronos_y1,
        sub_y0=sub_y0,
        sub_y1=sub_y1,
        theme=theme,
    )

    # Recortar ambas con exactamente el mismo bounding box para alinear 1:1
    ys, xs = np.where(combined[..., 3] > 6)
    y0 = max(0, int(ys.min()) - 6)
    y1 = min(ph, int(ys.max()) + 7)
    x0 = max(0, int(xs.min()) - 6)
    x1 = min(pw, int(xs.max()) + 7)

    light_img = Image.fromarray(
        np.clip(combined[y0:y1, x0:x1], 0, 255).astype(np.uint8), "RGBA"
    )
    dark_img = Image.fromarray(
        np.clip(combined_dark[y0:y1, x0:x1], 0, 255).astype(np.uint8), "RGBA"
    )
    return light_img, dark_img, icon_img


def main() -> None:
    im = Image.open(SRC_IMG).convert("RGB")
    full_rgb = np.array(im, dtype=np.float32)

    eco_light, eco_dark, eco_icon = process_panel(
        full_rgb,
        panel_box=(80, 245, 622, 672),
        split_x_top=332,
        split_x_bot=286,
        split_y=476,
        pill_y=561,
        emblem_y1=475,
        theme="ecopetrol",
    )
    ecn_light, ecn_dark, ecn_icon = process_panel(
        full_rgb,
        panel_box=(706, 245, 1248, 672),
        split_x_top=956,
        split_x_bot=914,
        split_y=476,
        pill_y=561,
        emblem_y1=475,
        theme="econova",
    )

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    eco_light.save(OUT_DIR / "kronos-logo-ecopetrol.png", optimize=True)
    eco_dark.save(OUT_DIR / "kronos-logo-ecopetrol-dark.png", optimize=True)
    eco_icon.save(OUT_DIR / "kronos-icon-ecopetrol.png", optimize=True)

    ecn_light.save(OUT_DIR / "kronos-logo-econova.png", optimize=True)
    ecn_dark.save(OUT_DIR / "kronos-logo-econova-dark.png", optimize=True)
    ecn_icon.save(OUT_DIR / "kronos-icon-econova.png", optimize=True)

    # Hoja de verificación visual sobre blanco (#ffffff) y grafito (#111418)
    VERIFY_PATH.parent.mkdir(parents=True, exist_ok=True)
    vw = max(eco_light.width, ecn_light.width) * 2 + 90
    vh = max(eco_light.height, ecn_light.height) * 2 + 90
    sheet = Image.new("RGB", (vw, vh), (255, 255, 255))
    # Mitad inferior oscura (#111418)
    dark_half = Image.new("RGB", (vw, vh // 2), (17, 20, 24))
    sheet.paste(dark_half, (0, vh // 2))

    sheet.paste(eco_light, (25, 25), eco_light)
    sheet.paste(ecn_light, (eco_light.width + 60, 25), ecn_light)
    sheet.paste(eco_dark, (25, vh // 2 + 25), eco_dark)
    sheet.paste(ecn_dark, (eco_dark.width + 60, vh // 2 + 25), ecn_dark)
    sheet.save(VERIFY_PATH)
    print("Logos generados:", eco_light.size, ecn_light.size, "Verify:", VERIFY_PATH)


if __name__ == "__main__":
    main()
