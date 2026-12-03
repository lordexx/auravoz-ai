/**
 * AuraVoz AI — Conector Híbrido Online Boost + Actualizador OTA GitHub
 * - La app JAMÁS depende de internet: si no hay red (o está activado el modo sin internet),
 *   resuelve en 0ms con el motor local.
 * - Si hay internet Y el usuario configuró clave Gemini opcional, enriquece consultas complejas con timeout corto (3.5s).
 */

import { answerOfflineGeneralQuery } from './nlpOffline.js';

export class HybridCloudBridge {
  constructor(memoryStore, onConnectivityChange) {
    this.memory = memoryStore;
    this.onConnectivityChange = onConnectivityChange;

    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this._emitStatus());
      window.addEventListener('offline', () => this._emitStatus());
    }
  }

  isEffectivelyOnline() {
    if (this.memory.state.cloudConfig?.simulateOffline) return false;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    return true;
  }

  setSimulateOffline(flag) {
    this.memory.state.cloudConfig.simulateOffline = Boolean(flag);
    this.memory.save();
    this._emitStatus();
  }

  setGeminiApiKey(key) {
    this.memory.state.cloudConfig.geminiApiKey = (key || '').trim();
    this.memory.save();
    this._emitStatus();
  }

  _emitStatus() {
    this.onConnectivityChange?.({
      online: this.isEffectivelyOnline(),
      simulatedOffline: Boolean(this.memory.state.cloudConfig?.simulateOffline),
      hasCloudKey: Boolean(this.memory.state.cloudConfig?.geminiApiKey)
    });
  }

  async resolveOpenQuery(query, appContext = {}) {
    const online = this.isEffectivelyOnline();
    const apiKey = this.memory.state.cloudConfig?.geminiApiKey;

    if (!online || !apiKey) {
      return {
        answer: answerOfflineGeneralQuery(query, appContext),
        engine: 'offline-local'
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3800);

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
      const prompt = `Eres AuraVoz, el mayordomo personal de inteligencia artificial en los audífonos del usuario (estilo Jarvis o Alfred). Habla con elegancia varonil, sobriedad y precisión en español, tratando al usuario de "señor", en máximo 2 oraciones breves ideales para ser escuchadas por audio. Consulta: "${query}"`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }]
        }),
        signal: controller.signal
      });
      clearTimeout(timer);

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!text) throw new Error('Respuesta vacía');

      return { answer: text, engine: 'online-gemini-boost' };
    } catch {
      clearTimeout(timer);
      return {
        answer: answerOfflineGeneralQuery(query, appContext),
        engine: 'offline-fallback'
      };
    }
  }
}
