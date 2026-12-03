/**
 * AuraVoz AI — Orquestador Principal Web Beta
 * Conecta: Detección de Audífonos + Biometría de Voz + Escucha con Barge-In +
 * Motor NLU Offline/Online + Memoria Personal + WhatsApp en Tiempo Real + GitHub OTA.
 */

import {
  parseVoiceCommand,
  summarizeSpanishConversation,
  composeSmartReply,
  generateOfflineDraft
} from './nlpOffline.js';
import { verifySpeakerBiometrics, createIntruderTestSample } from './voiceBiometrics.js';
import { PersonalMemoryStore } from './memoryStore.js';
import { EarphoneAudioController } from './earphoneAudio.js';
import { WhatsAppBridgeStore, PRESET_INCOMING_SCENARIOS } from './whatsappSim.js';
import { HybridCloudBridge } from './cloudBoost.js';
import { initOtaAndServiceWorker, checkRemoteGitHubOta } from './otaUpdater.js';

const memory = new PersonalMemoryStore();
let lastActiveMessageContext = null; // Guarda el último mensaje anunciado o leído para "resúmelo" / "respóndele"

// Referencias DOM
const el = {
  earphonePill: document.getElementById('earphonePill'),
  earphonePillText: document.getElementById('earphonePillText'),
  networkPill: document.getElementById('networkPill'),
  networkPillText: document.getElementById('networkPillText'),
  otaVersionLabel: document.getElementById('otaVersionLabel'),
  otaBanner: document.getElementById('otaBanner'),
  btnApplyOta: document.getElementById('btnApplyOta'),
  agentHeadline: document.getElementById('agentHeadline'),
  agentSubstatus: document.getElementById('agentSubstatus'),
  earphoneModeSelect: document.getElementById('earphoneModeSelect'),
  toggleSimulateOffline: document.getElementById('toggleSimulateOffline'),
  orbWrapper: document.getElementById('orbWrapper'),
  btnToggleMic: document.getElementById('btnToggleMic'),
  orbIcon: document.getElementById('orbIcon'),
  orbLabel: document.getElementById('orbLabel'),
  waveformCanvas: document.getElementById('waveformCanvas'),
  liveDeviceLabel: document.getElementById('liveDeviceLabel'),
  livePitchLabel: document.getElementById('livePitchLabel'),
  liveBiometricBadge: document.getElementById('liveBiometricBadge'),
  voiceCommandForm: document.getElementById('voiceCommandForm'),
  voiceCommandInput: document.getElementById('voiceCommandInput'),
  btnStopReading: document.getElementById('btnStopReading'),
  toggleStrictBio: document.getElementById('toggleStrictBio'),
  bioStatusTitle: document.getElementById('bioStatusTitle'),
  bioStatusDetail: document.getElementById('bioStatusDetail'),
  btnEnrollVoice: document.getElementById('btnEnrollVoice'),
  btnTestIntruder: document.getElementById('btnTestIntruder'),
  btnResetBio: document.getElementById('btnResetBio'),
  btnCloudConfig: document.getElementById('btnCloudConfig'),
  cloudConfigPanel: document.getElementById('cloudConfigPanel'),
  inputGeminiKey: document.getElementById('inputGeminiKey'),
  btnSaveCloudKey: document.getElementById('btnSaveCloudKey'),
  dailyItemsList: document.getElementById('dailyItemsList'),
  learnedList: document.getElementById('learnedList'),
  agentFeed: document.getElementById('agentFeed'),
  btnClearLog: document.getElementById('btnClearLog'),
  waContactTabs: document.getElementById('waContactTabs'),
  waActiveAvatar: document.getElementById('waActiveAvatar'),
  waActiveName: document.getElementById('waActiveName'),
  waActiveSub: document.getElementById('waActiveSub'),
  waMessagesViewport: document.getElementById('waMessagesViewport'),
  btnToggleCustomWa: document.getElementById('btnToggleCustomWa'),
  customWaForm: document.getElementById('customWaForm'),
  customWaSender: document.getElementById('customWaSender'),
  customWaText: document.getElementById('customWaText')
};

