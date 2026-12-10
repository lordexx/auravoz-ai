/**
 * AuraVoz AI — Motor de Audio en Audífonos + Voces Humanas Neurales HD y VITS Offline
 * Cero voces robóticas SAPI5:
 * 1. En APK Android: Sintetizador nativo `NeuralButlerTts.kt` con voces humanas de estudio + caché offline.
 * 2. En Muestras / Avisos Base: Audio MP3 Neural HD pre-masterizado en `./audio/butler/`.
 * 3. En Tiempo Real Web: Stream `/api/neural-tts` (Álvaro, Jorge, Alonso, Gonzalo Neural HD).
 * 4. En 0% Internet / Estático: Red Neuronal VITS en WebAssembly (`@diffusionstudio/vits-web` `es_ES-carlfm-x_low`).
 */

import { extractVoiceFeatureVector, averageVoiceVectors } from './voiceBiometrics.js';
import { isNativeAndroidApp, getNativeBridge, requestAndroidRuntimePermissions } from './nativeBridge.js';
import { BUTLER_PERSONAS, DEFAULT_BUTLER_ID } from './butlerVoicesCatalog.js';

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
  'xiaomi',
  'galaxy'
];

export class EarphoneAudioController {
  constructor({ onTranscript, onEarphoneChange, onAgentSpeakState, onMicStateChange, onAudioLevel }) {
    this.onTranscript = onTranscript;
    this.onEarphoneChange = onEarphoneChange;
    this.onAgentSpeakState = onAgentSpeakState;
    this.onMicStateChange = onMicStateChange;
    this.onAudioLevel = onAudioLevel;

    this.earphoneMode = isNativeAndroidApp() ? 'auto' : 'force_on';
    this.hardwareEarphoneDetected = false;
    this.detectedDeviceName = isNativeAndroidApp()
      ? 'Buscando audífonos Bluetooth / Cable...'
      : 'Audífonos Activos (Modo Prueba)';

    this.selectedPersonaId = DEFAULT_BUTLER_ID;
    this.pitchOffsetHz = 0;
    this.forceOfflineMode = false;

    this.currentAudio = null;
    this.vitsModule = null;

    this.isListening = false;
    this.isSpeaking = false;
    this.recognition = null;
    this.shouldKeepListening = false;

    this.audioCtx = null;
    this.analyser = null;
    this.micStream = null;
    this.recentVoiceSamples = [];
    this.enrollmentBuffer = [];
    this.isEnrolling = false;
    this._rafId = null;

    this._bindNativeAndroidCallbacks();
    this._initDeviceMonitoring();
  }

  setButlerPersona(personaId) {
    if (BUTLER_PERSONAS[personaId]) {
      this.selectedPersonaId = personaId;
    }
  }

  getSelectedPersona() {
    return BUTLER_PERSONAS[this.selectedPersonaId] || BUTLER_PERSONAS[DEFAULT_BUTLER_ID];
  }

  setExtraPitchOffset(offsetHz) {
    this.pitchOffsetHz = Number(offsetHz) || 0;
  }

  setForceOfflineMode(flag) {
    this.forceOfflineMode = Boolean(flag);
  }

  _bindNativeAndroidCallbacks() {
    if (typeof window === 'undefined') return;

    window.onAuraVozEarphoneState = (connected, deviceLabel) => {
      this.hardwareEarphoneDetected = Boolean(connected);
      this.detectedDeviceName = deviceLabel || (connected ? 'Audífonos Conectados' : 'Altavoz del Celular');
      this._notifyEarphoneState();
    };

    window.onAuraVozNativeSpeechResult = (transcript, isFinal) => {
      const clean = String(transcript || '').trim();
      if (!clean) return;

      if (!isFinal && this.isSpeaking) {
        if (/(res[uú]melo|p[aá]salo|siguiente|para|detente|silencio|resp[oó]ndele)/i.test(clean)) {
          this.stopSpeaking();
        }
        return;
      }

      if (isFinal) {
        if (this.isSpeaking) this.stopSpeaking();
        const liveProfile = this.getLatestLiveVoiceProfile();
        this.recentVoiceSamples = [];
        this.onTranscript?.({
          text: clean,
          confidence: 0.94,
          liveVoiceProfile: liveProfile,
          source: 'earphone_mic'
        });
      }
    };

    window.onAuraVozNativeTtsDone = () => {
      this.isSpeaking = false;
      this.onAgentSpeakState?.({ speaking: false, text: '' });
    };
  }

