import { useEffect, useState } from "react";
import {
  detectTelegramChat,
  fetchTelegramConfig,
  saveTelegramConfig,
  sendTelegramLowStockAlert,
  sendTelegramTest,
} from "../api";
import type { TelegramConfig } from "../types";

interface TelegramConfigModalProps {
  warehouse: string;
  onClose: () => void;
  onUpdated: (configured: boolean, msg: string) => void;
}

export function TelegramConfigModal({
  warehouse,
  onClose,
  onUpdated,
}: TelegramConfigModalProps) {
  const [config, setConfig] = useState<TelegramConfig | null>(null);
  const [botToken, setBotToken] = useState("");
  const [chatId, setChatId] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [notifyOnWarning, setNotifyOnWarning] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetchTelegramConfig()
      .then((cfg) => {
        setConfig(cfg);
        setChatId(cfg.chat_id || "");
        setEnabled(cfg.enabled);
        setNotifyOnWarning(cfg.notify_on_warning);
      })
      .catch(() => {
        setFeedback({ ok: false, text: "No se pudo consultar la configuración de Telegram." });
      });
  }, []);

  const handleSave = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const updated = await saveTelegramConfig({
        bot_token: botToken.trim(),
        chat_id: chatId.trim(),
        enabled,
        notify_on_warning: notifyOnWarning,
      });
      setConfig(updated);
      setBotToken("");
      const msg = updated.configured
        ? "Configuración del bot de Telegram guardada."
        : "Preferencias guardadas. Falta ingresar Bot Token o Chat ID.";
      setFeedback({ ok: updated.configured, text: msg });
      onUpdated(updated.configured && updated.enabled, msg);
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "Error guardando configuración.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDetect = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await detectTelegramChat(botToken.trim());
      if (res.ok && res.chat_id) {
        setChatId(res.chat_id);
      }
      setFeedback({ ok: res.ok, text: res.detail });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "No se pudo detectar el Chat ID.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      if (botToken.trim() || (chatId.trim() && chatId.trim() !== config?.chat_id)) {
        const saved = await saveTelegramConfig({
          bot_token: botToken.trim(),
          chat_id: chatId.trim(),
          enabled,
          notify_on_warning: notifyOnWarning,
        });
        setConfig(saved);
        setBotToken("");
      }
      const res = await sendTelegramTest();
      setFeedback({ ok: res.ok, text: res.detail });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "No se pudo enviar el mensaje de prueba.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSendLowStockNow = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      if (botToken.trim() || (chatId.trim() && chatId.trim() !== config?.chat_id)) {
        const saved = await saveTelegramConfig({
          bot_token: botToken.trim(),
          chat_id: chatId.trim(),
          enabled,
          notify_on_warning: notifyOnWarning,
        });
        setConfig(saved);
        setBotToken("");
      }
      const res = await sendTelegramLowStockAlert({ warehouse });
      setFeedback({ ok: res.ok, text: res.detail });
      if (res.ok) {
        onUpdated(true, "Resumen de advertencias por stock bajo enviado a Telegram.");
      }
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "Error enviando alertas a Telegram.",
      });
    } finally {
      setBusy(false);
    }
  };

  const botUsername = config?.bot_username || "ecopetrol_hackabot";
  const tokenReadyOnly = Boolean(config?.token_ready && !config?.configured);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Alertas por Telegram">
      <div className="modal-card">
        <div className="modal-head">
          <div>
            <h2>Bot de Telegram · @{botUsername}</h2>
            <span className="panel-meta">
              Envía advertencias instantáneas cuando un retiro deja stock bajo o crítico
            </span>
          </div>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cerrar
          </button>
        </div>

        <div className="modal-body">
          <div className={`tg-status-banner ${config?.configured ? "is-ok" : ""}`}>
            <strong>
              {config?.configured
                ? `Bot conectado (@${botUsername} · ${config.source === "env" ? "Variable de entorno" : "Guardado"})`
                : tokenReadyOnly
                  ? `Token de @${botUsername} listo · Falta enviar /start para detectar tu Chat ID`
                  : "Bot sin configurar"}
            </strong>
            <span className="mono-subtle">
              {config?.masked_token ? `Token: ${config.masked_token}` : "Sin token activo"}
            </span>
          </div>

          <div className="tg-steps-box">
            <strong>Cómo activar tus alertas en 10 segundos:</strong>
            <ol>
              <li>
                Abre{" "}
                <a
                  href={`https://t.me/${botUsername}`}
                  target="_blank"
                  rel="noreferrer"
                  style={{ fontWeight: 700, color: "var(--brand-ink)" }}
                >
                  t.me/{botUsername} ↗
                </a>{" "}
                en Telegram (o agrégalo a un grupo).
              </li>
              <li>Envíale el mensaje <code>/start</code> o <code>Hola</code>.</li>
              <li>Pulsa <strong>Detectar Chat ID</strong> abajo y luego <strong>Guardar Bot Telegram</strong>.</li>
            </ol>
          </div>

          <div className="mapping-row">
            <label htmlFor="tg-bot-token">Bot Token (Telegram)</label>
            <input
              id="tg-bot-token"
              type="password"
              className="tg-input"
              value={botToken}
              onChange={(e) => setBotToken(e.target.value)}
              placeholder={
                config?.masked_token
                  ? `Guardado (${config.masked_token}) — escribe uno nuevo para cambiarlo`
                  : "Ej. 7412345678:AAH..."
              }
            />
          </div>

          <div className="mapping-row">
            <label htmlFor="tg-chat-id">Chat ID o Grupo destino</label>
            <div className="tg-chat-row">
              <input
                id="tg-chat-id"
                type="text"
                className="tg-input"
                value={chatId}
                onChange={(e) => setChatId(e.target.value)}
                placeholder="Ej. 123456789 o -100..."
              />
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => void handleDetect()}
              >
                Detectar Chat ID
              </button>
            </div>
          </div>

          <label className="tg-check-row">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            <span>Enviar advertencia automática a Telegram cuando haya retiros con stock bajo</span>
          </label>

          <label className="tg-check-row">
            <input
              type="checkbox"
              checked={notifyOnWarning}
              onChange={(e) => setNotifyOnWarning(e.target.checked)}
            />
            <span>Incluir también estado Preventivo (además de Crítico / bajo ROP)</span>
          </label>

          {feedback && (
            <div className={`impact-alert ${feedback.ok ? "is-ok" : "is-danger"}`}>
              {feedback.text}
            </div>
          )}
        </div>

        <div className="modal-foot">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => void handleTest()}
            >
              Enviar Prueba
            </button>
            <button
              type="button"
              className="btn-gold"
              disabled={busy}
              onClick={() => void handleSendLowStockNow()}
            >
              Alertar Stock Bajo Ahora
            </button>
          </div>
          <button
            type="button"
            className="btn-primary"
            disabled={busy}
            onClick={() => void handleSave()}
          >
            {busy ? "Procesando..." : "Guardar Bot Telegram"}
          </button>
        </div>
      </div>
    </div>
  );
}