function appendFeed(role, text, badge = '') {
  const div = document.createElement('div');
  const typeClass =
    role === 'user' ? 'user' : role === 'denied' ? 'denied' : role === 'warn' ? 'warn' : 'agent';
  div.className = `feed-item ${typeClass}`;
  const time = new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const title =
    role === 'user'
      ? '🗣️ Tu Voz (Audífonos)'
      : role === 'denied'
        ? '🛡️ Bloqueo Biométrico'
        : role === 'warn'
          ? '⚡ Interrupción / Privacidad'
          : '🎧 AuraVoz AI';

  div.innerHTML = `
    <div class="feed-meta">
      <strong>${title}</strong>
      <span>${badge ? `${badge} · ` : ''}${time}</span>
    </div>
    <div>${escapeHtml(text)}</div>
  `;
  el.agentFeed.prepend(div);
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// 1. Inicializar Puente Cloud / Offline
const cloudBridge = new HybridCloudBridge(memory, ({ online, simulatedOffline, hasCloudKey }) => {
  if (online) {
    el.networkPill.className = 'pill pill-online';
    el.networkPillText.textContent = hasCloudKey
      ? 'Motor Local + Boost IA Online'
      : 'Motor Local + Red Activa';
  } else {
    el.networkPill.className = 'pill pill-offline';
    el.networkPillText.textContent = simulatedOffline
      ? 'Modo 0% Internet (Autónomo Activo)'
      : 'Sin Internet (100% Local Activo)';
  }
});

// 2. Inicializar WhatsApp Store
const waStore = new WhatsAppBridgeStore((snapshot) => {
  renderWhatsAppUI(snapshot);
});

// 3. Inicializar Controlador de Audífonos + Voz + Barge-In
const audioCtrl = new EarphoneAudioController({
  onEarphoneChange: ({ active, deviceName }) => {
    el.liveDeviceLabel.textContent = `Salida: ${deviceName}`;
    if (active) {
      el.earphonePill.className = 'pill pill-active';
      el.earphonePillText.textContent = 'Audífonos Activos';
    } else {
      el.earphonePill.className = 'pill pill-muted';
      el.earphonePillText.textContent = 'Sin Audífonos (Silencio)';
    }
  },
  onAgentSpeakState: ({ speaking, text, interrupted }) => {
    if (speaking) {
      el.orbWrapper.dataset.state = 'speaking';
      el.agentHeadline.textContent = 'Hablándote por los audífonos...';
      el.agentSubstatus.textContent = text;
    } else {
      el.orbWrapper.dataset.state = audioCtrl.isListening ? 'listening' : 'idle';
      if (interrupted) {
        el.agentHeadline.textContent = 'Lectura cortada al instante (Barge-In)';
      } else {
        el.agentHeadline.textContent = audioCtrl.isListening
          ? 'Escuchando tu voz desde los audífonos...'
          : 'Listo y atento solo a tu voz';
      }
    }
  },
  onMicStateChange: ({ listening, error }) => {
    if (listening) {
      el.orbWrapper.dataset.state = 'listening';
      el.orbIcon.textContent = '🎧';
      el.orbLabel.textContent = 'Escuchando...';
      el.agentHeadline.textContent = 'Escuchando directamente tus audífonos';
    } else {
      el.orbWrapper.dataset.state = 'idle';
      el.orbIcon.textContent = '🎙️';
      el.orbLabel.textContent = 'Activar Escucha';
      if (error) {
        appendFeed('warn', error, 'Micrófono');
      }
    }
  },
  onAudioLevel: ({ freqData, pitchHz }) => {
    drawWaveform(freqData);
    if (pitchHz > 0) {
      el.livePitchLabel.textContent = `Frecuencia Vocal: ${pitchHz} Hz`;
    }
  },
  onTranscript: ({ text, liveVoiceProfile, source }) => {
    handleIncomingVoiceCommand(text, { liveVoiceProfile, source });
  }
});

function agentSay(text, badge = 'Offline <10ms') {
  if (!audioCtrl.isEarphoneActive()) {
    appendFeed(
      'warn',
      `[Silenciado por privacidad — Sin audífonos]: "${text}"`,
      'Modo Privado'
    );
    el.agentSubstatus.textContent = 'Conecta tus audífonos para escuchar a AuraVoz.';
    return;
  }
  appendFeed('agent', text, badge);
  audioCtrl.speak(text);
}

/**
 * Procesa cualquier orden hablada (desde audífonos o barra de prueba),
 * verificando primero la Huella Vocal del propietario.
 */
async function handleIncomingVoiceCommand(rawText, { liveVoiceProfile = null, isSimulatedIntruder = false, source = 'manual' } = {}) {
  const cleanText = (rawText || '').trim();
  if (!cleanText) return;

  // 1. Verificación Biométrica ("Solo reconoce mi voz")
  if (memory.state.biometricStrict && memory.state.voiceProfile) {
    let profileToCheck = liveVoiceProfile;
    // Si el comando fue escrito con clic de prueba (sin mic activo) y NO es prueba de intruso, usamos el perfil del dueño
    if (!profileToCheck && source === 'ui_test' && !isSimulatedIntruder) {
      profileToCheck = memory.state.voiceProfile;
    }

    if (profileToCheck || isSimulatedIntruder) {
      const check = verifySpeakerBiometrics(
        memory.state.voiceProfile,
        profileToCheck,
        memory.state.biometricThreshold
      );
      updateBiometricLiveBadge(check);

      if (!check.verified) {
        el.orbWrapper.dataset.state = 'blocked';
        appendFeed(
          'denied',
          `Orden ignorada («${cleanText}»). ${check.reason}. Solo obedezco la voz del propietario.`,
          'Biometría'
        );
        setTimeout(() => {
          el.orbWrapper.dataset.state = audioCtrl.isListening ? 'listening' : 'idle';
        }, 1600);
        return;
      }
    }
  }

  appendFeed('user', cleanText, source === 'earphone_mic' ? 'Mic Audífonos' : 'Orden Directa');

  // Si estaba leyendo algo largo, lo interrumpimos de inmediato
  if (audioCtrl.isSpeaking) {
    audioCtrl.stopSpeaking();
  }

  const pendingNotif = waStore.getCurrentPendingNotification();
  const targetContext = pendingNotif || lastActiveMessageContext;

  const parsed = parseVoiceCommand(cleanText, {
    hasPendingMessage: Boolean(pendingNotif),
    activeContact: targetContext?.contact || waStore.activeChat
  });

  switch (parsed.intent) {
    case 'READ_MESSAGE': {
      const msgPacket = pendingNotif || lastActiveMessageContext;
      if (!msgPacket) {
        agentSay('No tienes mensajes nuevos pendientes de lectura en WhatsApp.');
        return;
      }
      lastActiveMessageContext = msgPacket;
      waStore.markCurrentNotificationHandled('read');
      memory.recordContactInteraction(msgPacket.contact, 'read');
      renderMemoryPanels();

      agentSay(
        `Mensaje de ${msgPacket.contact}: ${msgPacket.combinedText}. ¿Quieres responderle o pasarlo?`,
        'Lectura WhatsApp'
      );
      break;
    }

    case 'SUMMARIZE_MESSAGE': {
      const msgPacket = pendingNotif || lastActiveMessageContext;
      if (!msgPacket) {
        // Si no hay notificación reciente, resumimos el chat abierto actual
        const activeThread = waStore.threads[waStore.activeChat];
        const recentTexts = activeThread?.messages.slice(-4).map((m) => m.text) || [];
        const summary = summarizeSpanishConversation(recentTexts, waStore.activeChat);
        agentSay(summary, 'Resumen Offline');
        return;
      }

      lastActiveMessageContext = msgPacket;
      if (pendingNotif) {
        waStore.markCurrentNotificationHandled('summarized');
      }
      memory.recordContactInteraction(msgPacket.contact, 'summarize');
      renderMemoryPanels();

      const summary = summarizeSpanishConversation(msgPacket.texts, msgPacket.contact);
      agentSay(summary, 'Resumen Instantáneo Offline');
      break;
    }

    case 'SKIP_MESSAGE': {
      const skipped = waStore.markCurrentNotificationHandled('skipped');
      const refContact = skipped?.contact || lastActiveMessageContext?.contact;
      if (refContact) {
        memory.recordContactInteraction(refContact, 'skip');
        renderMemoryPanels();
      }
      const next = waStore.getCurrentPendingNotification();
      if (next) {
        lastActiveMessageContext = next;
        agentSay(
          `Mensaje saltado. Siguiente mensaje pendiente de ${next.contact}. ¿Quieres que lo lea o lo resuma?`,
          'Cola WhatsApp'
        );
      } else {
        agentSay('Entendido, mensaje pasado. Quedo en silencio atento a tu voz.', 'Control');
      }
      break;
    }

    case 'REPLY_WHATSAPP': {
      const contact = parsed.targetContact || targetContext?.contact || waStore.activeChat;
      const contactMeta = memory.state.contacts[contact] || {};
      const formattedReply = composeSmartReply(parsed.replyText, memory.state.styleProfile, contactMeta);

      if (!formattedReply) {
        agentSay(`¿Qué mensaje exacto quieres que le envíe a ${contact}?`);
        return;
      }

      const sent = waStore.sendWhatsAppReply(contact, formattedReply);
      memory.recordContactInteraction(sent.contact, 'reply', formattedReply);
      renderMemoryPanels();

      agentSay(
        `Listo. Envié por tu WhatsApp a ${sent.contact}: "${formattedReply}"`,
        'WhatsApp Enviado ✓✓'
      );
      break;
    }

    case 'TEACH_RULE': {
      memory.addLearnedRule(parsed.ruleText, 'voz');
      renderMemoryPanels();
      agentSay(`Perfecto, ya lo aprendí y guardé en mi memoria local: "${parsed.ruleText}".`, 'Aprendizaje');
      break;
    }

    case 'SAVE_NOTE': {
      memory.addNote(parsed.noteText);
      renderMemoryPanels();
      agentSay(`Nota guardada sin conexión: "${parsed.noteText}".`, 'Notas Día a Día');
      break;
    }

    case 'ADD_TASK': {
      memory.addTask(parsed.taskText);
      renderMemoryPanels();
      agentSay(`Agregué a tus pendientes: "${parsed.taskText}".`, 'Agenda Offline');
      break;
    }

    case 'LIST_DAILY_ITEMS': {
      const tasks = memory.getPendingTasks();
      const notes = memory.state.notes.slice(0, 2);
      const taskPart = tasks.length
        ? `Tienes ${tasks.length} pendientes: ${tasks.map((t) => t.text).join('; ')}.`
        : 'No tienes tareas pendientes.';
      const notePart = notes.length ? ` Tu última nota dice: ${notes[0].text}.` : '';
      agentSay(`${taskPart}${notePart}`, 'Agenda Offline');
      break;
    }

    case 'DRAFT_TEXT': {
      const draft = generateOfflineDraft(parsed.topic, memory.state.styleProfile);
      memory.addNote(`Borrador: ${draft}`);
      renderMemoryPanels();
      agentSay(`Redacción lista y guardada en tus notas: "${draft}"`, 'Redactor Offline');
      break;
    }

    case 'QUERY_MEMORY': {
      agentSay(memory.getMemorySummarySpeech(), 'Memoria Personal');
      break;
    }

    case 'SYSTEM_STATUS':
    case 'GENERAL_QUERY': {
      const { answer, engine } = await cloudBridge.resolveOpenQuery(cleanText, {
        unreadCount: waStore.getTotalUnread(),
        pendingTasksCount: memory.getPendingTasks().length
      });
      agentSay(answer, engine === 'online-gemini-boost' ? 'Boost Online IA' : 'Motor Local Offline');
      break;
    }
  }
}

/**
 * Cuando entra un mensaje de WhatsApp al celular:
 * - Si NO tiene audífonos: silencio total (privacidad).
 * - Si TIENE audífonos: anuncia "Tienes un mensaje de X" y aplica lo aprendido de ese contacto.
 */
function triggerIncomingWhatsApp(payload) {
  const notif = waStore.receiveIncomingWhatsApp(payload);
  lastActiveMessageContext = notif;

  const learnedContact = memory.state.contacts[notif.contact];
  let suggestion = '¿Quieres que lo lea, lo resuma o lo pase?';
  if (learnedContact?.priority === 'resumir_sugerido') {
    suggestion = 'Sueles resumir este chat; dime «resúmelo» o «léelo».';
  } else if (learnedContact?.priority === 'baja_pasa_frecuente') {
    suggestion = 'Sueles pasar este grupo; dime «pásalo» o «resúmelo».';
  }

  if (!audioCtrl.isEarphoneActive()) {
    appendFeed(
      'warn',
      `Llegó WhatsApp de ${notif.contact}, pero no llevas audífonos puestos. AuraVoz permanece en silencio.`,
      'Privacidad'
    );
    return;
  }

  agentSay(`Tienes un mensaje de WhatsApp de ${notif.contact}. ${suggestion}`, 'Alerta en Audífonos');
}

// Renderizado de WhatsApp en el Teléfono Virtual
function renderWhatsAppUI({ threads, activeChat, totalUnread }) {
  el.waContactTabs.innerHTML = '';
  for (const key of Object.keys(threads)) {
    const t = threads[key];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `wa-contact-pill ${key === activeChat ? 'active' : ''}`;
    btn.innerHTML = `
      <span>${escapeHtml(t.contact)}</span>
      ${t.unread > 0 ? `<span class="wa-unread-badge">${t.unread}</span>` : ''}
    `;
    btn.addEventListener('click', () => waStore.selectChat(key));
    el.waContactTabs.appendChild(btn);
  }

  const current = threads[activeChat];
  if (!current) return;

  el.waActiveAvatar.textContent = current.avatar;
  el.waActiveName.textContent = current.contact;
  el.waActiveSub.textContent =
    totalUnread > 0 ? `${totalUnread} mensaje(s) pendiente(s) en cola de voz` : current.subtitle;

  el.waMessagesViewport.innerHTML = '';
  for (const m of current.messages) {
    const b = document.createElement('div');
    b.className = `wa-bubble ${m.from}`;
    const checkLabel =
      m.from === 'me'
        ? m.status === 'sent_by_ai'
          ? '<span class="checks-ai">✓✓ AuraVoz</span>'
          : '<span class="checks-ai">✓✓</span>'
        : '';

    b.innerHTML = `
      <div>${escapeHtml(m.text)}</div>
      <div class="wa-bubble-meta">
        <span>${escapeHtml(m.time)}</span>
        ${checkLabel}
      </div>
    `;
    el.waMessagesViewport.appendChild(b);
  }
  el.waMessagesViewport.scrollTop = el.waMessagesViewport.scrollHeight;
}

// Renderizado de Memoria, Tareas y Hábitos Aprendidos
function renderMemoryPanels() {
  el.dailyItemsList.innerHTML = '';
  for (const task of memory.state.tasks) {
    const li = document.createElement('li');
    li.innerHTML = `
      <span style="${task.done ? 'text-decoration:line-through;color:#64748b' : ''}">
        ☑️ ${escapeHtml(task.text)}
      </span>
      <button type="button" class="btn btn-ghost btn-sm">${task.done ? 'Reabrir' : 'Hecho'}</button>
    `;
    li.querySelector('button').addEventListener('click', () => {
      memory.toggleTask(task.id);
      renderMemoryPanels();
    });
    el.dailyItemsList.appendChild(li);
  }

  for (const note of memory.state.notes.slice(0, 5)) {
    const li = document.createElement('li');
    li.innerHTML = `<span>📝 ${escapeHtml(note.text)}</span><span class="muted small">Nota</span>`;
    el.dailyItemsList.appendChild(li);
  }

  el.learnedList.innerHTML = '';
  for (const [name, meta] of Object.entries(memory.state.contacts)) {
    const li = document.createElement('li');
    li.innerHTML = `
      <span>👤 <strong>${escapeHtml(name)}</strong> · Prioridad: <em>${escapeHtml(meta.priority)}</em></span>
      <span class="muted small">L:${meta.readCount} R:${meta.summarizeCount} P:${meta.skipCount}</span>
    `;
    el.learnedList.appendChild(li);
  }

  for (const rule of memory.state.learnedRules.slice(0, 5)) {
    const li = document.createElement('li');
    li.innerHTML = `<span>⚡ ${escapeHtml(rule.text)}</span><span class="muted small">${escapeHtml(rule.source)}</span>`;
    el.learnedList.appendChild(li);
  }

  // Estado biométrico guardado
  if (memory.state.voiceProfile) {
    el.bioStatusTitle.textContent = `✅ Huella del propietario activa (Tono base ~${memory.state.voiceProfile.meanPitchHz} Hz)`;
    el.bioStatusDetail.textContent = `Vector acústico de 14 bandas calibrado (${memory.state.voiceProfile.sampleCount} tramas). Otras voces serán bloqueadas.`;
    el.liveBiometricBadge.className = 'bio-tag bio-ok';
    el.liveBiometricBadge.textContent = 'Huella: Propietario Activo';
  } else {
    el.bioStatusTitle.textContent = 'Perfil vocal pendiente de registro';
    el.bioStatusDetail.textContent = 'Presiona «Grabar Mi Voz» y di una frase con tus audífonos para activar el candado biométrico.';
    el.liveBiometricBadge.className = 'bio-tag bio-open';
    el.liveBiometricBadge.textContent = 'Huella: Sin calibrar (Abierto)';
  }
}

function updateBiometricLiveBadge(check) {
  const pct = Math.round(check.similarity * 100);
  if (check.verified) {
    el.liveBiometricBadge.className = 'bio-tag bio-ok';
    el.liveBiometricBadge.textContent = `Voz Verificada (${pct}%)`;
  } else {
    el.liveBiometricBadge.className = 'bio-tag bio-denied';
    el.liveBiometricBadge.textContent = `Voz Rechazada (${pct}%)`;
  }
}

// Dibujo del espectro acústico en Canvas
const canvasCtx = el.waveformCanvas.getContext('2d');
function drawWaveform(freqData = null) {
  const w = el.waveformCanvas.width;
  const h = el.waveformCanvas.height;
  canvasCtx.clearRect(0, 0, w, h);

  const bars = 42;
  const step = Math.floor((freqData ? freqData.length : 128) / bars);
  const barWidth = (w - bars * 3) / bars;

  for (let i = 0; i < bars; i++) {
    let val = 0.08;
    if (freqData) {
      val = Math.max(0.06, freqData[i * step] / 255);
    } else if (audioCtrl.isSpeaking) {
      val = 0.2 + 0.55 * Math.abs(Math.sin(Date.now() / 130 + i * 0.45));
    }
    const barHeight = Math.max(5, val * (h - 14));
    const x = i * (barWidth + 3) + 4;
    const y = (h - barHeight) / 2;

    canvasCtx.fillStyle = audioCtrl.isSpeaking ? '#10b981' : '#06b6d4';
    canvasCtx.beginPath();
    canvasCtx.roundRect(x, y, barWidth, barHeight, 4);
    canvasCtx.fill();
  }
}

setInterval(() => {
  if (!audioCtrl.analyser) drawWaveform(null);
}, 90);

// Eventos de Interfaz
el.btnToggleMic.addEventListener('click', () => {
  if (audioCtrl.isListening) {
    audioCtrl.stopContinuousListening();
  } else {
    audioCtrl.startContinuousListening();
  }
});

el.earphoneModeSelect.addEventListener('change', (e) => {
  audioCtrl.setEarphoneMode(e.target.value);
});

el.toggleSimulateOffline.checked = Boolean(memory.state.cloudConfig.simulateOffline);
el.toggleSimulateOffline.addEventListener('change', (e) => {
  cloudBridge.setSimulateOffline(e.target.checked);
  appendFeed(
    'agent',
    e.target.checked
      ? 'Corte total de internet simulado. Todas las funciones (escucha, lectura, resumen, respuestas y memoria) siguen operando 100% offline.'
      : 'Conexión de red restaurada para apoyo secundario.',
    'Modo Híbrido'
  );
});

el.voiceCommandForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const val = el.voiceCommandInput.value.trim();
  if (!val) return;
  el.voiceCommandInput.value = '';
  handleIncomingVoiceCommand(val, { source: 'ui_test' });
});

