import { useEffect, useRef, useState } from "react";
import {
  fetchAssistantStatus,
  fetchOverstock,
  formatMoney,
  queryAssistant,
} from "../api";
import type { AssistantHistoryMessage, MaterialSummary, UserRole } from "../types";

interface ChatMessage {
  id: number;
  role: "user" | "ai";
  author: string;
  text: string;
  bullets?: string[];
  referencedSkus?: string[];
  suggestedFollowups?: string[];
}

interface AssistantOverstockViewProps {
  warehouse: string;
  currency?: string;
  userRole?: UserRole;
  onJumpToSku: (sku: string) => void;
}

const INITIAL_PROMPTS = [
  "Hola, ¿cómo va la bodega hoy?",
  "¿Qué repuestos están críticos o sin stock?",
  "¿Cómo van las entregas de proveedores y planes D/E?",
  "¿Qué materiales tienen sobrestock e inmovilizan capital?",
];

export function AssistantOverstockView({
  warehouse,
  currency = "COP",
  userRole = "admin",
  onJumpToSku,
}: AssistantOverstockViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 1,
      role: "ai",
      author: "Asistente Repuestos IA",
      text: "¡Hola! Soy tu asistente local conectado en vivo al inventario SQLite de la bodega. Salúdame o pregúntame cómo va la bodega, alertas recientes, ubicaciones, entregas de proveedores o sobrestock.",
      bullets: [
        "Prueba escribir: 'Hola', '¿Cómo va la bodega hoy?' o '¿Cómo están los repuestos clase B?'",
        "También recuerda contexto: puedes preguntar por un SKU y luego decir '¿y por qué recomiendas pedirlo?'",
      ],
    },
  ]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [engineLabel, setEngineLabel] = useState("IA Local KRONOS · SQLite en vivo");
  const [overstockItems, setOverstockItems] = useState<MaterialSummary[]>([]);
  const [totalImmCop, setTotalImmCop] = useState(0);
  const threadRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetchAssistantStatus()
      .then((s) => {
        if (s.label) setEngineLabel(s.label);
      })
      .catch(() => {
        // fallback al texto por defecto
      });
  }, []);

  useEffect(() => {
    fetchOverstock(warehouse)
      .then((res) => {
        setOverstockItems(res.items);
        setTotalImmCop(res.total_immobilized_cop);
      })
      .catch(() => {
        setOverstockItems([]);
        setTotalImmCop(0);
      });
  }, [warehouse]);

  useEffect(() => {
    if (threadRef.current) {
      threadRef.current.scrollTop = threadRef.current.scrollHeight;
    }
  }, [messages, sending]);

  const sendQuestion = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || sending) return;

    const historyPayload: AssistantHistoryMessage[] = messages
      .slice(-6)
      .map((m) => ({
        role: m.role === "user" ? "user" : "assistant",
        text: m.text.slice(0, 1100),
      }));

    const userMsg: ChatMessage = {
      id: Date.now(),
      role: "user",
      author: userRole === "warehouse" ? "Bodega · Operación" : "Planificador MRO",
      text: clean,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setSending(true);
    try {
      const res = await queryAssistant(clean, warehouse, historyPayload, userRole);
      if (res.engine && res.engine.startsWith("ollama:")) {
        setEngineLabel(`Ollama Local (${res.engine.replace("ollama:", "")})`);
      }
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          role: "ai",
          author:
            res.engine && res.engine.startsWith("ollama:")
              ? `Asistente IA · ${res.engine.replace("ollama:", "")}`
              : "Asistente IA Local",
          text: res.answer,
          bullets: res.bullets,
          referencedSkus: res.referenced_skus,
          suggestedFollowups: res.suggested_followups,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          role: "ai",
          author: "Asistente IA Local",
          text:
            err instanceof Error
              ? `No pude completar la consulta: ${err.message}`
              : "Error consultando el inventario.",
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <main className="view-container">
      <div className="page-head">
        <div>
          <h1>Asistente IA de Bodega &amp; Control de Sobrestock</h1>
          <p className="page-sub">
            IA conversacional local conectada al inventario SQLite para consultar el estado de la bodega, alertas,
            ubicaciones y capital inmovilizado.
          </p>
        </div>
      </div>

      <div className="assistant-grid">
        <section className="panel chat-panel">
          <div className="panel-header">
            <h2>Consulta directa al inventario</h2>
            <span className="mono-subtle">{engineLabel}</span>
          </div>

          <div className="chat-thread" ref={threadRef}>
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`chat-msg ${msg.role === "user" ? "is-user" : "is-ai"}`}
              >
                <span className="msg-author">{msg.author}</span>
                <p>{msg.text}</p>
                {msg.bullets && msg.bullets.length > 0 && (
                  <ul className="ai-bullets">
                    {msg.bullets.map((b, idx) => (
                      <li key={idx}>{b}</li>
                    ))}
                  </ul>
                )}
                {msg.referencedSkus && msg.referencedSkus.length > 0 && (
                  <div className="sku-chips-row">
                    {msg.referencedSkus.map((sku) => (
                      <button
                        key={sku}
                        type="button"
                        className="sku-chip-btn"
                        onClick={() => onJumpToSku(sku)}
                      >
                        {userRole === "warehouse" ? `Ver ${sku} en Bodega →` : `Inspeccionar ${sku} →`}
                      </button>
                    ))}
                  </div>
                )}
                {msg.role === "ai" && msg.suggestedFollowups && msg.suggestedFollowups.length > 0 && (
                  <div className="followup-chips-row">
                    {msg.suggestedFollowups.map((f) => (
                      <button
                        key={f}
                        type="button"
                        className="followup-chip-btn"
                        onClick={() => void sendQuestion(f)}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="quick-prompts-bar">
            {INITIAL_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                className="quick-btn"
                style={{ fontSize: 11.5, padding: "5px 9px" }}
                onClick={() => void sendQuestion(q)}
              >
                {q}
              </button>
            ))}
          </div>

          <form
            className="chat-input-bar"
            onSubmit={(e) => {
              e.preventDefault();
              void sendQuestion(input);
            }}
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Escribe 'Hola', '¿Cómo va la bodega?', SKU o pregunta..."
            />
            <button className="btn-primary" type="submit" disabled={sending}>
              {sending ? "Consultando..." : "Consultar"}
            </button>
          </form>
        </section>

        <section className="panel overstock-panel">
          <div className="panel-header">
            <h2>Top Capital Inmovilizado (Sobrestock)</h2>
            <span className="status-badge badge-info">
              {formatMoney(totalImmCop, currency)} {currency} liberables
            </span>
          </div>

          <div className="overstock-list">
            {overstockItems.length === 0 ? (
              <p className="panel-meta" style={{ padding: "18px 0" }}>
                No se detectan materiales con sobrestock crítico en la bodega seleccionada.
              </p>
            ) : (
              overstockItems.map((item) => {
                const ratio = Math.min(
                  100,
                  Math.round(
                    (item.stock_actual / Math.max(item.max_optimal_stock * 2, 1)) * 100
                  )
                );
                return (
                  <article key={item.material_id} className="overstock-item">
                    <div className="over-top">
                      <div>
                        <span className="mono-tag">{item.material_id}</span>
                        <h3>{item.nombre}</h3>
                        <span className="over-loc">
                          {item.bodega} · {item.ubicacion}
                        </span>
                      </div>
                      <strong className="over-money">
                        {formatMoney(item.immobilized_capital, currency)} {currency}
                      </strong>
                    </div>
                    <div className="over-bar-wrap">
                      <span>
                        Stock: {item.stock_actual} {item.unidad_medida} vs Máximo óptimo:{" "}
                        {item.max_optimal_stock} {item.unidad_medida} (exceso: {item.excess_units})
                      </span>
                      <div className="over-bar">
                        <div className="over-fill" style={{ width: `${ratio}%` }} />
                      </div>
                    </div>
                    <div className="over-foot">
                      <span>
                        {item.days_since_last_consumption >= 180
                          ? `Sin consumo hace ${item.days_since_last_consumption} días`
                          : `Cobertura > ${Math.round(item.days_of_coverage / 365)} años`}{" "}
                        · Ahorro 22%: {formatMoney(item.annual_holding_cost_saved || item.immobilized_capital * 0.22, currency)}/año
                      </span>
                      <button
                        type="button"
                        className="sku-chip-btn"
                        onClick={() => onJumpToSku(item.material_id)}
                      >
                        {userRole === "warehouse" ? "Ubicar en Bodega →" : "Pausar compras / Inspeccionar →"}
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
