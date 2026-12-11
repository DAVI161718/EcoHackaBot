import { useEffect, useState } from "react";
import { postMovement } from "../api";
import type { AlertRecord, MaterialSummary } from "../types";

interface MovimientoRapidoDrawerProps {
  material: MaterialSummary;
  operatorName: string;
  onClose: () => void;
  onCommitted: (alert: AlertRecord | null, msg: string) => void;
  onOpenFontumiForSku: (sku: string) => void;
}

export function MovimientoRapidoDrawer({
  material,
  operatorName,
  onClose,
  onCommitted,
  onOpenFontumiForSku,
}: MovimientoRapidoDrawerProps) {
  const [movementType, setMovementType] = useState<"out" | "in" | "transit">("out");
  const [quantity, setQuantity] = useState<number>(1);
  const [workOrder, setWorkOrder] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedLowStock, setSavedLowStock] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const safeQty = Math.max(1, Number(quantity) || 1);
  const projectedStock =
    movementType === "out"
      ? material.stock_actual - safeQty
      : movementType === "in"
      ? material.stock_actual + safeQty
      : material.stock_actual;
  const projectedTransit =
    movementType === "transit"
      ? (material.stock_transito || 0) + safeQty
      : material.stock_transito || 0;

  const dropsBelowRop = movementType === "out" && projectedStock <= material.rop;
  const invalidOut = movementType === "out" && safeQty > material.stock_actual;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (invalidOut) {
      setError(`Stock insuficiente: disponibles ${material.stock_actual} ${material.unidad_medida}.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await postMovement({
        material_id: material.material_id,
        movement_type: movementType,
        quantity: safeQty,
        work_order: workOrder.trim() || (movementType === "transit" ? "Pedido en tránsito" : "Movimiento directo"),
        notes: notes.trim(),
        operator: operatorName,
      });
      const verb =
        movementType === "out"
          ? `Salida de ${safeQty}`
          : movementType === "in"
          ? `Entrada de ${safeQty}`
          : `En tránsito +${safeQty}`;
      onCommitted(
        res.alert_created,
        `${verb} ${material.unidad_medida} registrada en ${material.material_id}.`
      );
      if (movementType === "out" && res.updated_material.stock_actual <= res.updated_material.rop) {
        setSavedLowStock(true);
      } else {
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo registrar el movimiento.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop modal-backdrop-top" role="dialog" aria-modal="true" aria-label="Movimiento rápido de stock" onClick={onClose}>
      <div className="modal-card modal-card-sm" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <span className="mono-tag">{material.material_id}</span>
            <h2 style={{ margin: "4px 0 0" }}>Movimiento rápido de stock</h2>
            <p className="panel-meta" style={{ margin: "3px 0 0" }}>
              {material.nombre} · {material.bodega} ({material.ubicacion})
            </p>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Cerrar">
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit} className="floating-modal-form">
          <div className="drawer-body">
          <div className="drawer-stock-strip">
            <div>
              <span>Stock actual</span>
              <strong>
                {material.stock_actual} {material.unidad_medida}
              </strong>
            </div>
            <div>
              <span>Mínimo (ROP)</span>
              <strong>
                {material.rop} {material.unidad_medida}
              </strong>
            </div>
            <div>
              <span>En tránsito</span>
              <strong>{material.stock_transito || 0} uds</strong>
            </div>
          </div>

          <div className="form-field">
            <label>Tipo de movimiento</label>
            <div className="seg-toggle">
              <button
                type="button"
                className={movementType === "out" ? "is-active" : ""}
                onClick={() => setMovementType("out")}
              >
                Salida
              </button>
              <button
                type="button"
                className={movementType === "in" ? "is-active" : ""}
                onClick={() => setMovementType("in")}
              >
                Entrada
              </button>
              <button
                type="button"
                className={movementType === "transit" ? "is-active" : ""}
                onClick={() => setMovementType("transit")}
              >
                En tránsito
              </button>
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="mov-qty">Cantidad ({material.unidad_medida})</label>
            <input
              id="mov-qty"
              type="number"
              min={1}
              max={100000}
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
            />
          </div>

          <div className="form-field">
            <label htmlFor="mov-ot">Motivo / Orden de Trabajo (OT)</label>
            <input
              id="mov-ot"
              type="text"
              value={workOrder}
              onChange={(e) => setWorkOrder(e.target.value)}
              placeholder={movementType === "transit" ? "Ej. OC-45001289 / Reposición" : "Ej. OT-2026-412 / Mant. bomba"}
            />
          </div>

          <div className="form-field">
            <label htmlFor="mov-notes">Observación</label>
            <textarea
              id="mov-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notas de entrega, proveedor o novedad operativa..."
            />
          </div>

          {movementType === "transit" && (
            <div className="impact-alert impact-alert-inline is-ok">
              <span>
                Quedará en <strong>{material.stock_actual}</strong> físicos + <strong>{projectedTransit} en tránsito</strong>.
              </span>
            </div>
          )}

          {dropsBelowRop && !invalidOut && (
            <div className="impact-alert is-warn">
              <div>
                <strong>Alerta ROP:</strong> Con esta salida el stock caerá a{" "}
                <strong>{projectedStock}</strong> {material.unidad_medida} (ROP: {material.rop}).
              </div>
              <button
                type="button"
                className="btn-secondary btn-sm"
                style={{ marginTop: 8 }}
                onClick={() => {
                  onClose();
                  onOpenFontumiForSku(material.material_id);
                }}
              >
                Llamar ahora con Fontumi
              </button>
            </div>
          )}

          {savedLowStock && (
            <div className="impact-alert is-warn">
              <div>
                <strong>Movimiento guardado bajo ROP.</strong> ¿Deseas disparar la llamada de alerta por Fontumi?
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  onClick={() => {
                    onClose();
                    onOpenFontumiForSku(material.material_id);
                  }}
                >
                  Disparar alerta Fontumi
                </button>
                <button type="button" className="btn-secondary btn-sm" onClick={onClose}>
                  Cerrar
                </button>
              </div>
            </div>
          )}

          {error && <div className="impact-alert is-danger">{error}</div>}
          </div>

          <div className="modal-foot modal-foot-end">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn-primary" disabled={busy || invalidOut}>
              {busy ? "Registrando..." : "Confirmar movimiento"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
