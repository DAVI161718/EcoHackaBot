import { useEffect, useRef, useState } from "react";
import { fetchAssistantStatus, queryAssistant } from "../api";
import type { AssistantHistoryMessage, UserRole } from "../types";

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
  "¿Dónde está ubicado el repuesto más crítico?",
];

export function AssistantOverstockView({
  warehouse,
  userRole = "admin",
  onJumpToSku,
}: AssistantOverstockViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 1,
      role: "ai",
      author: "Asistente Repuestos IA",
      text: "¡Hola! Soy tu asistente local conectado en vivo al inventario de la bodega. Pregúntame cómo va la bodega, alertas recientes, ubicaciones o entregas de proveedores.",
      bullets: [
        "Prueba escribir: 'Hola', '¿Cómo va la bodega hoy?' o '¿Qué materiales están críticos?'",
        "También recuerda contexto: puedes preguntar por un SKU y luego pedir más detalles.",
      ],
    },
  ]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [engineLabel, setEngineLabel] = useState("IA Local KRONOS · SQLite en vivo");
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
          <h1>Asistente IA</h1>
          <p className="page-sub">
            Consulta en lenguaje natural el estado de la bodega, alertas, ubicaciones y stock.
          </p>
        </div>
      </div>

      <div className="assistant-single">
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
      </div>
    </main>
  );
}
