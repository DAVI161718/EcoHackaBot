# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

delegated: Vista previa estática servida en localhost con Node.js (HTML/CSS/JS puro sin dependencias externas para arranque inmediato) mientras se define el stack de producción (evaluando Rust/Axum vs Python/FastAPI para el motor de cálculo y Next.js para el frontend).

## Users

- **Planificador de inventarios y jefe de bodega (Ecopetrol S.A.):** prioriza qué repuesto pedir, cuánto pedir y antes de qué fecha para evitar quiebres operativos y reducir capital inmovilizado por sobrestock.
- **Administrador de bodega y responsables de mantenimiento / operación:** consultan en piso o desde el celular la ubicación exacta (bodega / pasillo / fila / estante), especificaciones técnicas, y simulan el impacto de retirar un repuesto antes de confirmar su salida (incluyendo lectura QR por cámara).

## Product Purpose

Anticipar qué materiales y repuestos críticos necesitará la operación industrial de Ecopetrol, priorizarlos según su criticidad operativa e impacto económico (ABC × VED), y mantener el inventario justo para que nunca falten piezas críticas ni sobre capital inmovilizado en bodega.

## Positioning

A diferencia de un sistema de bodega tradicional que solo registra existencias o un tablero meramente visual, conecta la operación física de piso (ubicación exacta, ficha técnica, chequeo de criticidad antes de retirar) directamente con un motor predictivo (demanda regular e intermitente Croston/SBA) y optimización por criticidad que entrega órdenes accionables: qué pedir, cuánto y cuándo.

## Operating Context

- Reto 3 (*Repuestos a tiempo*) de Hackathon · Startup Week (Cartagena) para **Ecopetrol S.A.**
- Entorno operativo industrial (bodegas de refinería/planta y oficina de planificación de materiales).
- Requiere compatibilidad con flujos ERP/SAP (exportación CSV/Excel) y uso dual: escritorio para el planificador y vista móvil/cámara QR en piso de bodega.

## Capabilities and Constraints

- **Vista previa actual (alcance explícito del usuario):** maqueta visual interactiva de navegación/pestañas sin lógica de backend ni conexión a dataset real todavía (esperando entrega del dataset oficial de Ecopetrol).
- **Restricciones del reto:** evitar soluciones que solo digitalicen datos sin recomendaciones accionables o que ignoren la criticidad operativa de los materiales.
- **Inferred:** uso de datos demostrativos sintéticos inspirados en repuestos industriales de refinería (etiquetados claramente como vista de demostración previa al dataset).

## Brand Commitments

- Identidad cromática institucional de **Ecopetrol S.A.** (verde institucional, amarillo/dorado energético, grises/pizarra técnicos y semáforos claros de criticidad operativa).

## Evidence on Hand

- Ficha oficial del Reto 3: `WhatsApp Image 2026-12-10 at 5.46.46 PM.jpeg`
- Especificación maestra aprobada: `docs/superpowers/specs/2026-12-10-repuestos-a-tiempo-ecopetrol-design.md`
- Dataset oficial de Ecopetrol: pendiente de entrega (no inventar métricas de clientes ni ahorros reales de producción; todo dato mostrado en la maqueta es demostrativo).

## Product Principles

1. **Acción antes que adorno:** cada pantalla responde qué hacer (qué pedir, dónde está ubicado, qué riesgo genera retirar una unidad).
2. **Criticidad visible en todo momento:** un repuesto vital para continuidad operativa nunca se mezcla sin distinción con consumibles comunes.
3. **Dos caras, una verdad:** el retiro en piso de bodega y la bandeja del planificador hablan el mismo idioma en tiempo real.
4. **Cero fricción operativa:** el operario en bodega opera desde su celular sin hardware especial; el planificador exporta directo a su flujo de compras.
