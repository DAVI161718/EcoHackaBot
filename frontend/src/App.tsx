import { useCallback, useEffect, useState } from "react";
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
import { QrLabelsModal } from "./components/QrLabelsModal";
import { ThemeToggle } from "./components/ThemeToggle";
import { WarehouseView } from "./components/WarehouseView";
import type { AlertRecord, ColorMode, DashboardResponse, LoginResponse, UserProfile } from "./types";

type ViewId = "home" | "warehouse" | "graph" | "assistant";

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

  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [showQrModal, setShowQrModal] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [fontumiModalSku, setFontumiModalSku] = useState<string | null>(null);
  const [showFontumiModal, setShowFontumiModal] = useState(false);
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
        setActiveView(profile.role === "admin" ? "home" : "warehouse");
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

  const refreshDashboard = useCallback(async () => {
    if (!user) return;
    try {
      const data = await fetchDashboard({
        warehouse,
        status: activeView === "warehouse" && user.role === "admin" ? statusFilter : "all",
        q: searchQuery,
        ecopetrol_class: "ALL",
        category: activeView === "warehouse" && user.role === "admin" ? categoryFilter : "ALL",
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
  }, [user, warehouse, categoryFilter, statusFilter, searchQuery, activeView]);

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
    if (user?.role === "admin") {
      setStatusFilter("all");
      setActiveView("warehouse");
      setInspectNonce((n) => n + 1);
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
    <div className={`app-shell ${sidebarOpen ? "" : "is-sidebar-collapsed"}`.trim()}>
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
            className="rail-back-btn"
            aria-label="Volver al Login"
            title="Volver al Login"
            onClick={() => void handleLogout()}
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M19 12H5" />
              <path d="m12 19-7-7 7-7" />
            </svg>
          </button>
          <button
            type="button"
            className="rail-collapse-btn"
            aria-label="Ocultar barra lateral"
            title="Ocultar barra lateral"
            onClick={toggleSidebar}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path d="M9 3v18" />
              <path d="m16 15-3-3 3-3" />
            </svg>
          </button>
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
              className={`rail-link ${activeView === "home" ? "is-active" : ""}`}
              onClick={() => {
                setActiveView("home");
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
                <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                <polyline points="9 22 9 12 15 12 15 22" />
              </svg>
              <span>Inicio</span>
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
            {isAdmin ? (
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
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <path d="M3 10h18" />
                <path d="M9 10v10" />
              </svg>
            ) : (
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
            )}
            <span>{isAdmin ? "Bodega · Materiales" : "Bodega & Escáner QR"}</span>
            {isAdmin && <span className="rail-badge">{kpis?.total_skus ?? materials.length}</span>}
          </button>

          {isAdmin && (
            <button
              className={`rail-link ${activeView === "graph" ? "is-active" : ""}`}
              onClick={() => {
                setActiveView("graph");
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
                <circle cx="5" cy="12" r="2.5" />
                <circle cx="12" cy="6" r="2.5" />
                <circle cx="12" cy="18" r="2.5" />
                <circle cx="19" cy="12" r="2.5" />
                <path d="M7.2 10.6 9.8 7.4" />
                <path d="M7.2 13.4 9.8 16.6" />
                <path d="M14.2 7.4 16.8 10.6" />
                <path d="M14.2 16.6 16.8 13.4" />
              </svg>
              <span>Grafo de Impacto</span>
            </button>
          )}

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
            <span>{isAdmin ? "Asistente IA" : "Asistente IA de Bodega"}</span>
          </button>
        </nav>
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
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <path d="M9 3v18" />
                {sidebarOpen ? <path d="m16 15-3-3 3-3" /> : <path d="m14 9 3 3-3 3" />}
              </svg>
            </button>
            {!sidebarOpen && (
              <button
                type="button"
                className="topbar-back-btn"
                aria-label="Volver al Login"
                title="Volver al Login"
                onClick={() => void handleLogout()}
              >
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M19 12H5" />
                  <path d="m12 19-7-7 7-7" />
                </svg>
              </button>
            )}
            <button
              type="button"
              className="mobile-back-btn"
              aria-label="Volver al Login"
              title="Volver al Login"
              onClick={() => void handleLogout()}
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M19 12H5" />
                <path d="m12 19-7-7 7-7" />
              </svg>
            </button>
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
            <div className="topbar-welcome">
              <div className="topbar-avatar" aria-hidden="true">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              </div>
              <div className="topbar-welcome-text">
                <span className="topbar-welcome-title">Bienvenido, {user.display_name}</span>
                <span className="topbar-welcome-sub">@{user.username}</span>
              </div>
            </div>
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
            {activeView === "home" && isAdmin && (
              <AdminHomeView
                user={user}
                materials={materials}
                warehouses={dashboard.warehouses}
                kpis={kpis}
                alerts={dashboard.alerts}
                onOpenMaterials={(nextFilter) => {
                  setStatusFilter(nextFilter || "all");
                  setActiveView("warehouse");
                }}
                onOpenAssistant={() => setActiveView("assistant")}
                onOpenGraph={() => setActiveView("graph")}
                onOpenFontumiModal={(sku) => {
                  setFontumiModalSku(sku || null);
                  setShowFontumiModal(true);
                }}
                onInspectSku={(sku) => {
                  setSelectedSku(sku);
                  setStatusFilter("all");
                  setActiveView("warehouse");
                  setInspectNonce((n) => n + 1);
                }}
                onAckAlert={(id) => void handleAckAlert(id)}
              />
            )}

            {activeView === "warehouse" && isAdmin && (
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
                onSelectSku={setSelectedSku}
                onAckAlert={(id) => void handleAckAlert(id)}
                onOpenCreateModal={() => setShowCreateModal(true)}
                onOpenFontumiModal={(sku) => {
                  setFontumiModalSku(sku || null);
                  setShowFontumiModal(true);
                }}
                onMaterialUpdated={(msg) => {
                  notify(msg || "Producto actualizado.");
                  void refreshDashboard();
                }}
                onMaterialDeleted={(sku) => {
                  notify(`Producto ${sku} eliminado del inventario.`);
                  void refreshDashboard();
                }}
              />
            )}

            {activeView === "warehouse" && !isAdmin && (
              <WarehouseView
                materials={materials}
                selectedSku={selectedSku}
                theme={user.theme}
                onSelectSku={setSelectedSku}
                onMovementCommitted={handleMovementCommitted}
                onOpenQrLabels={() => setShowQrModal(true)}
                onOpenCreateModal={() => setShowCreateModal(true)}
                onPhotoUpdated={() => {
                  notify("Foto del producto actualizada.");
                  void refreshDashboard();
                }}
              />
            )}

            {activeView === "graph" && isAdmin && (
              <ImpactGraphView
                warehouses={dashboard.warehouses}
                warehouse={warehouse}
                userDisplayName={user.display_name}
                onNotify={notify}
                onOpenFontumiForSku={(sku) => {
                  setFontumiModalSku(sku);
                  setShowFontumiModal(true);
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
          </>
        ) : null}

        <nav className="mobile-bottom-nav" aria-label="Navegación rápida móvil">
          {isAdmin && (
            <button
              type="button"
              className={`mobile-nav-btn ${activeView === "home" ? "is-active" : ""}`}
              onClick={() => {
                setActiveView("home");
                setMobileMenuOpen(false);
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                <polyline points="9 22 9 12 15 12 15 22" />
              </svg>
              <span>Inicio</span>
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
              {isAdmin ? (
                <>
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <path d="M3 10h18" />
                  <path d="M9 10v10" />
                </>
              ) : (
                <>
                  <path d="M3 7V5a2 2 0 0 1 2-2h2" />
                  <path d="M17 3h2a2 2 0 0 1 2 2v2" />
                  <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
                  <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
                  <rect x="7" y="7" width="4" height="4" />
                  <rect x="13" y="7" width="4" height="4" />
                  <rect x="7" y="13" width="4" height="4" />
                  <path d="M13 13h4v4h-4z" />
                </>
              )}
            </svg>
            <span>{isAdmin ? "Materiales" : "Bodega QR"}</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              className={`mobile-nav-btn ${activeView === "graph" ? "is-active" : ""}`}
              onClick={() => {
                setActiveView("graph");
                setMobileMenuOpen(false);
              }}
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
          )}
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
          {!isAdmin && (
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
          )}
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

      {showCreateModal && (
        <CreateMaterialModal
          warehouses={dashboard?.warehouses || []}
          categories={dashboard?.categories || []}
          defaultWarehouse={warehouse}
          onClose={() => setShowCreateModal(false)}
          onCreated={(res) => {
            setWarehouse("ALL");
            setCategoryFilter("ALL");
            setStatusFilter("all");
            setSelectedSku(res.material.material_id);
            notify(`Producto ${res.material.material_id} registrado correctamente.`);
            void refreshDashboard();
          }}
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
