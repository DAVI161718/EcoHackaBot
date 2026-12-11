import { useCallback, useEffect, useState } from "react";
import {
  ackAlert,
  exportPurchaseOrdersUrl,
  fetchCurrentUser,
  fetchDashboard,
  fetchTelegramConfig,
  getAuthToken,
  logout,
  setAuthToken,
} from "./api";
import { AssistantOverstockView } from "./components/AssistantOverstockView";
import { DatasetUploadModal } from "./components/DatasetUploadModal";
import { LoginView } from "./components/LoginView";
import { PlannerView } from "./components/PlannerView";
import { QrLabelsModal } from "./components/QrLabelsModal";
import { TelegramConfigModal } from "./components/TelegramConfigModal";
import { ThemeToggle } from "./components/ThemeToggle";
import { WarehouseView } from "./components/WarehouseView";
import type { AlertRecord, ColorMode, DashboardResponse, LoginResponse, UserProfile } from "./types";

type ViewId = "planner" | "warehouse" | "assistant";

export function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [colorMode, setColorMode] = useState<ColorMode>(() => {
    try {
      return localStorage.getItem("kronos_color_mode") === "dark" ? "dark" : "light";
    } catch {
      return "light";
    }
  });

  const [activeView, setActiveView] = useState<ViewId>("planner");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [warehouse, setWarehouse] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [ecopetrolClass, setEcopetrolClass] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedSku, setSelectedSku] = useState<string>("");

  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [showTelegramModal, setShowTelegramModal] = useState(false);
  const [telegramActive, setTelegramActive] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout((window as unknown as { __toastTimer?: number }).__toastTimer);
    (window as unknown as { __toastTimer?: number }).__toastTimer = window.setTimeout(() => {
      setToast(null);
    }, 3800);
  }, []);

  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      setAuthReady(true);
      return;
    }
    fetchCurrentUser()
      .then((profile) => {
        setUser(profile);
        setActiveView(profile.role === "warehouse" ? "warehouse" : "planner");
      })
      .catch(() => {
        setAuthToken(null);
        setUser(null);
      })
      .finally(() => {
        setAuthReady(true);
      });
  }, []);

  useEffect(() => {
    const theme = user?.theme || "ecopetrol";
    document.documentElement.setAttribute("data-theme", theme);
    const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (favicon) {
      favicon.href =
        theme === "econova" ? "/kronos-icon-econova.png" : "/kronos-icon-ecopetrol.png";
    }
  }, [user?.theme]);

  useEffect(() => {
    document.documentElement.setAttribute("data-mode", colorMode);
    try {
      localStorage.setItem("kronos_color_mode", colorMode);
    } catch {
      // ignore storage failure
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute("content", colorMode === "dark" ? "#0d0f12" : "#ffffff");
    }
  }, [colorMode]);

  const toggleColorMode = useCallback(() => {
    setColorMode((prev) => (prev === "dark" ? "light" : "dark"));
  }, []);

  const refreshDashboard = useCallback(async () => {
    if (!user) return;
    try {
      const data = await fetchDashboard({
        warehouse,
        status: activeView === "planner" && user.role === "admin" ? statusFilter : "all",
        q: searchQuery,
        ecopetrol_class: activeView === "planner" && user.role === "admin" ? ecopetrolClass : "ALL",
      });
      setDashboard(data);
      setError(null);
      setSelectedSku((prev) => {
        if (prev && data.materials.some((m) => m.material_id === prev)) {
          return prev;
        }
        return data.materials[0]?.material_id || "";
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error conectando con la API");
    } finally {
      setLoading(false);
    }
  }, [user, warehouse, statusFilter, ecopetrolClass, searchQuery, activeView]);

  useEffect(() => {
    if (user) {
      setLoading(true);
      void refreshDashboard();
      if (user.role === "admin") {
        fetchTelegramConfig()
          .then((cfg) => setTelegramActive(cfg.configured && cfg.enabled))
          .catch(() => setTelegramActive(false));
      }
    }
  }, [user, refreshDashboard]);

  const handleAuthenticated = (session: LoginResponse) => {
    const profile: UserProfile = {
      username: session.username,
      role: session.role,
      display_name: session.display_name,
      theme: session.theme,
    };
    setUser(profile);
    setActiveView(profile.role === "warehouse" ? "warehouse" : "planner");
    setStatusFilter("all");
    notify(`Sesión iniciada como ${profile.display_name}`);
  };

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setDashboard(null);
    setMobileMenuOpen(false);
  };

  const handleAckAlert = async (alertId: number) => {
    try {
      await ackAlert(alertId);
      await refreshDashboard();
      notify("Alerta marcada como revisada.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo cerrar la alerta.");
    }
  };

  const handleMovementCommitted = (alert: AlertRecord | null, msg: string) => {
    notify(alert ? `${msg} · Se envió alerta al Planificador.` : msg);
    void refreshDashboard();
  };

  const handleJumpToWarehouse = (sku: string) => {
    setSelectedSku(sku);
    setActiveView("warehouse");
  };

  const handleJumpFromAssistant = (sku: string) => {
    setSelectedSku(sku);
    if (user?.role === "admin") {
      setStatusFilter("all");
      setActiveView("planner");
    } else {
      setActiveView("warehouse");
    }
  };

  if (!authReady) {
    return (
      <div className="login-shell">
        <p className="panel-meta">Verificando sesión activa...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        colorMode={colorMode}
        onToggleColorMode={toggleColorMode}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const isAdmin = user.role === "admin";
  const isEconova = user.theme === "econova";
  const kpis = dashboard?.kpis;
  const materials = dashboard?.materials || [];
  const currency = dashboard?.dataset.currency || kpis?.currency || "COP";

  return (
    <div className="app-shell">
      {mobileMenuOpen && (
        <div
          className="mobile-drawer-backdrop"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside className={`side-rail ${mobileMenuOpen ? "is-open" : ""}`} aria-label="Navegación principal">
        <div className="brand-lockup brand-lockup-hero">
          <button
            type="button"
            className="mobile-close-btn rail-close-floating"
            aria-label="Cerrar menú"
            onClick={() => setMobileMenuOpen(false)}
          >
            ✕
          </button>
          <div className="rail-hero-card">
            <img
              src={isEconova ? "/kronos-logo-econova.png" : "/kronos-logo-ecopetrol.png"}
              alt="Logo KRONOS MRO"
              className="rail-hero-logo"
            />
          </div>
          <div className="brand-text" style={{ width: "100%", textAlign: "center" }}>
            <span className="brand-title">
              {isEconova ? "KRONOS · Bodega Econova" : "KRONOS · Ecopetrol MRO"}
            </span>
            <span className="brand-org">
              {isEconova ? "Red Econova · Bodega Inteligente" : "Ecopetrol S.A. · Repuestos a Tiempo"}
            </span>
          </div>
        </div>

        <nav className="rail-nav">
          {isAdmin && (
            <button
              className={`rail-link ${activeView === "planner" ? "is-active" : ""}`}
              onClick={() => {
                setActiveView("planner");
                setMobileMenuOpen(false);
              }}
              type="button"
            >
              <svg
                className="nav-icon"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="3" width="7" height="9" rx="1.5" />
                <rect x="14" y="3" width="7" height="5" rx="1.5" />
                <rect x="14" y="12" width="7" height="9" rx="1.5" />
                <rect x="3" y="16" width="7" height="5" rx="1.5" />
              </svg>
              <span>Panel del Planificador</span>
              <span className="rail-badge">{kpis?.critical_count ?? 0}</span>
            </button>
          )}

          <button
            className={`rail-link ${activeView === "warehouse" ? "is-active" : ""}`}
            onClick={() => {
              setActiveView("warehouse");
              setMobileMenuOpen(false);
            }}
            type="button"
          >
            <svg
              className="nav-icon"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 7V5a2 2 0 0 1 2-2h2" />
              <path d="M17 3h2a2 2 0 0 1 2 2v2" />
              <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
              <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
              <rect x="7" y="7" width="4" height="4" />
              <rect x="13" y="7" width="4" height="4" />
              <rect x="7" y="13" width="4" height="4" />
              <path d="M13 13h4v4h-4z" />
            </svg>
            <span>Bodega &amp; Escáner QR</span>
          </button>

          <button
            className={`rail-link ${activeView === "assistant" ? "is-active" : ""}`}
            onClick={() => {
              setActiveView("assistant");
              setMobileMenuOpen(false);
            }}
            type="button"
          >
            <svg
              className="nav-icon"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              <path d="M8 10h8" />
              <path d="M8 14h5" />
            </svg>
            <span>{isAdmin ? "Asistente IA & Sobrestock" : "Asistente IA de Bodega"}</span>
          </button>

          <button
            className="rail-secondary-btn"
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setShowQrModal(true);
            }}
          >
            Generar Etiquetas QR Demo
          </button>

          {isAdmin && (
            <button
              className="rail-secondary-btn"
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setShowTelegramModal(true);
              }}
              style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}
            >
              <span>Alertas Telegram</span>
              <span className="rail-badge" style={{ fontSize: 10 }}>
                {telegramActive ? "ON" : "OFF"}
              </span>
            </button>
          )}
        </nav>

        <div className="rail-footer">
          <div className="user-session-card">
            <div className="user-session-top">
              <span className="facility-label">Sesión activa ({user.username})</span>
              <span className="user-role-pill">{isAdmin ? "Admin" : "Bodega"}</span>
            </div>
            <span className="user-name-line">{user.display_name}</span>
            <button type="button" className="logout-btn" onClick={() => void handleLogout()}>
              Volver al Login
            </button>
          </div>

          <div className="facility-box">
            <span className="facility-label">Dataset activo ({currency})</span>
            <strong className="facility-name">
              {dashboard?.dataset.name || "Cargando..."}
            </strong>
            <span className="facility-meta">
              {kpis ? `${kpis.total_skus} SKUs · ${dashboard?.warehouses.length || 0} bodegas` : "Conectando"}
            </span>
          </div>
          <div className="live-pill">
            <span className="pulse-dot" aria-hidden="true" />
            <span>
              {dashboard?.dataset.source_type === "uploaded"
                ? "Dataset Oficial Cargado"
                : "Motor KRONOS MRO · SQLite"}
            </span>
          </div>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="mobile-menu-btn"
              type="button"
              aria-label="Abrir menú"
              onClick={() => setMobileMenuOpen((v) => !v)}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            </button>
            <div className="search-field">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar repuesto por SKU, nombre, pasillo o equipo (ej. Válvula, PAS-C)..."
              />
            </div>
          </div>

          <div className="topbar-actions">
            <select
              className="plant-select"
              aria-label="Seleccionar bodega"
              value={warehouse}
              onChange={(e) => setWarehouse(e.target.value)}
            >
              <option value="ALL">Todas las bodegas ({dashboard?.warehouses.length || 0})</option>
              {(dashboard?.warehouses || []).map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>

            {isAdmin && (
              <>
                <button
                  className="btn-secondary topbar-upload-btn"
                  type="button"
                  onClick={() => setShowUploadModal(true)}
                >
                  Cargar Dataset Ecopetrol
                </button>

                <a
                  className="btn-secondary topbar-export-csv"
                  href={exportPurchaseOrdersUrl("csv", warehouse)}
                  download="ecopetrol_preordenes_sap.csv"
                >
                  CSV SAP
                </a>

                <a
                  className="btn-primary topbar-export-xlsx"
                  href={exportPurchaseOrdersUrl("xlsx", warehouse)}
                  download="ecopetrol_preordenes_sap.xlsx"
                >
                  Exportar Pre-Orden SAP (.xlsx)
                </a>
              </>
            )}

            <ThemeToggle mode={colorMode} onToggle={toggleColorMode} />

            <span className="topbar-session-pill" title={user.display_name}>
              <strong>{user.username}</strong>
            </span>

            <button
              type="button"
              className="topbar-login-btn"
              onClick={() => void handleLogout()}
            >
              Volver al Login
            </button>
          </div>
        </header>

        {loading && !dashboard ? (
          <main className="view-container">
            <p className="panel-meta">Iniciando motor KRONOS MRO (SBA, Binomial Negativa y ABC-XYZ×VED)...</p>
          </main>
        ) : error ? (
          <main className="view-container">
            <div className="impact-alert is-danger">
              <strong>Error de conexión con el backend:</strong> {error}
            </div>
          </main>
        ) : dashboard && kpis ? (
          <>
            {activeView === "planner" && isAdmin && (
              <PlannerView
                materials={materials}
                allCount={kpis.total_skus}
                kpis={kpis}
                warehouse={warehouse}
                alerts={dashboard.alerts}
                activeFilter={statusFilter}
                onFilterChange={setStatusFilter}
                classFilter={ecopetrolClass}
                onClassFilterChange={setEcopetrolClass}
                selectedSku={selectedSku}
                onSelectSku={setSelectedSku}
                onAckAlert={(id) => void handleAckAlert(id)}
                onJumpToWarehouse={handleJumpToWarehouse}
              />
            )}

            {activeView === "warehouse" && (
              <WarehouseView
                materials={materials}
                selectedSku={selectedSku}
                theme={user.theme}
                onSelectSku={setSelectedSku}
                onMovementCommitted={handleMovementCommitted}
                onOpenQrLabels={() => setShowQrModal(true)}
              />
            )}

            {activeView === "assistant" && (
              <AssistantOverstockView
                warehouse={warehouse}
                currency={currency}
                userRole={user.role}
                onJumpToSku={handleJumpFromAssistant}
              />
            )}
          </>
        ) : null}

        <nav className="mobile-bottom-nav" aria-label="Navegación rápida móvil">
          {isAdmin && (
            <button
              type="button"
              className={`mobile-nav-btn ${activeView === "planner" ? "is-active" : ""}`}
              onClick={() => {
                setActiveView("planner");
                setMobileMenuOpen(false);
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="7" height="9" rx="1.5" />
                <rect x="14" y="3" width="7" height="5" rx="1.5" />
                <rect x="14" y="12" width="7" height="9" rx="1.5" />
                <rect x="3" y="16" width="7" height="5" rx="1.5" />
              </svg>
              <span>Plan</span>
              {(kpis?.critical_count ?? 0) > 0 && (
                <em className="mobile-nav-badge">{kpis?.critical_count}</em>
              )}
            </button>
          )}
          <button
            type="button"
            className={`mobile-nav-btn ${activeView === "warehouse" ? "is-active" : ""}`}
            onClick={() => {
              setActiveView("warehouse");
              setMobileMenuOpen(false);
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 7V5a2 2 0 0 1 2-2h2" />
              <path d="M17 3h2a2 2 0 0 1 2 2v2" />
              <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
              <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
              <rect x="7" y="7" width="4" height="4" />
              <rect x="13" y="7" width="4" height="4" />
              <rect x="7" y="13" width="4" height="4" />
              <path d="M13 13h4v4h-4z" />
            </svg>
            <span>Bodega QR</span>
          </button>
          <button
            type="button"
            className={`mobile-nav-btn ${activeView === "assistant" ? "is-active" : ""}`}
            onClick={() => {
              setActiveView("assistant");
              setMobileMenuOpen(false);
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              <path d="M8 10h8" />
              <path d="M8 14h5" />
            </svg>
            <span>Asistente</span>
          </button>
          <button
            type="button"
            className="mobile-nav-btn"
            onClick={() => {
              setMobileMenuOpen(false);
              setShowQrModal(true);
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <rect x="4" y="4" width="16" height="16" rx="2" />
              <path d="M9 9h6v6H9z" />
            </svg>
            <span>Etiquetas</span>
          </button>
          <button
            type="button"
            className={`mobile-nav-btn ${mobileMenuOpen ? "is-active" : ""}`}
            onClick={() => setMobileMenuOpen((v) => !v)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
            <span>Menú</span>
          </button>
        </nav>
      </div>

      {showUploadModal && isAdmin && (
        <DatasetUploadModal
          onClose={() => setShowUploadModal(false)}
          onDatasetUpdated={(_ds, msg) => {
            notify(msg);
            void refreshDashboard();
          }}
        />
      )}

      {showQrModal && (
        <QrLabelsModal
          materials={materials}
          onClose={() => setShowQrModal(false)}
        />
      )}

      {showTelegramModal && isAdmin && (
        <TelegramConfigModal
          warehouse={warehouse}
          onClose={() => setShowTelegramModal(false)}
          onUpdated={(active, msg) => {
            setTelegramActive(active);
            notify(msg);
          }}
        />
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
