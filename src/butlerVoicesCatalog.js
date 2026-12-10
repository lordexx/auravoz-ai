/**
 * AuraVoz AI — Catálogo de Voces Humanas Neurales de Mayordomo (HD & Offline VITS)
 * Reemplaza por completo las voces sintéticas antiguas del sistema por actores neurales.
 */

export const BUTLER_PERSONAS = {
  jarvis_alvaro: {
    id: 'jarvis_alvaro',
    label: '🎙️ Álvaro (Español Natural HD)',
    subtitle: 'Voz española clara, natural y fluida sin distorsión',
    edgeVoice: 'es-ES-AlvaroNeural',
    pitchHz: '+0Hz',
    ratePct: '+0%',
    sampleUrl: './audio/butler/jarvis_alvaro.mp3',
    sampleText: 'Hola, soy Álvaro. Te leo tus mensajes de WhatsApp con voz natural y total claridad.'
  },
  alfred_jorge: {
    id: 'alfred_jorge',
    label: '🎙️ Jorge (Latino Cálido HD)',
    subtitle: 'Voz cálida, cercana y natural en español',
    edgeVoice: 'es-MX-JorgeNeural',
    pitchHz: '+0Hz',
    ratePct: '+0%',
    sampleUrl: './audio/butler/alfred_jorge.mp3',
    sampleText: 'Hola, qué tal. Estoy listo en tus audífonos para leer o responder tus mensajes cuando quieras.'
  },
  alonso_exec: {
    id: 'alonso_exec',
    label: '🎙️ Alonso (Neutro Natural HD)',
    subtitle: 'Español neutro ágil, directo y muy humano',
    edgeVoice: 'es-US-AlonsoNeural',
    pitchHz: '+0Hz',
    ratePct: '+0%',
    sampleUrl: './audio/butler/alonso_exec.mp3',
    sampleText: 'Listo para ayudarte. Estoy atento a tu voz en los audífonos con total discreción.'
  },
  gonzalo_gentleman: {
    id: 'gonzalo_gentleman',
    label: '🎙️ Gonzalo (Sereno Natural HD)',
    subtitle: 'Tono amable, relajado y cómodo para lecturas largas',
    edgeVoice: 'es-CO-GonzaloNeural',
    pitchHz: '+0Hz',
    ratePct: '+0%',
    sampleUrl: './audio/butler/gonzalo_gentleman.mp3',
    sampleText: 'Con gusto te ayudo. Si un chat es muy largo, solo dime resúmelo y te cuento lo importante.'
  },
  davefx_offline: {
    id: 'davefx_offline',
    label: '📴 Ald / DaveFX (100% Sin Internet)',
    subtitle: 'Red neuronal VITS local en tu celular sin conexión',
    edgeVoice: 'es-ES-AlvaroNeural',
    vitsModel: 'es_MX-ald-medium',
    pitchHz: '+0Hz',
    ratePct: '+0%',
    sampleUrl: './audio/butler/jarvis_alvaro.mp3',
    sampleText: 'Modo sin internet activo. Incluso sin datos móviles sigo disponible para ayudarte.'
  }
};

export const DEFAULT_BUTLER_ID = 'alfred_jorge';
