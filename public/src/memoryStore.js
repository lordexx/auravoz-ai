/**
 * AuraVoz AI — Almacén Local de Memoria Evolutiva y Aprendizaje Personal
 * Persiste en localStorage (100% offline) hábitos del usuario, reglas enseñadas,
 * biometría de voz, notas, tareas del día a día y métricas por contacto.
 */

const STORAGE_KEY = 'auravoz_ai_brain_v1';

function createDefaultState() {
  return {
    ownerName: 'Propietario',
    voiceProfile: null,
    biometricStrict: true,
    biometricThreshold: 0.82,
    autoAnnounceWhatsApp: true,
    waAnnounceMode: 'ask', // 'ask' | 'read_direct' | 'summary_direct'
    selectedButlerId: 'jarvis_alvaro',
    styleProfile: {
      formality: 0.45,
      totalReplies: 0,
      avgWords: 8,
      frequentWords: []
    },
    contacts: {
      'Carlos Socio': { readCount: 3, summarizeCount: 2, skipCount: 0, replyCount: 2, preferredTone: 'directo', priority: 'alta' },
      'Grupo Trabajo': { readCount: 1, summarizeCount: 4, skipCount: 3, replyCount: 0, preferredTone: 'formal', priority: 'resumir_sugerido' },
      'Mamá': { readCount: 5, summarizeCount: 0, skipCount: 0, replyCount: 4, preferredTone: 'cercano', priority: 'alta' }
    },
    learnedRules: [
      {
        id: 'rule-init-1',
        text: 'Anunciar mensajes únicamente cuando los audífonos estén activos',
        createdAt: new Date().toISOString(),
        source: 'sistema'
      }
    ],
    notes: [
      {
        id: 'note-1',
        text: 'Validar métricas de fase beta de AuraVoz AI esta semana',
        createdAt: new Date().toISOString()
      }
    ],
    tasks: [
      {
        id: 'task-1',
        text: 'Revisar avance del repositorio en GitHub',
        done: false,
        createdAt: new Date().toISOString()
      }
    ],
    cloudConfig: {
      enabledWhenOnline: true,
      simulateOffline: false,
      geminiApiKey: ''
    }
  };
}

export class PersonalMemoryStore {
  constructor(customStorage = null) {
    this.storage = customStorage || (typeof localStorage !== 'undefined' ? localStorage : null);
    this.state = this._load();
  }

  _load() {
    if (!this.storage) return createDefaultState();
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      const parsed = JSON.parse(raw);
      return { ...createDefaultState(), ...parsed };
    } catch {
      return createDefaultState();
    }
  }

  save() {
    if (!this.storage) return;
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Almacenamiento lleno o restringido
    }
  }

  setVoiceProfile(profile) {
    this.state.voiceProfile = {
      ...profile,
      enrolledAt: new Date().toISOString()
    };
    this.save();
  }

  clearVoiceProfile() {
    this.state.voiceProfile = null;
    this.save();
  }

  recordContactInteraction(contactName, action, replyText = '') {
    if (!contactName) return;
    if (!this.state.contacts[contactName]) {
      this.state.contacts[contactName] = {
        readCount: 0,
        summarizeCount: 0,
        skipCount: 0,
        replyCount: 0,
        preferredTone: 'natural',
        priority: 'normal'
      };
    }

    const c = this.state.contacts[contactName];
    if (action === 'read') c.readCount++;
    if (action === 'summarize') c.summarizeCount++;
    if (action === 'skip') c.skipCount++;
    if (action === 'reply') {
      c.replyCount++;
      this._learnFromUserReply(replyText);
    }

    // Aprendizaje adaptativo automático de prioridad según comportamiento del usuario
    if (c.skipCount >= 2 && c.skipCount > c.readCount) {
      c.priority = 'baja_pasa_frecuente';
    } else if (c.summarizeCount >= 2 && c.summarizeCount >= c.readCount) {
      c.priority = 'resumir_sugerido';
    } else if (c.replyCount >= 2 || c.readCount >= 3) {
      c.priority = 'alta';
    }

    this.save();
    return c;
  }

  _learnFromUserReply(replyText = '') {
    const words = replyText.trim().split(/\s+/).filter(Boolean);
    if (!words.length) return;

    const sp = this.state.styleProfile;
    const prevTotal = sp.totalReplies;
    sp.totalReplies += 1;
    sp.avgWords = Math.round((sp.avgWords * prevTotal + words.length) / sp.totalReplies);

    if (/\b(estimado|saludos|cordialmente|quedo atento|gracias por|disculpe)\b/i.test(replyText)) {
      sp.formality = Math.min(1, +(sp.formality + 0.08).toFixed(2));
    } else if (/\b(dale|listo|genial|chevere|jaja|tranqui|bro|amigo)\b/i.test(replyText)) {
      sp.formality = Math.max(0.1, +(sp.formality - 0.08).toFixed(2));
    }
  }

  addLearnedRule(ruleText, source = 'voz') {
    const item = {
      id: `rule-${Date.now()}`,
      text: ruleText,
      createdAt: new Date().toISOString(),
      source
    };
    this.state.learnedRules.unshift(item);

    // Detectar si menciona un contacto para ajustar su prioridad inmediatamente
    for (const contact of Object.keys(this.state.contacts)) {
      if (ruleText.toLowerCase().includes(contact.toLowerCase())) {
        if (/urgente|importante|prioridad|siempre lee/i.test(ruleText)) {
          this.state.contacts[contact].priority = 'alta';
        } else if (/formal|serio/i.test(ruleText)) {
          this.state.contacts[contact].preferredTone = 'formal';
        }
      }
    }

    this.save();
    return item;
  }

  addNote(text) {
    const note = { id: `note-${Date.now()}`, text, createdAt: new Date().toISOString() };
    this.state.notes.unshift(note);
    this.save();
    return note;
  }

  addTask(text) {
    const task = { id: `task-${Date.now()}`, text, done: false, createdAt: new Date().toISOString() };
    this.state.tasks.unshift(task);
    this.save();
    return task;
  }

  toggleTask(id) {
    const t = this.state.tasks.find((item) => item.id === id);
    if (t) {
      t.done = !t.done;
      this.save();
    }
    return t;
  }

  getPendingTasks() {
    return this.state.tasks.filter((t) => !t.done);
  }

  getMemorySummarySpeech() {
    const rulesCount = this.state.learnedRules.length;
    const highPriority = Object.entries(this.state.contacts)
      .filter(([, meta]) => meta.priority === 'alta')
      .map(([name]) => name);
    const toneDesc =
      this.state.styleProfile.formality > 0.6
        ? 'formal y ejecutivo'
        : this.state.styleProfile.formality < 0.35
          ? 'cercano y rápido'
          : 'equilibrado y directo';

    const contactsPart = highPriority.length
      ? `Tus contactos prioritarios son ${highPriority.join(' y ')}.`
      : 'Aún estoy observando a qué contactos das prioridad.';

    return `He aprendido ${rulesCount} reglas tuyas. Tu estilo al responder es ${toneDesc}, con un promedio de ${this.state.styleProfile.avgWords} palabras. ${contactsPart}`;
  }
}
