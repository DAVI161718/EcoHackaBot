import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { MaterialSummary } from "../types";

interface QrLabelsModalProps {
  materials: MaterialSummary[];
  onClose: () => void;
}

interface LabelEntry {
  part: MaterialSummary;
  qrUrl: string;
}

export function QrLabelsModal({ materials, onClose }: QrLabelsModalProps) {
  const [labels, setLabels] = useState<LabelEntry[]>([]);

  useEffect(() => {
    const topParts = materials.slice(0, 6);
    Promise.all(
      topParts.map(async (part) => {
        const qrUrl = await QRCode.toDataURL(part.material_id, {
          width: 160,
          margin: 1,
          color: { dark: "#00422D", light: "#FFFFFF" },
        });
        return { part, qrUrl };
      })
    )
      .then(setLabels)
      .catch(() => setLabels([]));
  }, [materials]);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Etiquetas QR imprimibles">
      <div className="modal-card">
        <div className="modal-head">
          <h2>Etiquetas QR de Estantería (Demo en Vivo)</h2>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cerrar
          </button>
        </div>

        <div className="modal-body">
          <p className="page-sub" style={{ marginTop: 0 }}>
            Códigos QR reales codificados con el <code>material_id</code> exacto del inventario activo. Escanea
            cualquiera desde otro celular o imprime esta hoja para demostrar la salida en vivo.
          </p>

          <div className="qr-labels-grid">
            {labels.map(({ part, qrUrl }) => (
              <div key={part.material_id} className="qr-print-card">
                <img src={qrUrl} alt={`Código QR ${part.material_id}`} />
                <div>
                  <span className="mono-tag">{part.material_id}</span>
                  <h3 style={{ margin: "2px 0 4px" }}>{part.nombre}</h3>
                  <div className="mono-coord" style={{ display: "inline-block", marginBottom: 4 }}>
                    {part.ubicacion}
                  </div>
                  <div className="mono-subtle">
                    {part.bodega} · {part.matrix_label}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="modal-foot">
          <span className="mono-subtle">Mostrando los {labels.length} repuestos de mayor prioridad</span>
          <div style={{ display: "flex", gap: 10 }}>
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cerrar
            </button>
            <button type="button" className="btn-primary" onClick={() => window.print()}>
              Imprimir Etiquetas
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