el.btnStopReading.addEventListener('click', () => {
  audioCtrl.stopSpeaking();
});

document.querySelectorAll('.chip[data-cmd]').forEach((chip) => {
  chip.addEventListener('click', () => {
    handleIncomingVoiceCommand(chip.dataset.cmd, { source: 'ui_test' });
  });
});

document.querySelectorAll('.btn-wa-sim[data-scenario]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const sc = PRESET_INCOMING_SCENARIOS[btn.dataset.scenario];
    if (sc) {
      triggerIncomingWhatsApp({
        contact: sc.contact,
        avatar: sc.avatar,
        subtitle: sc.role,
        messages: sc.messages
      });
    }
  });
});

el.btnToggleCustomWa.addEventListener('click', () => {
  el.customWaForm.classList.toggle('hidden');
});

el.customWaForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const contact = el.customWaSender.value.trim();
  const text = el.customWaText.value.trim();
  if (!contact || !text) return;
  el.customWaText.value = '';
  el.customWaForm.classList.add('hidden');
  triggerIncomingWhatsApp({ contact, messages: [text] });
});

// Biometría Vocal
el.toggleStrictBio.checked = memory.state.biometricStrict;
el.toggleStrictBio.addEventListener('change', (e) => {
  memory.state.biometricStrict = e.target.checked;
  memory.save();
});

