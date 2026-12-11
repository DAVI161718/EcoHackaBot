import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "Error inesperado al renderizar la interfaz.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("ErrorBoundary capturó un error:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="login-shell">
          <div className="login-card-simple" style={{ padding: 24 }}>
            <h2 style={{ margin: "0 0 8px" }}>Ocurrió un problema al mostrar la página</h2>
            <p className="panel-meta" style={{ margin: "0 0 16px" }}>
              {this.state.message}
            </p>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn-primary"
                onClick={() => window.location.reload()}
              >
                Recargar página
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  try {
                    window.localStorage.removeItem("repuestos_auth_token");
                  } catch {
                    // ignore
                  }
                  window.location.reload();
                }}
              >
                Limpiar sesión y volver al Login
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
