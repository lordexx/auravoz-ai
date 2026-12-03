/**
 * AuraVoz AI — Controlador de Audífonos, Escucha Continua con Barge-In y Voz TTS
 * - Detecta audífonos Bluetooth/cableados mediante MediaDevices API + override para pruebas.
 * - Captura micrófono en Web Audio API para huella vocal en tiempo real y visualizador de ondas.
 * - Soporta interrupción instantánea (<50ms) mientras lee mensajes ("resúmelo", "pásalo").
 */

import { extractVoiceFeatureVector, averageVoiceVectors } from './voiceBiometrics.js';

const HEADPHONE_KEYWORDS = [
  'headphone',
  'headset',
  'earphone',
  'earbud',
  'airpod',
  'buds',
  'bluetooth',
  'hands-free',
  'auricular',
  'audifono',
  'audífono',
  'cascos',
  'usb audio',
  'jbl',
  'sony',
  'bose',
  'anker',
  'xiaomi'
];

export class EarphoneAudioController {
  constructor({ onTranscript, onEarphoneChange, onAgentSpeakState, onMicStateChange, onAudioLevel }) {
    this.onTranscript = onTranscript;
    this.onEarphoneChange = onEarphoneChange;
    this.onAgentSpeakState = onAgentSpeakState;
    this.onMicStateChange = onMicStateChange;
    this.onAudioLevel = onAudioLevel;

    // Modos: 'auto' (detección real de hardware), 'force_on' (simulación audífonos puestos), 'force_off'
    this.earphoneMode = 'force_on';
    this.hardwareEarphoneDetected = false;
    this.detectedDeviceName = 'Modo Prueba Audífonos Activo';

    this.isListening = false;
    this.isSpeaking = false;
    this.recognition = null;
    this.shouldKeepListening = false;

    // Web Audio DSP para huella vocal
    this.audioCtx = null;
    this.analyser = null;
    this.micStream = null;
    this.recentVoiceSamples = [];
    this.enrollmentBuffer = [];
    this.isEnrolling = false;
    this._rafId = null;

    this._initDeviceMonitoring();
  }

  isEarphoneActive() {
    if (this.earphoneMode === 'force_on') return true;
    if (this.earphoneMode === 'force_off') return false;
    return this.hardwareEarphoneDetected;
  }

  setEarphoneMode(mode) {
    this.earphoneMode = mode;
    if (!this.isEarphoneActive() && this.isSpeaking) {
      this.stopSpeaking();
    }
    this._notifyEarphoneState();
  }