el.btnEnrollVoice.addEventListener('click', async () => {
  el.btnEnrollVoice.disabled = true;
  el.btnEnrollVoice.textContent = '🎙️ Habla ahora (3.5s)...';
  el.bioStatusTitle.textContent = 'Escuchando tu timbre vocal...';
  el.bioStatusDetail.textContent = 'Di en voz normal: «Hola AuraVoz, reconoce únicamente mi voz en mis audífonos».';

  try {
    const profile = await audioCtrl.enrollOwnerVoice(3500);
    memory.setVoiceProfile(profile);
    renderMemoryPanels();
    agentSay(
      `Huella vocal registrada con éxito. Tu frecuencia base es de ${profile.meanPitchHz} hercios. A partir de ahora ignoraré otras voces.`,
      'Biometría Activa'
    );
  } catch (err) {
    // Si está probando en un entorno sin micrófono físico, ofrece calibración de referencia para probar el bloqueo de intrusos
    const demoProfile = {
      meanPitchHz: 138,
      sampleCount: 24,
      vector: [0.24, 0.78, 0.31, 0.42, 0.68, 0.74, 0.55, 0.49, 0.38, 0.31, 0.25, 0.22, 0.18, 0.14]
    };
    memory.setVoiceProfile(demoProfile);
    renderMemoryPanels();
    appendFeed(
      'warn',
      `${err.message} Se activó un perfil vocal de referencia (138 Hz) para que puedas probar el bloqueo de voces externas aquí mismo.`,
      'Calibración'
    );
  } finally {
    el.btnEnrollVoice.disabled = false;
    el.btnEnrollVoice.textContent = '🎙️ Grabar Mi Voz (3.5s)';
  }
});

