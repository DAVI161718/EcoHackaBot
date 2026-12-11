import { useState } from "react";
import { login } from "../api";
import type { ColorMode, LoginResponse } from "../types";
import { ThemeToggle } from "./ThemeToggle";

interface LoginViewProps {
  colorMode: ColorMode;
  onToggleColorMode: () => void;
  onAuthenticated: (user: LoginResponse) => void;
}

export function LoginView({
  colorMode,
  onToggleColorMode,
  onAuthenticated,
}: LoginViewProps) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("12345678");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isUserMode = username.trim().toLowerCase() === "usuario";

  const performLogin = async (u: string, p: string) => {
    setLoading(true);
    setError(null);
    try {
      const session = await login(u, p);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo iniciar sesión.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-shell">
      <div className="login-mode-corner">
        <ThemeToggle mode={colorMode} onToggle={onToggleColorMode} />
      </div>
      <main className="login-card-simple" aria-label="Acceso a Repuestos a Tiempo">
        <div
          className={`login-top-strip ${isUserMode ? "is-user" : "is-admin"}`}
          aria-hidden="true"
        />
        <div className="login-card-body">
          <div className="login-brand-hero">
            <div className="login-logo-frame">
              <img
                src={
                  isUserMode
                    ? colorMode === "dark"
                      ? "/kronos-logo-econova-dark.png"
                      : "/kronos-logo-econova.png"
                    : colorMode === "dark"
                      ? "/kronos-logo-ecopetrol-dark.png"
                      : "/kronos-logo-ecopetrol.png"
                }
                alt={
                  isUserMode
                    ? "KRONOS MRO · Red Econova"
                    : "KRONOS MRO · Ecopetrol"
                }
                className="login-brand-logo"
              />
            </div>
            <p className="login-brand-sub">Control inteligente de inventarios y bodega</p>
          </div>

          <form
            style={{ display: "flex", flexDirection: "column", gap: 14 }}
            onSubmit={(e) => {
              e.preventDefault();
              void performLogin(username, password);
            }}
          >
            <div className="login-field">
              <label htmlFor="login-user">Usuario</label>
              <input
                id="login-user"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin o usuario"
                required
              />
            </div>

            <div className="login-field">
              <label htmlFor="login-pass">Contraseña</label>
              <input
                id="login-pass"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
              />
            </div>

            {error && (
              <div className="impact-alert is-danger" role="alert">
                {error}
              </div>
            )}

            <button
              className={`login-submit-btn ${isUserMode ? "is-user" : "is-admin"}`}
              type="submit"
              disabled={loading}
            >
              {loading ? "Validando..." : "Iniciar sesión"}
            </button>
          </form>

          <div className="login-quick-row">
            <span className="login-quick-label">Acceso rápido:</span>
            <div className="login-quick-grid">
              <button
                type="button"
                className="quick-role-btn is-ecopetrol"
                disabled={loading}
                onClick={() => {
                  setUsername("admin");
                  setPassword("12345678");
                  void performLogin("admin", "12345678");
                }}
              >
                <span>Admin · Ecopetrol</span>
                <img
                  src="/kronos-icon-ecopetrol.png"
                  alt=""
                  className="quick-role-icon"
                />
              </button>

              <button
                type="button"
                className="quick-role-btn is-purple"
                disabled={loading}
                onClick={() => {
                  setUsername("usuario");
                  setPassword("12345678");
                  void performLogin("usuario", "12345678");
                }}
              >
                <span>Usuario · Bodega</span>
                <img
                  src="/kronos-icon-econova.png"
                  alt=""
                  className="quick-role-icon"
                />
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