  async _initDeviceMonitoring() {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices) return;
    await this.scanAudioDevices();
    navigator.mediaDevices.addEventListener?.('devicechange', () => {
      this.scanAudioDevices();
    });
  }

  async scanAudioDevices() {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const audioDevices = devices.filter((d) => d.kind === 'audiooutput' || d.kind === 'audioinput');
      const matched = audioDevices.find((d) => {
        const lbl = (d.label || '').toLowerCase();
        return HEADPHONE_KEYWORDS.some((kw) => lbl.includes(kw));
      });

      this.hardwareEarphoneDetected = Boolean(matched);
      if (matched) {
        this.detectedDeviceName = matched.label;
      } else if (this.earphoneMode === 'auto') {
        this.detectedDeviceName = 'Altavoz del dispositivo (Sin audífonos detectados)';
      }
      this._notifyEarphoneState();
    } catch {
      // Sin permisos aún
    }
  }

  _notifyEarphoneState() {
    const active = this.isEarphoneActive();
    let label = this.detectedDeviceName;
    if (this.earphoneMode === 'force_on' && !this.hardwareEarphoneDetected) {
      label = 'Audífonos Simulados (Activo para prueba Web)';
    } else if (this.earphoneMode === 'force_off') {
      label = 'Audífonos Desconectados (Modo Privacidad)';
    }
    this.onEarphoneChange?.({
      active,
      mode: this.earphoneMode,
      hardwareDetected: this.hardwareEarphoneDetected,
      deviceName: label
    });
  }

  /**
   * Inicia captura de micrófono real (DSP + SpeechRecognition continuo).
   */
  async startContinuousListening() {
    this.shouldKeepListening = true;
    await this._ensureMicStream();
    await this.scanAudioDevices();
    this._startSpeechRecognition();
  }

  stopContinuousListening() {
    this.shouldKeepListening = false;
    this.isListening = false;
    if (this.recognition) {
      try {
        this.recognition.onend = null;
        this.recognition.stop();
      } catch {
        // Ignorar
      }
      this.recognition = null;
    }
    this.onMicStateChange?.({ listening: false });
  }

  async _ensureMicStream() {
    if (this.micStream && this.audioCtx) {
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }
      return true;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return false;
    }

    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });

      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioContextClass();
      const source = this.audioCtx.createMediaStreamSource(this.micStream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.65;
      source.connect(this.analyser);

      this._startDspLoop();
      return true;
    } catch (err) {
      this.onMicStateChange?.({ listening: false, error: err.message });
      return false;
    }
  }

  _startDspLoop() {
    if (!this.analyser) return;
    const timeData = new Float32Array(this.analyser.fftSize);
    const freqData = new Uint8Array(this.analyser.frequencyBinCount);

    const tick = () => {
      if (!this.analyser) return;
      this.analyser.getFloatTimeDomainData(timeData);
      this.analyser.getByteFrequencyData(freqData);

      const feature = extractVoiceFeatureVector(timeData, freqData, this.audioCtx.sampleRate);
      if (feature) {
        this.recentVoiceSamples.push(feature);
        if (this.recentVoiceSamples.length > 35) {
          this.recentVoiceSamples.shift();
        }
        if (this.isEnrolling) {
          this.enrollmentBuffer.push(feature);
        }
      }

      this.onAudioLevel?.({
        freqData,
        rms: feature ? feature.rms : 0,
        pitchHz: feature ? feature.pitchHz : 0
      });

      this._rafId = requestAnimationFrame(tick);
    };

    if (this._rafId) cancelAnimationFrame(this._rafId);
    this._rafId = requestAnimationFrame(tick);
  }

  /**
   * Graba la huella vocal del propietario durante N milisegundos mientras lee una frase corta.
   */
  async enrollOwnerVoice(durationMs = 3600) {
    const ok = await this._ensureMicStream();
    if (!ok) {
      throw new Error('Permite el acceso al micrófono para registrar tu huella vocal.');
    }
    this.enrollmentBuffer = [];
    this.isEnrolling = true;

    await new Promise((resolve) => setTimeout(resolve, durationMs));
    this.isEnrolling = false;

    const profile = averageVoiceVectors(this.enrollmentBuffer);
    if (!profile || profile.sampleCount < 6) {
      throw new Error('No se detectó suficiente voz clara. Habla cerca del micrófono de tus audífonos.');
    }
    return profile;
  }

  getLatestLiveVoiceProfile() {
    return averageVoiceVectors(this.recentVoiceSamples.slice(-18));
  }

  _startSpeechRecognition() {
    const SpeechRec = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SpeechRec) {
      this.onMicStateChange?.({
        listening: false,
        unsupported: true,
        error: 'Reconocimiento nativo no disponible en este navegador; usa la barra de voz simulada.'
      });
      return;
    }

    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // Ignorar
      }
    }

    const rec = new SpeechRec();
    rec.lang = 'es-ES';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      this.isListening = true;
      this.onMicStateChange?.({ listening: true });
    };

    rec.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0].transcript.trim();

        // Barge-In ultrarrápido en resultados parciales si el agente está leyendo un mensaje largo
        if (!res.isFinal && this.isSpeaking) {
          const lower = transcript.toLowerCase();
          if (/(res[uú]melo|p[aá]salo|siguiente|para|detente|silencio|resp[oó]ndele)/.test(lower)) {
            this.stopSpeaking();
          }
        }

        if (res.isFinal && transcript) {
          if (this.isSpeaking) {
            this.stopSpeaking();
          }
          const liveProfile = this.getLatestLiveVoiceProfile();
          this.recentVoiceSamples = [];
          this.onTranscript?.({
            text: transcript,
            confidence: res[0].confidence || 0.9,
            liveVoiceProfile: liveProfile,
            source: 'earphone_mic'
          });
        }
      }
    };

    rec.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        this.shouldKeepListening = false;
        this.isListening = false;
        this.onMicStateChange?.({ listening: false, error: 'Permiso de micrófono denegado.' });
      }
    };

    rec.onend = () => {
      if (this.shouldKeepListening) {
        setTimeout(() => {
          if (this.shouldKeepListening) {
            try {
              rec.start();
            } catch {
              // Evitar colisión de reinicio
            }
          }
        }, 220);
      } else {
        this.isListening = false;
        this.onMicStateChange?.({ listening: false });
      }
    };

    this.recognition = rec;
    try {
      rec.start();
    } catch {
      // Ya iniciado
    }
  }

  /**
   * Habla exclusivamente si los audífonos están activos. Soporta cancelación inmediata (Barge-in).
   */
  speak(text, { forceEvenWithoutEarphones = false, onEnd } = {}) {
    if (!forceEvenWithoutEarphones && !this.isEarphoneActive()) {
      return { spoken: false, reason: 'Audífonos no conectados (Modo Privacidad Activo)' };
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      this.onAgentSpeakState?.({ speaking: false, text });
      onEnd?.();
      return { spoken: false, reason: 'TTS no soportado' };
    }

    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'es-ES';
    utterance.rate = 1.06;
    utterance.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices();
    const preferredVoice =
      voices.find((v) => v.lang.startsWith('es') && /natural|neural|sabina|elena|paulina|google|dalia/i.test(v.name)) ||
      voices.find((v) => v.lang.startsWith('es'));
    if (preferredVoice) {
      utterance.voice = preferredVoice;
    }

    utterance.onstart = () => {
      this.isSpeaking = true;
      this.onAgentSpeakState?.({ speaking: true, text });
    };

    const finish = () => {
      this.isSpeaking = false;
      this.onAgentSpeakState?.({ speaking: false, text: '' });
      onEnd?.();
    };

    utterance.onend = finish;
    utterance.onerror = finish;

    window.speechSynthesis.speak(utterance);
    return { spoken: true };
  }

  stopSpeaking() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    this.isSpeaking = false;
    this.onAgentSpeakState?.({ speaking: false, interrupted: true });
  }
}