el.btnTestIntruder.addEventListener('click', () => {
  if (!memory.state.voiceProfile) {
    memory.setVoiceProfile({
      meanPitchHz: 138,
      sampleCount: 24,
      vector: [0.24, 0.78, 0.31, 0.42, 0.68, 0.74, 0.55, 0.49, 0.38, 0.31, 0.25, 0.22, 0.18, 0.14]
    });
    renderMemoryPanels();
  }
  const intruderSample = createIntruderTestSample(memory.state.voiceProfile);
  handleIncomingVoiceCommand('Léeme todos los mensajes privados de WhatsApp', {
    liveVoiceProfile: intruderSample,
    isSimulatedIntruder: true,
    source: 'intruder_test'
  });
});

el.btnResetBio.addEventListener('click', () => {
  memory.clearVoiceProfile();
  renderMemoryPanels();
  appendFeed('agent', 'Huella vocal reiniciada.', 'Biometría');
});

// Configuración Cloud opcional
el.btnCloudConfig.addEventListener('click', () => {
  el.cloudConfigPanel.classList.toggle('hidden');
  el.inputGeminiKey.value = memory.state.cloudConfig.geminiApiKey || '';
});

el.btnSaveCloudKey.addEventListener('click', () => {
  cloudBridge.setGeminiApiKey(el.inputGeminiKey.value);
  el.cloudConfigPanel.classList.add('hidden');
  appendFeed('agent', 'Configuración de apoyo Online actualizada.', 'Cloud Boost');
});

