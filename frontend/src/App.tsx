import { useCallback, useEffect, useRef, useState } from "react";
import {
  ackAlert,
  fetchCurrentUser,
  fetchDashboard,
  getAuthToken,
  logout,
  setAuthToken,
} from "./api";
import { AdminHomeView } from "./components/AdminHomeView";
import { AdminMaterialsView } from "./components/AdminMaterialsView";
import { AssistantOverstockView } from "./components/AssistantOverstockView";
import { CreateMaterialModal } from "./components/CreateMaterialModal";
import { FontumiCallModal } from "./components/FontumiCallModal";
import { ImpactGraphView } from "./components/ImpactGraphView";
import { LoginView } from "./components/LoginView";
import { OrdersScenariosView } from "./components/OrdersScenariosView";
import { QrLabelsModal } from "./components/QrLabelsModal";
import { SettingsView } from "./components/SettingsView";
import { ThemeToggle } from "./components/ThemeToggle";
import type { AlertRecord, ColorMode, DashboardResponse, LoginResponse, MaterialCreateResponse, MaterialSummary, UserProfile } from "./types";

type ViewId = "home" | "warehouse" | "graph" | "orders" | "assistant" | "settings";

const VIEW_TITLES: Record<ViewId, string> = {
  home: "Inicio",
  warehouse: "Bodega · Materiales",
  graph: "Grafo & Simulador",
  orders: "Órdenes y Escenarios",
  assistant: "Asistente IA",
  settings: "Configuración",
};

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

  const [activeView, setActiveView] = useState<ViewId>("home");
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem("kronos_sidebar_open") !== "false";
    } catch {
      return true;
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [warehouse, setWarehouse] = useState<string>("ALL");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedSku, setSelectedSku] = useState<string>("");
  const [inspectNonce, setInspectNonce] = useState<number>(0);
  const [graphHighlightSkus, setGraphHighlightSkus] = useState<string[]>([]);

  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [showQrModal, setShowQrModal] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [fontumiModalSku, setFontumiModalSku] = useState<string | null>(null);
  const [fontumiBulkSkus, setFontumiBulkSkus] = useState<string[]>([]);
  const [showFontumiModal, setShowFontumiModal] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const fetchSeqRef = useRef(0);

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
        setActiveView("home");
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

  const toggleSidebar = useCallback(() => {
    setSidebarOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("kronos_sidebar_open", String(next));
      } catch {
        // ignore storage error
      }
      return next;
    });
  }, []);

  const refreshDashboard = useCallback(
    async (overrides?: {
      warehouse?: string;
      status?: string;
      q?: string;
      category?: string;
      view?: ViewId;
    }) => {
      if (!user) return;
      const reqSeq = ++fetchSeqRef.current;
      const effView = overrides?.view ?? activeView;
      const effWarehouse = overrides?.warehouse ?? warehouse;
      const effStatus = overrides?.status ?? statusFilter;
      const effQuery = overrides?.q ?? searchQuery;
      const effCategory = overrides?.category ?? categoryFilter;
      try {
        const data = await fetchDashboard({
          warehouse: effWarehouse,
          status: effView === "warehouse" ? effStatus : "all",
          q: effView === "warehouse" ? effQuery : "",
          ecopetrol_class: "ALL",
          category: effView === "warehouse" ? effCategory : "ALL",
        });
        if (reqSeq !== fetchSeqRef.current) return;
        setDashboard(data);
        setError(null);
        setSelectedSku((prev) => {
          if (prev && data.materials.some((m) => m.material_id === prev)) {
            return prev;
          }
          return data.materials[0]?.material_id || "";
        });
      } catch (err) {
        if (reqSeq !== fetchSeqRef.current) return;
        setError(err instanceof Error ? err.message : "Error conectando con la API");
      } finally {
        if (reqSeq === fetchSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [user, warehouse, categoryFilter, statusFilter, searchQuery, activeView]
  );

  const applyCreatedMaterial = useCallback(
    (res: MaterialCreateResponse) => {
      setDashboard((prev) => {
        if (!prev) return prev;
        const remaining = prev.materials.filter(
          (m) => m.material_id !== res.material.material_id
        );
        return {
          ...prev,
          kpis: res.kpis,
          warehouses: res.warehouses,
          categories: res.categories,
          materials: [res.material, ...remaining],
        };
      });
      setWarehouse("ALL");
      setCategoryFilter("ALL");
      setStatusFilter("all");
      setSearchQuery("");
      setSelectedSku(res.material.material_id);
      notify(`Producto ${res.material.material_id} registrado correctamente.`);
      void refreshDashboard({
        warehouse: "ALL",
        category: "ALL",
        status: "all",
        q: "",
        view: activeView,
      });
    },
    [activeView, notify, refreshDashboard]
  );

  useEffect(() => {
    if (user) {
      setLoading(true);
      void refreshDashboard();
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
    setWarehouse("ALL");
    setCategoryFilter("ALL");
    setStatusFilter("all");
    setSearchQuery("");
    setActiveView(profile.role === "admin" ? "home" : "warehouse");
    notify(`Sesión iniciada como ${profile.display_name}`);
  };

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setDashboard(null);
    setWarehouse("ALL");
    setCategoryFilter("ALL");
    setStatusFilter("all");
    setSearchQuery("");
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

  const handleJumpFromAssistant = (sku: string) => {
    setSelectedSku(sku);
    setStatusFilter("all");
    setActiveView("warehouse");
    setInspectNonce((n) => n + 1);
  };

  const openFontumiSingle = (sku?: string) => {
    setFontumiBulkSkus([]);
    setFontumiModalSku(sku || null);
    setShowFontumiModal(true);
  };

  const openFontumiBulk = (skus: string[]) => {
    setFontumiBulkSkus(skus);
    setFontumiModalSku(null);
    setShowFontumiModal(true);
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

  const goTo = (v: ViewId) => {
    setActiveView(v);
    setMobileMenuOpen(false);
  };

  return (
    <div className={`app-shell ${sidebarOpen ? "" : "is-sidebar-collapsed"}`.trim()}>
      {mobileMenuOpen && (
        <div
          className="mobile-drawer-backdrop"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside className={`side-rail ${mobileMenuOpen ? "is-open" : ""}`} aria-label="Navegación principal">
        <div className="brand-lockup brand-lockup-compact">
          <div className="rail-brand-row">
            <img
              src={
                isEconova
                  ? colorMode === "dark"
                    ? "/kronos-logo-econova-dark.png"
                    : "/kronos-logo-econova.png"
                  : colorMode === "dark"
                    ? "/kronos-logo-ecopetrol-dark.png"
                    : "/kronos-logo-ecopetrol.png"
              }
              alt="Logo KRONOS MRO"
              className="rail-compact-logo"
            />
            <div className="brand-text">
              <span className="brand-title">KRONOS MRO</span>
              <span className="brand-org">
                {isEconova ? "Red Econova" : "Ecopetrol S.A."}
              </span>
            </div>
          </div>
          <button
            type="button"
            className="rail-collapse-btn"
            aria-label="Ocultar barra lateral"
            title="Ocultar barra lateral"
            onClick={toggleSidebar}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path d="M9 3v18" />
              <path d="m16 15-3-3 3-3" />
            </svg>
          </button>
          <button
            type="button"
            className="mobile-close-btn"
            aria-label="Cerrar menú"
            onClick={() => setMobileMenuOpen(false)}
          >
            ✕
          </button>
        </div>

        <nav className="rail-nav">
          <button
            className={`rail-link ${activeView === "home" ? "is-active" : ""}`}
            onClick={() => goTo("home")}
            type="button"
          >
            <svg className="nav-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
              <polyline points="9 22 9 12 15 12 15 22" />
            </svg>
            <span>Inicio</span>
          </button>

          <button
            className={`rail-link ${activeView === "warehouse" ? "is-active" : ""}`}
            onClick={() => goTo("warehouse")}
            type="button"
          >
            <svg className="nav-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M3 10h18" />
              <path d="M9 10v10" />
            </svg>
            <span>Bodega · Materiales</span>
            <span className="rail-badge">{kpis?.total_skus ?? materials.length}</span>
          </button>

          <div className="rail-divider" role="separator" />

          {isAdmin && (
            <button
              className={`rail-link ${activeView === "graph" ? "is-active" : ""}`}
              onClick={() => goTo("graph")}
              type="button"
            >
              <svg className="nav-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="5" cy="12" r="2.5" />
                <circle cx="12" cy="6" r="2.5" />
                <circle cx="12" cy="18" r="2.5" />
                <circle cx="19" cy="12" r="2.5" />
                <path d="M7.2 10.6 9.8 7.4M7.2 13.4 9.8 16.6M14.2 7.4 16.8 10.6M14.2 16.6 16.8 13.4" />
              </svg>
              <span>Grafo &amp; Simulador</span>
            </button>
          )}

          <button
            className={`rail-link ${activeView === "orders" ? "is-active" : ""}`}
            onClick={() => goTo("orders")}
            type="button"
          >
            <svg className="nav-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <line x1="16" y1="13" x2="8" y2="13" />
              <line x1="16" y1="17" x2="8" y2="17" />
            </svg>
            <span>Órdenes y Escenarios</span>
          </button>

          <button
            className={`rail-link ${activeView === "assistant" ? "is-active" : ""}`}
            onClick={() => goTo("assistant")}
            type="button"
          >
            <svg className="nav-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              <path d="M8 10h8" />
              <path d="M8 14h5" />
            </svg>
            <span>Asistente IA</span>
          </button>

          {isAdmin && (
            <>
              <div className="rail-divider" role="separator" />
              <button
                className={`rail-link ${activeView === "settings" ? "is-active" : ""}`}
                onClick={() => goTo("settings")}
                type="button"
              >
                <svg className="nav-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
                <span>Configuración</span>
              </button>
            </>
          )}
        </nav>

        <div className="rail-user-footer">
          <div className="rail-user-meta">
            <div className="topbar-avatar" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
            </div>
            <div className="topbar-welcome-text">
              <span className="topbar-welcome-title">{user.display_name}</span>
              <span className="topbar-welcome-sub">@{user.username}</span>
            </div>
          </div>
          <button
            type="button"
            className="btn-secondary btn-sm rail-logout-btn"
            onClick={() => void handleLogout()}
          >
            Cambiar cuenta
          </button>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar topbar-minimal">
          <div className="topbar-left">
            <button
              type="button"
              className="sidebar-toggle-btn"
              aria-label={sidebarOpen ? "Ocultar barra lateral" : "Mostrar barra lateral"}
              aria-expanded={sidebarOpen}
              title={sidebarOpen ? "Ocultar barra lateral" : "Mostrar barra lateral"}
              onClick={toggleSidebar}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <path d="M9 3v18" />
                {sidebarOpen ? <path d="m16 15-3-3 3-3" /> : <path d="m14 9 3 3-3 3" />}
              </svg>
            </button>
            <button
              className="mobile-menu-btn"
              type="button"
              aria-label="Abrir menú"
              onClick={() => setMobileMenuOpen((v) => !v)}
            >
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            </button>
            <span className="topbar-view-title">{VIEW_TITLES[activeView]}</span>
          </div>

          <div className="topbar-actions">
            <ThemeToggle mode={colorMode} onToggle={toggleColorMode} />
          </div>
        </header>

        {loading && !dashboard ? (
          <main className="view-container">
            <p className="panel-meta">Cargando inventario...</p>
          </main>
        ) : error ? (
          <main className="view-container">
            <div className="impact-alert is-danger">
              <strong>Error de conexión con el backend:</strong> {error}
            </div>
          </main>
        ) : dashboard && kpis ? (
          <>
            {activeView === "home" && (
              <AdminHomeView
                user={user}
                materials={materials}
                warehouses={dashboard.warehouses}
                kpis={kpis}
                alerts={dashboard.alerts}
                isAdmin={isAdmin}
                onOpenMaterials={(nextFilter) => {
                  setStatusFilter(nextFilter || "all");
                  setActiveView("warehouse");
                }}
                onOpenAssistant={() => setActiveView("assistant")}
                onOpenGraph={() => setActiveView("graph")}
                onOpenOrders={() => setActiveView("orders")}
                onOpenFontumiModal={(sku) => openFontumiSingle(sku)}
                onInspectSku={(sku) => {
                  setSelectedSku(sku);
                  setStatusFilter("all");
                  setActiveView("warehouse");
                  setInspectNonce((n) => n + 1);
                }}
                onAckAlert={(id) => void handleAckAlert(id)}
              />
            )}

            {activeView === "warehouse" && (
              <AdminMaterialsView
                materials={materials}
                totalCount={kpis.total_skus}
                warehouses={dashboard.warehouses}
                warehouse={warehouse}
                onWarehouseChange={setWarehouse}
                categories={dashboard.categories || []}
                categoryFilter={categoryFilter}
                onCategoryFilterChange={setCategoryFilter}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                statusFilter={statusFilter}
                onStatusFilterChange={setStatusFilter}
                kpis={kpis}
                alerts={dashboard.alerts}
                selectedSku={selectedSku}
                inspectRequestNonce={inspectNonce}
                isAdmin={isAdmin}
                operatorName={user.display_name}
                theme={user.theme}
                onSelectSku={setSelectedSku}
                onAckAlert={(id) => void handleAckAlert(id)}
                onMovementCommitted={handleMovementCommitted}
                onOpenFontumiModal={(sku) => openFontumiSingle(sku)}
                onOpenFontumiBulk={(skus) => openFontumiBulk(skus)}
                onFilterInGraph={(skus) => {
                  setGraphHighlightSkus(skus);
                  setActiveView("graph");
                }}
                onOpenQrLabels={() => setShowQrModal(true)}
                onOpenCreateModal={() => setShowCreateModal(true)}
                onMaterialUpdated={(msg, saved?: MaterialSummary, isNew?: boolean) => {
                  if (saved) {
                    setDashboard((prev) => {
                      if (!prev) return prev;
                      const exists = prev.materials.some(
                        (m) => m.material_id === saved.material_id
                      );
                      const nextMaterials = isNew
                        ? [saved, ...prev.materials.filter((m) => m.material_id !== saved.material_id)]
                        : exists
                          ? prev.materials.map((m) =>
                              m.material_id === saved.material_id ? saved : m
                            )
                          : [saved, ...prev.materials];
                      return { ...prev, materials: nextMaterials };
                    });
                    if (isNew) {
                      setWarehouse("ALL");
                      setCategoryFilter("ALL");
                      setStatusFilter("all");
                      setSearchQuery("");
                      setSelectedSku(saved.material_id);
                      notify(msg || `Producto ${saved.material_id} registrado correctamente.`);
                      void refreshDashboard({
                        warehouse: "ALL",
                        category: "ALL",
                        status: "all",
                        q: "",
                        view: activeView,
                      });
                      return;
                    }
                  }
                  notify(msg || "Producto actualizado.");
                  void refreshDashboard();
                }}
                onMaterialDeleted={(sku) => {
                  notify(`Producto ${sku} eliminado del inventario.`);
                  void refreshDashboard();
                }}
              />
            )}

            {activeView === "graph" && isAdmin && (
              <ImpactGraphView
                warehouses={dashboard.warehouses}
                warehouse={warehouse}
                materials={materials}
                userDisplayName={user.display_name}
                highlightSkus={graphHighlightSkus}
                onClearHighlightSkus={() => setGraphHighlightSkus([])}
                onNotify={notify}
                onOpenFontumiForSku={(sku) => openFontumiSingle(sku)}
                onMaterialsMerged={() => void refreshDashboard()}
              />
            )}

            {activeView === "orders" && (
              <OrdersScenariosView
                materials={materials}
                warehouse={warehouse}
                isAdmin={isAdmin}
                onInspectSku={(sku) => {
                  setSelectedSku(sku);
                  setActiveView("warehouse");
                  setInspectNonce((n) => n + 1);
                }}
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

            {activeView === "settings" && isAdmin && (
              <SettingsView
                warehouse={warehouse}
                dataset={dashboard.dataset}
                onNotify={notify}
                onDatasetChanged={() => void refreshDashboard()}
              />
            )}
          </>
        ) : null}

        <nav className="mobile-bottom-nav" aria-label="Navegación rápida móvil">
          <button
            type="button"
            className={`mobile-nav-btn ${activeView === "home" ? "is-active" : ""}`}
            onClick={() => goTo("home")}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
              <polyline points="9 22 9 12 15 12 15 22" />
            </svg>
            <span>Inicio</span>
          </button>

          <button
            type="button"
            className={`mobile-nav-btn ${activeView === "warehouse" ? "is-active" : ""}`}
            onClick={() => goTo("warehouse")}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M3 10h18" />
              <path d="M9 10v10" />
            </svg>
            <span>Bodega</span>
          </button>

          {isAdmin ? (
            <button
              type="button"
              className={`mobile-nav-btn ${activeView === "graph" ? "is-active" : ""}`}
              onClick={() => goTo("graph")}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="5" cy="12" r="2.5" />
                <circle cx="12" cy="6" r="2.5" />
                <circle cx="12" cy="18" r="2.5" />
                <circle cx="19" cy="12" r="2.5" />
                <path d="M7.2 10.6 9.8 7.4M7.2 13.4 9.8 16.6M14.2 7.4 16.8 10.6M14.2 16.6 16.8 13.4" />
              </svg>
              <span>Grafo</span>
            </button>
          ) : (
            <button
              type="button"
              className={`mobile-nav-btn ${activeView === "orders" ? "is-active" : ""}`}
              onClick={() => goTo("orders")}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
              </svg>
              <span>Órdenes</span>
            </button>
          )}

          <button
            type="button"
            className={`mobile-nav-btn ${activeView === "assistant" ? "is-active" : ""}`}
            onClick={() => goTo("assistant")}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
            <span>IA</span>
          </button>
        </nav>
      </div>

      {showCreateModal && (
        <CreateMaterialModal
          warehouses={dashboard?.warehouses || []}
          categories={dashboard?.categories || []}
          defaultWarehouse={warehouse}
          onClose={() => setShowCreateModal(false)}
          onCreated={applyCreatedMaterial}
        />
      )}

      {showQrModal && (
        <QrLabelsModal
          materials={materials}
          initialSelectedSku={selectedSku}
          onClose={() => setShowQrModal(false)}
        />
      )}

      {showFontumiModal && (
        <FontumiCallModal
          materials={materials}
          warehouse={warehouse}
          initialMaterialId={fontumiModalSku || undefined}
          bulkSkus={fontumiBulkSkus}
          onClose={() => setShowFontumiModal(false)}
          onNotified={(msg) => notify(msg)}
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
