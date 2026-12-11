import type { MaterialSummary } from "../types";

interface BulkActionBarProps {
  selectedMaterials: MaterialSummary[];
  isAdmin: boolean;
  onClearSelection: () => void;
  onExportCsv: () => void;
  onBulkFontumiCall: () => void;
  onFilterInGraph: () => void;
}

export function BulkActionBar({
  selectedMaterials,
  isAdmin,
  onClearSelection,
  onExportCsv,
  onBulkFontumiCall,
  onFilterInGraph,
}: BulkActionBarProps) {
  if (selectedMaterials.length < 2) return null;

  return (
    <div className="bulk-action-bar" role="region" aria-label="Acciones en lote">
      <div className="bulk-action-count">
        <strong>{selectedMaterials.length}</strong> materiales seleccionados
        <button type="button" className="bulk-clear-link" onClick={onClearSelection}>
          Limpiar
        </button>
      </div>
      <div className="bulk-action-buttons">
        <button type="button" className="btn-secondary btn-sm" onClick={onExportCsv}>
          Exportar selección (CSV)
        </button>
        <button type="button" className="btn-primary btn-sm" onClick={onBulkFontumiCall}>
          Alerta grupal Fontumi
        </button>
        {isAdmin && (
          <button type="button" className="btn-secondary btn-sm" onClick={onFilterInGraph}>
            Filtrar en Grafo
          </button>
        )}
      </div>
    </div>
  );
}
