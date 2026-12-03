/**
 * AuraVoz AI — Controlador Híbrido de Audífonos, Escucha Continua con Barge-In y Voz de Mayordomo
 * - Prioriza voces masculinas en español (Álvaro, Jorge, Pablo, Alonso, Raúl, etc.)
 *   y ajusta el registro barítono grave (pitch 0.78–0.86, cadencia sobria de mayordomo).
 * - En APK Android Nativo: Selecciona voz masculina offline de Android TTS + registro grave.
 */

import { extractVoiceFeatureVector, averageVoiceVectors } from './voiceBiometrics.js';
import { isNativeAndroidApp, getNativeBridge, requestAndroidRuntimePermissions } from './nativeBridge.js';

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

const MALE_VOICE_HINTS =
  /\b(alvaro|álvaro|jorge|pablo|raul|raúl|alonso|tomas|tomás|emilio|dario|darío|lorenzo|gonzalo|sebastian|sebastián|carlos|diego|juan|andres|andrés|mateo|federico|male|hombre|masculin|standard-b|standard-c|wavenet-b|wavenet-c|neural2-b|eed|eef|esd|esf)\b/i;

const FEMALE_VOICE_HINTS =
  /\b(sabina|elena|helena|paulina|dalia|elvira|paloma|laura|monica|mónica|lucia|lucía|mia|mía|camila|sofia|sofía|francisca|female|mujer|femenin|zira|hazel)\b/i;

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

    // Parámetros acústicos del Mayordomo (Barítono sobrio y elegante)
    this.butlerPitch = 0.80;
    this.butlerRate = 0.96;
    this.selectedVoiceURI = '';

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

  setButlerVoiceDepth(pitchValue) {
    const p = Number(pitchValue);
    if (!Number.isNaN(p)) {
      this.butlerPitch = Math.max(0.6, Math.min(1.1, p));
      const bridge = getNativeBridge();
      bridge?.setVoicePitch?.(this.butlerPitch);
    }
  }

  setPreferredVoiceURI(uri) {
    this.selectedVoiceURI = uri || '';
  }

  getAvailableSpanishVoices() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
    const voices = window.speechSynthesis.getVoices() || [];
    const esVoices = voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith('es'));

    // Ordenar poniendo las voces masculinas primero
    return esVoices.sort((a, b) => {
      const score = (v) => {
        let s = 0;
        if (MALE_VOICE_HINTS.test(v.name)) s += 10;
        if (/natural|neural|online/i.test(v.name)) s += 4;
        if (FEMALE_VOICE_HINTS.test(v.name)) s -= 8;
        return s;
      };
      return score(b) - score(a);
    });
  }

  pickBestButlerVoice() {
    const esVoices = this.getAvailableSpanishVoices();
    if (!esVoices.length) return { voice: null, isNativeMale: false };

    if (this.selectedVoiceURI) {
      const custom = esVoices.find((v) => v.voiceURI === this.selectedVoiceURI || v.name === this.selectedVoiceURI);
      if (custom) {
        return { voice: custom, isNativeMale: MALE_VOICE_HINTS.test(custom.name) };
      }
    }

    // 1. Buscar voz explícitamente masculina (ej. Microsoft Alvaro, Pablo, Jorge, Alonso)
    const explicitMale = esVoices.find((v) => MALE_VOICE_HINTS.test(v.name) && !FEMALE_VOICE_HINTS.test(v.name));
    if (explicitMale) {
      return { voice: explicitMale, isNativeMale: true };
    }

    // 2. Buscar cualquier voz en español que NO tenga nombre femenino conocido
    const neutralVoice = esVoices.find((v) => !FEMALE_VOICE_HINTS.test(v.name));
    if (neutralVoice) {
      return { voice: neutralVoice, isNativeMale: false };
    }

    // 3. Último recurso: primera voz en español aplicando transposición barítona más profunda
    return { voice: esVoices[0], isNativeMale: false };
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
        // Fallback a Web Speech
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

  speak(text, { forceEvenWithoutEarphones = false, onEnd } = {}) {
    if (!forceEvenWithoutEarphones && !this.isEarphoneActive()) {
      return { spoken: false, reason: 'Sin audífonos conectados (Modo Privacidad)' };
    }

    const bridge = getNativeBridge();
    if (bridge?.speakOfflineSpanish) {
      try {
        this.isSpeaking = true;
        this.onAgentSpeakState?.({ speaking: true, text });
        bridge.speakOfflineSpanish(String(text));
        return { spoken: true };
      } catch {
        // Fallback a speechSynthesis
      }
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      this.onAgentSpeakState?.({ speaking: false, text });
      onEnd?.();
      return { spoken: false, reason: 'TTS no soportado' };
    }

    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    const { voice, isNativeMale } = this.pickBestButlerVoice();

    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = 'es-ES';
    }

    // Si la voz ya es masculina nativa usamos barítono natural (0.85); si el sistema solo tiene voz base, bajamos más (0.72)
    utterance.pitch = isNativeMale ? this.butlerPitch : Math.max(0.65, this.butlerPitch - 0.10);
    utterance.rate = this.butlerRate;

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
    return { spoken: true, voiceName: voice?.name || 'Barítono Español' };
  }

  stopSpeaking() {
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
    this.onAgentSpeakState?.({ speaking: false, interrupted: true });
  }
}
