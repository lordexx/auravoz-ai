/**
 * AuraVoz AI — Catálogo de Voces Humanas Neurales de Mayordomo (HD & Offline VITS)
 * Reemplaza por completo las voces sintéticas antiguas del sistema por actores neurales.
 */

export const BUTLER_PERSONAS = {
  jarvis_alvaro: {
    id: 'jarvis_alvaro',
    label: '🎩 Jarvis Europeo (Álvaro HD)',
    subtitle: 'Culto, flemático y profundo · Estilo mayordomo británico en español',
    edgeVoice: 'es-ES-AlvaroNeural',
    pitchHz: '-9Hz',
    ratePct: '-4%',
    sampleUrl: './audio/butler/jarvis_alvaro.mp3',
    sampleText: 'A sus órdenes, señor. Soy Álvaro, su mayordomo personal en los audífonos. ¿Desea que revise sus mensajes de WhatsApp?'
  },
  alfred_jorge: {
    id: 'alfred_jorge',
    label: '🎩 Alfred Barítono (Jorge HD)',
    subtitle: 'Voz varonil grave, cálida y con presencia cinematográfica',
    edgeVoice: 'es-MX-JorgeNeural',
    pitchHz: '-8Hz',
    ratePct: '-4%',
    sampleUrl: './audio/butler/alfred_jorge.mp3',
    sampleText: 'Buenas noches, señor. Mi voz está lista en sus audífonos para leer, resumir o responder cualquier mensaje cuando usted lo ordene.'
  },
  alonso_exec: {
    id: 'alonso_exec',
    label: '🎩 Señor Alonso (Ejecutivo Neutro HD)',
    subtitle: 'Español neutro impecable, grave, directo y elegante',
    edgeVoice: 'es-US-AlonsoNeural',
    pitchHz: '-7Hz',
    ratePct: '-3%',
    sampleUrl: './audio/butler/alonso_exec.mp3',
    sampleText: 'Enseguida, señor. Estoy atento únicamente a su timbre de voz desde los audífonos, con total discreción.'
  },
  gonzalo_gentleman: {
    id: 'gonzalo_gentleman',
    label: '🎩 Don Gonzalo (Caballero Sereno HD)',
    subtitle: 'Tono suave, pausado y reposado para lecturas largas sin fatiga',
    edgeVoice: 'es-CO-GonzaloNeural',
    pitchHz: '-7Hz',
    ratePct: '-3%',
    sampleUrl: './audio/butler/gonzalo_gentleman.mp3',
    sampleText: 'Con mucho gusto, señor. Si una conversación resulta extensa, basta con decir resúmelo y le daré lo esencial al instante.'
  },
  davefx_offline: {
    id: 'davefx_offline',
    label: '📴 DaveFX Neural (100% Sin Internet)',
    subtitle: 'Red neuronal VITS ejecutada dentro de tu celular sin red',
    edgeVoice: 'es-ES-AlvaroNeural',
    vitsModel: 'es_ES-carlfm-x_low',
    pitchHz: '-8Hz',
    ratePct: '-3%',
    sampleUrl: './audio/butler/jarvis_alvaro.mp3',
    sampleText: 'Modo neuronal autónomo activo, señor. Incluso sin cobertura ni datos móviles, sigo a su entera disposición.'
  }
};

export const DEFAULT_BUTLER_ID = 'alfred_jorge';