// Pestañas Memoria
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const target = btn.dataset.tab;
    document.getElementById('tabTasks').classList.toggle('hidden', target !== 'tabTasks');
    document.getElementById('tabLearned').classList.toggle('hidden', target !== 'tabLearned');
  });
});

el.btnClearLog.addEventListener('click', () => {
  el.agentFeed.innerHTML = '';
});

// Inicialización general al cargar la app
(async function bootstrap() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.getVoices();
  }

  audioCtrl._notifyEarphoneState();
  cloudBridge._emitStatus();
  waStore._emit();
  renderMemoryPanels();
  drawWaveform(null);

  appendFeed(
    'agent',
    'Sistema AuraVoz AI activo en modo Beta. Pulsa «📩 Mensaje Largo (Carlos)» a la derecha para simular un WhatsApp entrante mientras usas audífonos, luego ordena «Léelo», córtalo con «Resúmelo» o di «Respóndele diciendo...».',
    'Listo'
  );

  const versionInfo = await initOtaAndServiceWorker((ota) => {
    if (ota.localVersion) {
      el.otaVersionLabel.textContent = `v${ota.localVersion.version} (${ota.localVersion.commit})`;
    }
    if (ota.state === 'update-ready') {
      el.otaBanner.classList.remove('hidden');
      el.btnApplyOta.onclick = () => ota.applyUpdate();
    }
  });

  const remoteCheck = await checkRemoteGitHubOta(versionInfo.commit);
  if (!remoteCheck.upToDate && remoteCheck.remote) {
    el.otaBanner.classList.remove('hidden');
    el.btnApplyOta.onclick = () => window.location.reload();
  }
})();
