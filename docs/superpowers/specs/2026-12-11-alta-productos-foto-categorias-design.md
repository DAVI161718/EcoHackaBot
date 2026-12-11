# Diseño: Alta de Productos con Foto, Filtro por Categoría y Reglas Oficiales Ecopetrol

**Fecha:** 2026-12-11  
**Estado:** Aprobado para implementación  

## Alcance
1. **Registro de productos nuevos para `admin` y `usuario` (bodeguero):**
   - Endpoint `POST /api/materials` abierto a ambos roles autenticados (`admin` y `warehouse`).
   - Formulario modal `CreateMaterialModal` accesible desde **Bodega · Materiales** (Admin) y **Bodega & Escáner QR** (Bodeguero).
   - Campos alineados a `Instructivo_Reto_Bodegas y Materiales.docx` y `Hackathon_Datos_Reto_de_Bodegas.xlsx`: SKU (manual o autogenerado), Nombre, Categoría/Familia (`Mecánico`, `Eléctrico`, `Instrumentación`, `Válvulas`, `Consumibles` o nueva), Clase oficial (`A/B/C/D/E`), Tipo de código (`Nuevo` / `Existente`), Cantidad instalada (para calcular `RCA = 10% × cantidad_instalada` en códigos nuevos `A/B/C`), Bodega, Ubicación, Unidad, Stock inicial, Lead Time y Costo unitario.
2. **Foto del producto (archivo o cámara en vivo):**
   - Modo **Subir imagen** y modo **Tomar foto** con `getUserMedia` + `<canvas>` en la misma página.
   - Compresión automática en cliente (`<= 640px` JPEG) guardada en `materials.image_data` (`PATCH /api/materials/{sku}/photo` para actualizar fotos existentes).
   - Visualización en tabla (miniatura), detalle de Admin y ficha móvil del Bodeguero.
3. **Filtro por categoría en la tabla:**
   - Parámetro `category` en `GET /api/dashboard` y selector `Todas las categorías` en `AdminMaterialsView.tsx`.
4. **Base oficial en Vercel:**
   - Corregir `.vercelignore` (`/Hackathon_Datos_Reto_de_Bodegas.xlsx` en lugar de `Hackathon_Datos_Reto_de_Bodegas.xlsx`) para que `data/Hackathon_Datos_Reto_de_Bodegas.xlsx` (100 SKUs) se incluya en Vercel.

## Edición, Eliminación y Claridad en Tabla (Actualización)
- `PUT /api/materials/{sku}` y `DELETE /api/materials/{sku}` en `backend/app/main.py` + `db.py` (`update_material_in_db`, `delete_material_in_db`).
- `frontend/src/components/EditMaterialModal.tsx`: modal limpio de edición (todos los campos + foto por archivo o cámara) y eliminación con confirmación inline al hacer clic en cualquier fila de `AdminMaterialsView.tsx` (reemplaza la vista técnica de `PartInspector`).
- Columna de la tabla renombrada a **Stock / Mínimo** para lectura inmediata.
