import { useState } from "react";
import { inspectDatasetFiles, loadOfficialDataset, resetDemoDataset, uploadDatasetFiles } from "../api";
import type { DatasetInfo, DatasetInspectResponse } from "../types";

interface DatasetUploadModalProps {
  onClose: () => void;
  onDatasetUpdated: (dataset: DatasetInfo, message: string) => void;
}

const TARGET_FIELDS: Array<{ key: string; label: string }> = [
  { key: "material_id", label: "ID / SKU del Material" },
  { key: "nombre", label: "Nombre / Descripción" },
  { key: "categoria", label: "Categoría / Familia" },
  { key: "stock_actual", label: "Stock Actual" },
  { key: "stock_transito", label: "Stock en Tránsito (opcional)" },
  { key: "lead_time_dias", label: "Lead Time (días)" },
  { key: "costo_unitario", label: "Costo Unitario" },
  { key: "costo_parada_dia", label: "Costo Parada / Día (opcional)" },
  { key: "criticidad", label: "Criticidad (V/E/D o Alta/Media/Baja)" },
  { key: "bodega", label: "Bodega / Planta" },
  { key: "tag_equipo", label: "Tag de Equipo (opcional)" },
  { key: "ubicacion", label: "Ubicación Física (opcional)" },
];

export function DatasetUploadModal({ onClose, onDatasetUpdated }: DatasetUploadModalProps) {
  const [catalogFile, setCatalogFile] = useState<File | null>(null);
  const [consFile, setConsFile] = useState<File | null>(null);
  const [datasetName, setDatasetName] = useState("");
  const [inspection, setInspection] = useState<DatasetInspectResponse | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleInspect = async () => {
    if (!catalogFile) return;
    setLoading(true);
    setError(null);
    try {
      const info = await inspectDatasetFiles(catalogFile, consFile);
      setInspection(info);
      setMapping(info.suggested_mapping || {});
      if (!datasetName) {
        setDatasetName(catalogFile.name.replace(/\.(csv|xlsx|xls)$/i, ""));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inspeccionando archivos.");
    } finally {
      setLoading(false);
    }
  };

  const handleUpload = async () => {
    if (!catalogFile) return;
    setLoading(true);
    setError(null);
    try {
      const res = await uploadDatasetFiles(catalogFile, consFile, mapping, datasetName);
      onDatasetUpdated(
        res.dataset,
        `Dataset '${res.dataset.name}' cargado: ${res.dataset.total_skus} SKUs procesados con Croston-SBA y ABC×VED.`
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error procesando dataset.");
    } finally {
      setLoading(false);
    }
  };

  const handleResetDemo = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await resetDemoDataset();
      onDatasetUpdated(res.dataset, "Dataset demostrativo Ecopetrol (24 SKUs) restaurado.");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error restaurando demo.");
    } finally {
      setLoading(false);
    }
  };

  const handleLoadOfficial = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await loadOfficialDataset();
      onDatasetUpdated(
        res.dataset,
        `Base Oficial Hackathon cargada: ${res.dataset.total_skus} SKUs (Clases A/B/C/D/E).`
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error cargando base oficial.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Cargar dataset de Ecopetrol">
      <div className="modal-card">
        <div className="modal-head">
          <h2>Cargar Dataset de Ecopetrol (CSV / Excel)</h2>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cerrar
          </button>
        </div>

        <div className="modal-body">
          <p className="page-sub" style={{ marginTop: 0 }}>
            Sube un archivo Excel multi-hoja (<code>.xlsx</code> con Catálogo y Consumos) o dos archivos{" "}
            <code>.csv</code>. El sistema mapea columnas automáticamente y recalcula pronóstico e inventario en
            segundos.
          </p>

          <div className="file-drop-grid">
            <div className="file-box">
              <strong>1. Catálogo o Archivo Principal (.csv / .xlsx)</strong>
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                onChange={(e) => {
                  setCatalogFile(e.target.files?.[0] || null);
                  setInspection(null);
                }}
              />
              <span className="mono-subtle">
                {catalogFile ? catalogFile.name : "Requerido (ej. demo_ecopetrol_repuestos.xlsx)"}
              </span>
            </div>

            <div className="file-box">
              <strong>2. Histórico de Consumos (.csv opcional)</strong>
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                onChange={(e) => {
                  setConsFile(e.target.files?.[0] || null);
                  setInspection(null);
                }}
              />
              <span className="mono-subtle">
                {consFile ? consFile.name : "Opcional si ya viene en hoja o columnas del Excel"}
              </span>
            </div>
          </div>

          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <input
              type="text"
              value={datasetName}
              onChange={(e) => setDatasetName(e.target.value)}
              placeholder="Nombre del dataset (ej. Refinería Cartagena Oficial)"
              style={{
                flex: 1,
                minWidth: 220,
                height: 36,
                border: "1px solid var(--border-strong)",
                borderRadius: "var(--radius-sm)",
                padding: "0 10px",
                background: "var(--surface)",
                color: "var(--ink-1)",
              }}
            />
            <button
              type="button"
              className="btn-secondary"
              disabled={!catalogFile || loading}
              onClick={() => void handleInspect()}
            >
              Inspeccionar Columnas
            </button>
          </div>

          {error && <div className="impact-alert is-danger">{error}</div>}

          {inspection && (
            <div>
              <h3 style={{ marginBottom: 8 }}>
                Mapeo automático detectado ({inspection.detected_mode})
                {inspection.sheets.length > 0 ? ` · Hojas: ${inspection.sheets.join(", ")}` : ""}
              </h3>
              {inspection.warnings.length > 0 && (
                <div className="impact-alert is-warning" style={{ marginBottom: 10 }}>
                  {inspection.warnings.join(" · ")}
                </div>
              )}
              <div className="mapping-grid">
                {TARGET_FIELDS.map((tf) => (
                  <div key={tf.key} className="mapping-row">
                    <label>{tf.label}</label>
                    <select
                      value={mapping[tf.key] || ""}
                      onChange={(e) =>
                        setMapping((prev) => ({ ...prev, [tf.key]: e.target.value }))
                      }
                    >
                      <option value="">-- Automático / No disponible --</option>
                      {inspection.catalog_columns.map((col) => (
                        <option key={col} value={col}>
                          {col}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="modal-foot">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn-gold"
              disabled={loading}
              onClick={() => void handleLoadOfficial()}
            >
              Cargar Base Oficial (100 SKUs · A/B/C/D/E)
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={loading}
              onClick={() => void handleResetDemo()}
            >
              Demo 24 SKUs
            </button>
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={!catalogFile || loading}
              onClick={() => void handleUpload()}
            >
              {loading ? "Procesando IA..." : "Procesar y Cargar al Sistema"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
