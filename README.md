# KRONOS MRO — Repuestos a Tiempo

> *"El tiempo es relativo, pero nunca debe dejarse perder."*

**Plataforma inteligente para la gestión preventiva de repuestos y bodegas industriales.**  
Proyecto desarrollado para el **Reto 3 · Startup Week Cartagena (Ecopetrol S.A. · Reficar · Red Econova)**.

- **Aplicación en vivo:** [repuestos-a-tiempo.vercel.app](https://repuestos-a-tiempo.vercel.app)

---

## ¿Qué problema resolvemos?

Imagina que mañana falla una máquina crítica en planta, el equipo técnico corre a bodega y descubre que el repuesto no está disponible o que falta una pieza indispensable para montarlo (como un sello, empaque o tornillería).

- **Paradas muy costosas:** una sola hora de planta detenida puede llegar a costar hasta **$64 millones de pesos**.
- **Falta de avisos oportunos:** cuando un repuesto clave baja a niveles peligrosos en bodega, muchas veces nadie se entera hasta que ya es tarde.
- **Entregas tardías de proveedores:** con apenas **30.6%** de entregas a tiempo según los datos históricos del reto, trabajar con promedios fijos deja a la planta expuesta a quiebres silenciosos.
- **Materiales dormidos o duplicados:** mientras faltan piezas urgentes, otras bodegas acumulan inventario sin movimiento o tienen el mismo material registrado con distintos nombres.

---

## ¿Qué es KRONOS MRO?

**KRONOS** es un **inventario virtual inteligente que vigila tus bodegas las 24 horas del día**, conectando cada repuesto con las piezas que necesita para su montaje, con los equipos de planta y con el nivel real de riesgo operativo.

Todo funciona desde cualquier navegador o celular, **sin necesitar lectores costosos ni hacer cambios traumáticos en los sistemas actuales de la empresa**.

---

## ¿Qué puede hacer la plataforma?

### 1. Inicio y panorama general de bodegas
- Muestra de un vistazo cuántos materiales están en estado **Crítico**, **Preventivo**, **Óptimo**, **En tránsito** o con **Sobrestock**.
- Resume la salud de cada bodega y destaca las alertas activas que requieren atención inmediata.

### 2. Bodega inteligente con escáner QR desde el celular
- **Sin equipos caros:** cualquier operario abre la cámara de su teléfono y escanea la etiqueta QR del estante o repuesto.
- **Ubicación física exacta:** indica pasillo, fila y estante donde está guardado el material, junto con sus especificaciones y fotografía.
- **Validación antes de retirar:** al registrar una salida o entrada, el sistema advierte al instante si ese movimiento dejará el repuesto en nivel crítico y calcula cuánto se debe pedir.
- **Etiquetas QR imprimibles:** permite seleccionar materiales específicos por categoría o bodega e imprimir sus etiquetas listas para pegar en estantería.
- **Alta y edición con foto:** permite registrar nuevos repuestos o actualizar existencias y fotos directamente desde el celular o computador.

### 3. Grafo de Correlaciones y Simulador de Impacto en Cascada
- **Mapa visual de dependencias:** muestra qué repuestos dependen de otros para poder montarse o mantenerse (por ejemplo, una bomba o tubería junto con sus sellos, juntas y pernos).
- **Simulación dinámica en tiempo real:** al presionar **Simular impacto**, los materiales principales van reduciendo su disponibilidad paso a paso hasta llegar a cero; en ese instante se activan en cadena los materiales puente y dependientes conectados, permitiendo recorrer distintos escenarios y anticipar qué montajes quedarían bloqueados.
- **Simulador de montaje por kits:** evalúa si hay existencias completas para intervenir una o varias unidades considerando retrasos de entrega.
- **Depuración de duplicados:** detecta materiales muy parecidos en el catálogo para consolidar sus existencias en un solo código.

### 4. Alertas proactivas por Llamada de Voz y Telegram
- **Llamada telefónica automática:** si un repuesto crítico baja a punto de agotarse, el asistente de voz de KRONOS puede llamar automáticamente al responsable para informarle qué material falta, en qué bodega está y qué cantidad se necesita reponer, con opción de transferir con un asesor.
- **Notificaciones a Telegram:** envía alertas instantáneas al canal o chat configurado cuando un retiro en bodega deja el inventario bajo su mínimo recomendado.

### 5. Asistente IA en lenguaje natural
- Responde preguntas cotidianas como *"¿Cómo va la bodega hoy?"*, *"¿Dónde está este repuesto?"*, *"¿Qué materiales están críticos?"* o *"¿Qué pasa con los proveedores y planes pendientes?"*.
- Permite saltar directamente a la ficha del material consultado.

### 6. Órdenes sugeridas, escenarios y carga desde Excel
- Genera recomendaciones claras de reposición indicando **qué pedir, cuánto pedir y en qué plazo hacerlo**, listas para descargar en Excel o CSV.
- Permite cargar fácilmente catálogos e históricos propios desde archivos de Excel o CSV, o alternar con un clic entre la base oficial del reto y la base demostrativa.

### 7. Dos perfiles de uso y diseño claro/oscuro
- **Planificador MRO (Ecopetrol):** acceso completo al tablero ejecutivo, gestión de materiales, grafo de correlaciones, simulación de escenarios, órdenes, asistente y configuración de alertas.
- **Encargado de Bodega (Red Econova):** vista enfocada en la operación diaria de bodega, escaneo QR, registro de entradas/salidas, creación de productos con foto, órdenes y asistente.
- Interfaz limpia adaptable a **computador y celular**, con selector rápido entre **modo claro** y **modo oscuro**.

---

## Validado con los datos reales del reto

La plataforma ya está probada y lista para un piloto en **Reficar**, validada con el libro oficial del reto:
- **100 materiales oficiales** distribuidos en las cinco clasificaciones del reto (**Clases A, B, C, D y E**).
- **27 planes de mantenimiento pendientes** integrados en el análisis de reposición.
- **30.6% de cumplimiento histórico en entregas**, incorporado para proteger los repuestos críticos contra demoras de suministro.

---

## Cómo probar la plataforma en vivo

1. Ingresa a **[repuestos-a-tiempo.vercel.app](https://repuestos-a-tiempo.vercel.app)**.
2. Inicia sesión con cualquiera de los dos perfiles de demostración:
   - **Planificador MRO (Ecopetrol):** usuario `admin` · contraseña `12345678`
   - **Encargado de Bodega (Red Econova):** usuario `usuario` · contraseña `12345678`
3. Explora el **Inicio**, registra un movimiento o escanea un código en **Bodega · Materiales**, prueba la cascada en **Grafo & Simulador** o pregúntale al **Asistente IA**.

---

## Equipo — Talento Cartagenero

- **Alejandro Escudero**
- **David Diaz**
- **Juan Cantillo**
- **Isaac Ayola**