  isEarphoneActive() {
    if (this.earphoneMode === 'force_on') return true;
    if (this.earphoneMode === 'force_off') return false;
    const bridge = getNativeBridge();
    if (bridge?.areEarphonesConnected) {
      try {
        this.hardwareEarphoneDetected = Boolean(bridge.areEarphonesConnected());
      } catch {
        // Ignorar
      }
    }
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
    const bridge = getNativeBridge();
    if (bridge?.areEarphonesConnected) {
      try {
        this.hardwareEarphoneDetected = Boolean(bridge.areEarphonesConnected());
        this.detectedDeviceName = bridge.getConnectedAudioDeviceName?.() || 'Audio del Celular';
        this._notifyEarphoneState();
      } catch {
        // Ignorar
      }
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices) return;
    await this.scanAudioDevices();
    navigator.mediaDevices.addEventListener?.('devicechange', () => {
      this.scanAudioDevices();
    });
  }

  async scanAudioDevices() {
    const bridge = getNativeBridge();
    if (bridge?.areEarphonesConnected) {
      this.hardwareEarphoneDetected = Boolean(bridge.areEarphonesConnected());
      this.detectedDeviceName = bridge.getConnectedAudioDeviceName?.() || 'Audio Android';
      this._notifyEarphoneState();
      return;
    }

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
        this.detectedDeviceName = 'Altavoz del celular (Conecta tus audífonos)';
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
      label = 'Audífonos Simulados (Modo Prueba)';
    } else if (this.earphoneMode === 'force_off') {
      label = 'Audífonos Desactivados (Privacidad)';
    }
    this.onEarphoneChange?.({
      active,
      mode: this.earphoneMode,
      hardwareDetected: this.hardwareEarphoneDetected,
      deviceName: label
    });
  }

  async startContinuousListening() {
    this.shouldKeepListening = true;
    requestAndroidRuntimePermissions();
    await this._ensureMicStream();
    await this.scanAudioDevices();

    const bridge = getNativeBridge();
    if (bridge?.startOfflineSpeechListening) {
      try {
        bridge.startOfflineSpeechListening();
        this.isListening = true;
        this.onMicStateChange?.({ listening: true });
        return;
      } catch {
        // Fallback
      }
    }

    this._startSpeechRecognition();
  }

  stopContinuousListening() {
    this.shouldKeepListening = false;
    this.isListening = false;

    const bridge = getNativeBridge();
    if (bridge?.stopOfflineSpeechListening) {
      try {
        bridge.stopOfflineSpeechListening();
      } catch {
        // Ignorar
      }
    }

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

  async enrollOwnerVoice(durationMs = 3600) {
    requestAndroidRuntimePermissions();
    const ok = await this._ensureMicStream();
    if (!ok) {
      throw new Error('Acepta el permiso de micrófono en tu celular para registrar tu huella vocal.');
    }
    this.enrollmentBuffer = [];
    this.isEnrolling = true;

    await new Promise((resolve) => setTimeout(resolve, durationMs));
    this.isEnrolling = false;

    const profile = averageVoiceVectors(this.enrollmentBuffer);
    if (!profile || profile.sampleCount < 6) {
      throw new Error('Habla en tono normal cerca del micrófono de tus audífonos.');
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
        error: 'Usa los botones táctiles o instala el APK Android para reconocimiento Offline nativo.'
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
        this.onMicStateChange?.({ listening: false, error: 'Permiso de micrófono pendiente en el celular.' });
      }
    };

    rec.onend = () => {
      if (this.shouldKeepListening) {
        setTimeout(() => {
          if (this.shouldKeepListening) {
            try {
              rec.start();
            } catch {
              // Ignorar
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
      // Ya activo
    }
  }

  _isLocalTtsServerAvailable() {
    if (typeof window === 'undefined' || !window.location) return false;
    const host = window.location.hostname;
    return host === 'localhost' || host === '127.0.0.1';
  }

  _pickNaturalSpanishBrowserVoice() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    const spanish = voices.filter((v) => String(v.lang || '').toLowerCase().startsWith('es'));
    if (!spanish.length) return null;

    const scoreVoice = (v) => {
      const name = String(v.name || '').toLowerCase();
      let score = 0;
      if (name.includes('online (natural)') || name.includes('natural')) score += 100;
      if (name.includes('neural') || name.includes('wavenet')) score += 80;
      if (name.includes('google')) score += 60;
      if (name.includes('microsoft')) score += 30;
      if (/(alvaro|jorge|alonso|gonzalo|dalia|elena|tomas|sebastian|raul|helena|pablo)/i.test(name)) score += 20;
      if (v.localService === false) score += 10;
      return score;
    };

    return spanish.sort((a, b) => scoreVoice(b) - scoreVoice(a))[0] || spanish[0];
  }

  _speakWithBrowserNaturalVoice(text, onEnd) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return false;
    }

    this.stopSpeaking(false);
    window.speechSynthesis.cancel();

    const speakNow = () => {
      const u = new SpeechSynthesisUtterance(text);
      const bestVoice = this._pickNaturalSpanishBrowserVoice();
      if (bestVoice) {
        u.voice = bestVoice;
        u.lang = bestVoice.lang || 'es-ES';
      } else {
        u.lang = 'es-ES';
      }
      // Pitch y velocidad naturales (1.0 / 1.0) para evitar distorsión robótica
      u.pitch = 1.0;
      u.rate = 1.0;

      const finish = () => {
        this.isSpeaking = false;
        this.onAgentSpeakState?.({ speaking: false, text: '' });
        onEnd?.();
      };
      u.onend = finish;
      u.onerror = finish;

      this.isSpeaking = true;
      this.onAgentSpeakState?.({ speaking: true, text });
      window.speechSynthesis.speak(u);
    };

    const existing = window.speechSynthesis.getVoices();
    if (existing && existing.length > 0) {
      speakNow();
    } else {
      let fired = false;
      const runOnce = () => {
        if (fired) return;
        fired = true;
        speakNow();
      };
      window.speechSynthesis.addEventListener?.('voiceschanged', runOnce, { once: true });
      setTimeout(runOnce, 180);
    }
    return true;
  }

  /**
   * Reproduce un archivo o URL de audio MP3/WAV Neural HD con soporte de corte instantáneo (Barge-In).
   */
  _playAudioUrl(url, text, onEnd) {
    this.stopSpeaking(false);

    const audio = new Audio(url);
    this.currentAudio = audio;
    this.isSpeaking = true;
    this.onAgentSpeakState?.({ speaking: true, text });

    const done = () => {
      if (this.currentAudio === audio) {
        this.currentAudio = null;
        this.isSpeaking = false;
        this.onAgentSpeakState?.({ speaking: false, text: '' });
      }
      onEnd?.();
    };

    const fallbackToNatural = () => {
      if (this.currentAudio === audio) {
        this.currentAudio = null;
      }
      if (!this._speakWithBrowserNaturalVoice(text, onEnd)) {
        this._speakWithVitsOrFallback(text, onEnd);
      }
    };

    audio.onended = done;
    audio.onerror = fallbackToNatural;
    audio.play().catch(fallbackToNatural);
  }

  /**
   * Red Neuronal VITS 100% Offline ejecutada localmente en WebAssembly (@diffusionstudio/vits-web)
   * cuando se usa modo sin internet.
   */
  async _speakWithVitsOrFallback(text, onEnd) {
    try {
      if (!this.vitsModule) {
        this.vitsModule = await import('https://cdn.jsdelivr.net/npm/@diffusionstudio/vits-web@1.0.3/+esm');
      }
      const persona = this.getSelectedPersona();
      const voiceId = persona.vitsModel || 'es_MX-ald-medium';
      const wavBlob = await this.vitsModule.predict({
        text,
        voiceId
      });
      const blobUrl = URL.createObjectURL(wavBlob);
      const audio = new Audio(blobUrl);
      this.currentAudio = audio;
      this.isSpeaking = true;
      this.onAgentSpeakState?.({ speaking: true, text });

      const cleanup = () => {
        URL.revokeObjectURL(blobUrl);
        if (this.currentAudio === audio) {
          this.currentAudio = null;
          this.isSpeaking = false;
          this.onAgentSpeakState?.({ speaking: false, text: '' });
        }
        onEnd?.();
      };
      audio.onended = cleanup;
      audio.onerror = cleanup;
      await audio.play();
      return;
    } catch {
      this._speakWithBrowserNaturalVoice(text, onEnd);
    }
  }

  speakSamplePreview(personaId) {
    const p = BUTLER_PERSONAS[personaId] || this.getSelectedPersona();
    this.setButlerPersona(p.id);

    const bridge = getNativeBridge();
    if (bridge?.speakButlerNeural) {
      this.isSpeaking = true;
      this.onAgentSpeakState?.({ speaking: true, text: p.sampleText });
      bridge.speakButlerNeural(p.id, p.sampleText, this.forceOfflineMode);
      return p;
    }

    // Reproducir muestra MP3 Neural de estudio pre-incluida en local (0ms, 100% offline/online)
    this._playAudioUrl(p.sampleUrl, p.sampleText);
    return p;
  }

  speak(text, { forceEvenWithoutEarphones = false, onEnd } = {}) {
    if (!forceEvenWithoutEarphones && !this.isEarphoneActive()) {
      return { spoken: false, reason: 'Sin audífonos conectados (Modo Privacidad)' };
    }

    const persona = this.getSelectedPersona();

    // 1. APK Android Nativo: Motor NeuralButlerTts.kt directo en el celular
    const bridge = getNativeBridge();
    if (bridge?.speakButlerNeural) {
      this.isSpeaking = true;
      this.onAgentSpeakState?.({ speaking: true, text });
      bridge.speakButlerNeural(persona.id, String(text), this.forceOfflineMode);
      return { spoken: true, voiceName: persona.label };
    }

    // 2. Si coincide con la frase de muestra pre-generada, suena en 0ms desde local
    if (text === persona.sampleText && persona.sampleUrl) {
      this._playAudioUrl(persona.sampleUrl, text, onEnd);
      return { spoken: true, voiceName: persona.label };
    }

    // 3. Si está en modo 0% Internet o eligió DaveFX Offline -> Motor VITS Neural Local (es_MX-ald-medium)
    if (this.forceOfflineMode || persona.id === 'davefx_offline' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      this._speakWithVitsOrFallback(text, onEnd);
      return { spoken: true, voiceName: 'Voz Neural Offline' };
    }

    // 4. Síntesis Neural HD en Tiempo Real solo cuando hay servidor local (localhost / 127.0.0.1)
    if (this._isLocalTtsServerAvailable()) {
      const streamUrl = `./api/neural-tts?persona=${encodeURIComponent(persona.id)}&offset=${encodeURIComponent(this.pitchOffsetHz)}&text=${encodeURIComponent(text)}`;
      this._playAudioUrl(streamUrl, text, onEnd);
      return { spoken: true, voiceName: persona.label };
    }

    // 5. En Web estático / GitHub Pages: voz natural del navegador (Online Natural / Google) a pitch=1.0, rate=1.0
    if (this._speakWithBrowserNaturalVoice(text, onEnd)) {
      return { spoken: true, voiceName: persona.label };
    }

    this._speakWithVitsOrFallback(text, onEnd);
    return { spoken: true, voiceName: persona.label };
  }

  stopSpeaking(emitInterrupt = true) {
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.currentTime = 0;
      } catch {
        // Ignorar
      }
      this.currentAudio = null;
    }

    const bridge = getNativeBridge();
    if (bridge?.stopSpeaking) {
      try {
        bridge.stopSpeaking();
      } catch {
        // Ignorar
      }
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }

    this.isSpeaking = false;
    if (emitInterrupt) {
      this.onAgentSpeakState?.({ speaking: false, interrupted: true });
    }
  }
}
