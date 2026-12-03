/**
 * AuraVoz AI — Orquestador Principal App Móvil (APK Android Nativo + PWA Móvil)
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
import {
  isNativeAndroidApp,
  getAndroidPermissionsState,
  openWhatsAppNotificationPermissionSettings,
  toggleAndroidPocketService,
  sendNativeWhatsAppReply
} from './nativeBridge.js';

const memory = new PersonalMemoryStore();
let lastActiveMessageContext = null;
let pocketBgActive = true;

const el = {
  pocketOverlay: document.getElementById('pocketOverlay'),
  btnEnterPocket: document.getElementById('btnEnterPocket'),
  btnExitPocket: document.getElementById('btnExitPocket'),
  platformBadge: document.getElementById('platformBadge'),
  nativeSetupCard: document.getElementById('nativeSetupCard'),
  btnGrantNotifAccess: document.getElementById('btnGrantNotifAccess'),
  btnTogglePocketBg: document.getElementById('btnTogglePocketBg'),
  desktopInstallCard: document.getElementById('desktopInstallCard'),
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
  btnTestButlerHome: document.getElementById('btnTestButlerHome'),
  btnPreviewButler: document.getElementById('btnPreviewButler'),
  butlerVoiceSelect: document.getElementById('butlerVoiceSelect'),
  butlerPitchRange: document.getElementById('butlerPitchRange'),
  pitchValueLabel: document.getElementById('pitchValueLabel'),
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
  customWaText: document.getElementById('customWaText'),
  navWaBadge: document.getElementById('navWaBadge')
};

function switchMobileTab(viewId) {
  document.querySelectorAll('.m-view').forEach((sec) => {
    sec.classList.toggle('hidden', sec.id !== viewId);
  });
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewId);
  });
}

document.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
  btn.addEventListener('click', () => switchMobileTab(btn.dataset.view));
});

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function appendFeed(role, text, badge = '') {
  const div = document.createElement('div');
  const typeClass =
    role === 'user' ? 'user' : role === 'denied' ? 'denied' : role === 'warn' ? 'warn' : 'agent';
  div.className = `feed-item ${typeClass}`;
  const time = new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
  const title =
    role === 'user'
      ? '🗣️ Tu Voz'
      : role === 'denied'
        ? '🛡️ Voz Bloqueada'
        : role === 'warn'
          ? '⚡ Aviso'
          : '🎧 AuraVoz';

  div.innerHTML = `
    <div class="feed-meta">
      <strong>${title}</strong>
      <span>${badge ? `${badge} · ` : ''}${time}</span>
    </div>
    <div>${escapeHtml(text)}</div>
  `;
  el.agentFeed.prepend(div);
}

// Puente Híbrido Local + Cloud opcional
const cloudBridge = new HybridCloudBridge(memory, ({ online, simulatedOffline, hasCloudKey }) => {
  if (online) {
    el.networkPill.className = 'mini-pill pill-net';
    el.networkPillText.textContent = hasCloudKey ? 'Local+IA' : 'Híbrido';
  } else {
    el.networkPill.className = 'mini-pill pill-warn';
    el.networkPillText.textContent = simulatedOffline ? '0% Red' : 'Offline';
  }
});

// Almacén y Puente WhatsApp
const waStore = new WhatsAppBridgeStore((snapshot) => {
  renderWhatsAppUI(snapshot);
});

// Controlador de Audífonos, Biometría DSP y Escucha Continua
const audioCtrl = new EarphoneAudioController({
  onEarphoneChange: ({ active, deviceName }) => {
    el.liveDeviceLabel.textContent = deviceName;
    if (active) {
      el.earphonePill.className = 'mini-pill pill-ok';
      el.earphonePillText.textContent = 'Audífonos';
    } else {
      el.earphonePill.className = 'mini-pill pill-warn';
      el.earphonePillText.textContent = 'Sin Audífonos';
    }
  },
  onAgentSpeakState: ({ speaking, text, interrupted }) => {
    if (speaking) {
      el.orbWrapper.dataset.state = 'speaking';
      el.agentHeadline.textContent = 'Hablándote al oído...';
      el.agentSubstatus.textContent = text;
    } else {
      el.orbWrapper.dataset.state = audioCtrl.isListening ? 'listening' : 'idle';
      el.agentHeadline.textContent = interrupted
        ? 'Lectura cortada al instante'
        : audioCtrl.isListening
          ? 'Escuchando tus audífonos...'
          : 'Atento solo a tu voz';
    }
  },
  onMicStateChange: ({ listening, error }) => {
    if (listening) {
      el.orbWrapper.dataset.state = 'listening';
      el.orbIcon.textContent = '🎧';
      el.orbLabel.textContent = 'Escuchando...';
    } else {
      el.orbWrapper.dataset.state = 'idle';
      el.orbIcon.textContent = '🎙️';
      el.orbLabel.textContent = 'Toca para Escuchar';
      if (error) appendFeed('warn', error, 'Audio');
    }
  },
  onAudioLevel: ({ freqData, pitchHz }) => {
    drawWaveform(freqData);
    if (pitchHz > 0) {
      el.livePitchLabel.textContent = `Tono: ${pitchHz} Hz`;
    }
  },
  onTranscript: ({ text, liveVoiceProfile, source }) => {
    handleIncomingVoiceCommand(text, { liveVoiceProfile, source });
  }
});

function agentSay(text, badge = 'Offline') {
  if (!audioCtrl.isEarphoneActive()) {
    appendFeed('warn', `[Silenciado sin audífonos]: "${text}"`, 'Privacidad');
    return;
  }
  appendFeed('agent', text, badge);
  audioCtrl.speak(text);
}

async function handleIncomingVoiceCommand(rawText, { liveVoiceProfile = null, isSimulatedIntruder = false, source = 'manual' } = {}) {
  const cleanText = (rawText || '').trim();
  if (!cleanText) return;

  if (memory.state.biometricStrict && memory.state.voiceProfile) {
    let profileToCheck = liveVoiceProfile;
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
          `Orden ignorada («${cleanText}»). ${check.reason}. Solo obedezco tu voz.`,
          'Biometría'
        );
        setTimeout(() => {
          el.orbWrapper.dataset.state = audioCtrl.isListening ? 'listening' : 'idle';
        }, 1500);
        return;
      }
    }
  }

  appendFeed('user', cleanText, source === 'earphone_mic' ? 'Audífonos' : 'Orden');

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
        agentSay('Disculpe señor, por el momento no tiene mensajes nuevos pendientes en WhatsApp.');
        return;
      }
      lastActiveMessageContext = msgPacket;
      waStore.markCurrentNotificationHandled('read');
      memory.recordContactInteraction(msgPacket.contact, 'read');
      renderMemoryPanels();

      agentSay(`Con gusto, señor. Mensaje de ${msgPacket.contact}: ${msgPacket.combinedText}. ¿Desea responderle o lo pasamos?`, 'WhatsApp');
      break;
    }

    case 'SUMMARIZE_MESSAGE': {
      const msgPacket = pendingNotif || lastActiveMessageContext;
      if (!msgPacket) {
        const activeThread = waStore.threads[waStore.activeChat];
        const recentTexts = activeThread?.messages.slice(-4).map((m) => m.text) || [];
        agentSay(summarizeSpanishConversation(recentTexts, waStore.activeChat), 'Resumen Offline');
        return;
      }

      lastActiveMessageContext = msgPacket;
      if (pendingNotif) waStore.markCurrentNotificationHandled('summarized');
      memory.recordContactInteraction(msgPacket.contact, 'summarize');
      renderMemoryPanels();

      agentSay(summarizeSpanishConversation(msgPacket.texts, msgPacket.contact), 'Resumen Offline');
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
        agentSay(`Entendido, señor. Siguiente mensaje pendiente de ${next.contact}. ¿Desea escucharlo o resumirlo?`, 'WhatsApp');
      } else {
        agentSay('Muy bien, señor. Mensaje descartado. Quedo a sus órdenes en los audífonos.', 'Mayordomo');
      }
      break;
    }

    case 'REPLY_WHATSAPP': {
      const contact = parsed.targetContact || targetContext?.contact || waStore.activeChat;
      const contactMeta = memory.state.contacts[contact] || {};
      const formattedReply = composeSmartReply(parsed.replyText, memory.state.styleProfile, contactMeta);

      if (!formattedReply) {
        agentSay(`Disculpe señor, ¿qué mensaje exacto desea que envíe a ${contact}?`);
        return;
      }

      // Intentar envío real por RemoteInput en APK Android + actualizar vista WhatsApp
      const nativeRes = sendNativeWhatsAppReply(contact, formattedReply);
      const sent = waStore.sendWhatsAppReply(contact, formattedReply);
      memory.recordContactInteraction(sent.contact, 'reply', formattedReply);
      renderMemoryPanels();

      agentSay(
        `Enseguida, señor. He enviado su respuesta por WhatsApp a ${sent.contact}: "${formattedReply}"`,
        nativeRes.sentNative ? 'WhatsApp Real ✓✓' : 'WhatsApp ✓✓'
      );
      break;
    }

    case 'TEACH_RULE': {
      memory.addLearnedRule(parsed.ruleText, 'voz');
      renderMemoryPanels();
      agentSay(`Tomado en cuenta, señor. He memorizado su instrucción: "${parsed.ruleText}".`, 'Memoria');
      break;
    }

    case 'SAVE_NOTE': {
      memory.addNote(parsed.noteText);
      renderMemoryPanels();
      agentSay(`Anotado en su registro privado, señor: "${parsed.noteText}".`, 'Notas');
      break;
    }

    case 'ADD_TASK': {
      memory.addTask(parsed.taskText);
      renderMemoryPanels();
      agentSay(`Agendado en sus pendientes, señor: "${parsed.taskText}".`, 'Agenda');
      break;
    }

    case 'LIST_DAILY_ITEMS': {
      const tasks = memory.getPendingTasks();
      const notes = memory.state.notes.slice(0, 2);
      const taskPart = tasks.length
        ? `Tienes ${tasks.length} pendientes: ${tasks.map((t) => t.text).join('; ')}.`
        : 'Sin tareas pendientes.';
      const notePart = notes.length ? ` Última nota: ${notes[0].text}.` : '';
      agentSay(`${taskPart}${notePart}`, 'Día a Día');
      break;
    }

    case 'DRAFT_TEXT': {
      const draft = generateOfflineDraft(parsed.topic, memory.state.styleProfile);
      memory.addNote(`Borrador: ${draft}`);
      renderMemoryPanels();
      agentSay(`Borrador listo: "${draft}"`, 'Redactor');
      break;
    }

    case 'QUERY_MEMORY': {
      agentSay(memory.getMemorySummarySpeech(), 'Aprendizaje');
      break;
    }

    case 'SYSTEM_STATUS':
    case 'GENERAL_QUERY': {
      const { answer, engine } = await cloudBridge.resolveOpenQuery(cleanText, {
        unreadCount: waStore.getTotalUnread(),
        pendingTasksCount: memory.getPendingTasks().length
      });
      agentSay(answer, engine === 'online-gemini-boost' ? 'IA Online' : 'Offline');
      break;
    }
  }
}

function triggerIncomingWhatsApp(payload) {
  const notif = waStore.receiveIncomingWhatsApp(payload);
  lastActiveMessageContext = notif;

  const learnedContact = memory.state.contacts[notif.contact];
  let suggestion = '¿Desea que proceda a leerlo, que lo resuma o lo pasamos?';
  if (learnedContact?.priority === 'resumir_sugerido') {
    suggestion = 'Como es habitual en este chat, señor, ¿prefiere que se lo resuma directamente?';
  } else if (learnedContact?.priority === 'baja_pasa_frecuente') {
    suggestion = 'Suele descartar este grupo, señor. Diga «pásalo» o «resúmelo».';
  }

  if (!audioCtrl.isEarphoneActive()) {
    appendFeed('warn', `WhatsApp de ${notif.contact} recibido en silencio (sin audífonos).`, 'Privacidad');
    return;
  }

  agentSay(`Disculpe señor, tiene un mensaje nuevo de ${notif.contact}. ${suggestion}`, 'Mayordomo');
}

// Callback global invocado por WhatsAppNotificationService.kt dentro del APK Android real
if (typeof window !== 'undefined') {
  window.onNativeWhatsAppMessage = (sender, messageText) => {
    triggerIncomingWhatsApp({
      contact: String(sender || 'Contacto WhatsApp'),
      subtitle: 'WhatsApp del Celular',
      messages: [String(messageText || '')]
    });
  };
}

function renderWhatsAppUI({ threads, activeChat, totalUnread }) {
  if (totalUnread > 0) {
    el.navWaBadge.textContent = String(totalUnread);
    el.navWaBadge.classList.remove('hidden');
  } else {
    el.navWaBadge.classList.add('hidden');
  }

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
    totalUnread > 0 ? `${totalUnread} mensaje(s) sin leer` : current.subtitle;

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

function renderMemoryPanels() {
  el.dailyItemsList.innerHTML = '';
  for (const task of memory.state.tasks) {
    const li = document.createElement('li');
    li.innerHTML = `
      <span style="${task.done ? 'text-decoration:line-through;color:#64748b' : ''}">
        ☑️ ${escapeHtml(task.text)}
      </span>
      <button type="button" class="btn btn-ghost btn-sm">${task.done ? 'Reabrir' : 'OK'}</button>
    `;
    li.querySelector('button').addEventListener('click', () => {
      memory.toggleTask(task.id);
      renderMemoryPanels();
    });
    el.dailyItemsList.appendChild(li);
  }

  for (const note of memory.state.notes.slice(0, 6)) {
    const li = document.createElement('li');
    li.innerHTML = `<span>📝 ${escapeHtml(note.text)}</span><span class="muted small">Nota</span>`;
    el.dailyItemsList.appendChild(li);
  }

  el.learnedList.innerHTML = '';
  for (const [name, meta] of Object.entries(memory.state.contacts)) {
    const li = document.createElement('li');
    li.innerHTML = `
      <span>👤 <strong>${escapeHtml(name)}</strong> (${escapeHtml(meta.priority)})</span>
      <span class="muted small">L:${meta.readCount} R:${meta.summarizeCount} P:${meta.skipCount}</span>
    `;
    el.learnedList.appendChild(li);
  }

  for (const rule of memory.state.learnedRules.slice(0, 5)) {
    const li = document.createElement('li');
    li.innerHTML = `<span>⚡ ${escapeHtml(rule.text)}</span>`;
    el.learnedList.appendChild(li);
  }

  if (memory.state.voiceProfile) {
    el.bioStatusTitle.textContent = `✅ Tu voz activa (~${memory.state.voiceProfile.meanPitchHz} Hz)`;
    el.bioStatusDetail.textContent = 'Candado biométrico activo. Otras voces son ignoradas.';
    el.liveBiometricBadge.className = 'bio-tag bio-ok';
    el.liveBiometricBadge.textContent = 'Tu Voz Activa';
  } else {
    el.bioStatusTitle.textContent = 'Perfil vocal pendiente';
    el.bioStatusDetail.textContent = 'Toca «Grabar Mi Voz» en la pestaña Mi Voz para blindarlo.';
    el.liveBiometricBadge.className = 'bio-tag bio-open';
    el.liveBiometricBadge.textContent = 'Voz: Abierta';
  }
}

function updateBiometricLiveBadge(check) {
  const pct = Math.round(check.similarity * 100);
  if (check.verified) {
    el.liveBiometricBadge.className = 'bio-tag bio-ok';
    el.liveBiometricBadge.textContent = `Tu Voz (${pct}%)`;
  } else {
    el.liveBiometricBadge.className = 'bio-tag bio-denied';
    el.liveBiometricBadge.textContent = `Rechazada (${pct}%)`;
  }
}

const canvasCtx = el.waveformCanvas.getContext('2d');
function drawWaveform(freqData = null) {
  const w = el.waveformCanvas.width;
  const h = el.waveformCanvas.height;
  canvasCtx.clearRect(0, 0, w, h);

  const bars = 32;
  const step = Math.floor((freqData ? freqData.length : 128) / bars);
  const barWidth = (w - bars * 3) / bars;

  for (let i = 0; i < bars; i++) {
    let val = 0.1;
    if (freqData) {
      val = Math.max(0.08, freqData[i * step] / 255);
    } else if (audioCtrl.isSpeaking) {
      val = 0.22 + 0.55 * Math.abs(Math.sin(Date.now() / 120 + i * 0.5));
    }
    const barHeight = Math.max(4, val * (h - 10));
    const x = i * (barWidth + 3) + 3;
    const y = (h - barHeight) / 2;

    canvasCtx.fillStyle = audioCtrl.isSpeaking ? '#10b981' : '#06b6d4';
    canvasCtx.beginPath();
    canvasCtx.roundRect(x, y, barWidth, barHeight, 3);
    canvasCtx.fill();
  }
}

setInterval(() => {
  if (!audioCtrl.analyser) drawWaveform(null);
}, 95);

// Modo Bolsillo OLED
el.btnEnterPocket.addEventListener('click', () => {
  el.pocketOverlay.classList.remove('hidden');
  if (isNativeAndroidApp()) toggleAndroidPocketService(true);
});
el.btnExitPocket.addEventListener('click', () => {
  el.pocketOverlay.classList.add('hidden');
});

// Controles principales
el.btnToggleMic.addEventListener('click', () => {
  if (audioCtrl.isListening) {
    audioCtrl.stopContinuousListening();
  } else {
    audioCtrl.startContinuousListening();
  }
});

el.earphoneModeSelect.value = audioCtrl.earphoneMode;
el.earphoneModeSelect.addEventListener('change', (e) => {
  audioCtrl.setEarphoneMode(e.target.value);
});

el.toggleSimulateOffline.checked = Boolean(memory.state.cloudConfig.simulateOffline);
el.toggleSimulateOffline.addEventListener('change', (e) => {
  cloudBridge.setSimulateOffline(e.target.checked);
  appendFeed(
    'agent',
    e.target.checked
      ? 'Modo 0% Internet activado. Todo funciona 100% en tu celular.'
      : 'Red habilitada como apoyo secundario.',
    'Offline'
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

document.querySelectorAll('.btn-wa-pill[data-scenario]').forEach((btn) => {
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

// Biometría
el.toggleStrictBio.checked = memory.state.biometricStrict;
el.toggleStrictBio.addEventListener('change', (e) => {
  memory.state.biometricStrict = e.target.checked;
  memory.save();
});

el.btnEnrollVoice.addEventListener('click', async () => {
  el.btnEnrollVoice.disabled = true;
  el.btnEnrollVoice.textContent = '🎙️ Habla ahora (3.5s)...';
  try {
    const profile = await audioCtrl.enrollOwnerVoice(3500);
    memory.setVoiceProfile(profile);
    renderMemoryPanels();
    agentSay(`Tu voz quedó registrada (${profile.meanPitchHz} Hz). Ignoraré otras voces.`, 'Biometría');
  } catch (err) {
    const demoProfile = {
      meanPitchHz: 138,
      sampleCount: 24,
      vector: [0.24, 0.78, 0.31, 0.42, 0.68, 0.74, 0.55, 0.49, 0.38, 0.31, 0.25, 0.22, 0.18, 0.14]
    };
    memory.setVoiceProfile(demoProfile);
    renderMemoryPanels();
    appendFeed('warn', `${err.message} Se calibró perfil base de prueba (138 Hz).`, 'Mi Voz');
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
  switchMobileTab('viewHome');
  handleIncomingVoiceCommand('Léeme los mensajes privados de WhatsApp', {
    liveVoiceProfile: intruderSample,
    isSimulatedIntruder: true,
    source: 'intruder_test'
  });
});

el.btnResetBio.addEventListener('click', () => {
  memory.clearVoiceProfile();
  renderMemoryPanels();
});

// Controles de Voz Varonil de Mayordomo
function populateButlerVoices() {
  if (!el.butlerVoiceSelect) return;
  const voices = audioCtrl.getAvailableSpanishVoices();
  const prev = el.butlerVoiceSelect.value;
  el.butlerVoiceSelect.innerHTML = '<option value="">Automático (Mejor Voz Varonil Español)</option>';
  for (const v of voices) {
    const opt = document.createElement('option');
    opt.value = v.voiceURI;
    opt.textContent = `${v.name} (${v.lang})`;
    el.butlerVoiceSelect.appendChild(opt);
  }
  if (prev) el.butlerVoiceSelect.value = prev;
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  window.speechSynthesis.onvoiceschanged = populateButlerVoices;
}

function playButlerGreeting() {
  const { voice } = audioCtrl.pickBestButlerVoice();
  const vLabel = voice ? `Timbre: ${voice.name.split(' ').slice(0, 3).join(' ')}` : 'Voz Barítono';
  agentSay(
    'A sus órdenes, señor. Mi voz de mayordomo está calibrada en sus audífonos para asistirle en sus mensajes de WhatsApp y tareas del día.',
    vLabel
  );
}

el.btnTestButlerHome?.addEventListener('click', playButlerGreeting);
el.btnPreviewButler?.addEventListener('click', playButlerGreeting);

el.butlerVoiceSelect?.addEventListener('change', (e) => {
  audioCtrl.setPreferredVoiceURI(e.target.value);
  playButlerGreeting();
});

el.butlerPitchRange?.addEventListener('input', (e) => {
  const val = Number(e.target.value).toFixed(2);
  if (el.pitchValueLabel) el.pitchValueLabel.textContent = val;
  audioCtrl.setButlerVoiceDepth(val);
});

// Permisos nativos en APK Android
el.btnGrantNotifAccess?.addEventListener('click', () => {
  openWhatsAppNotificationPermissionSettings();
});

el.btnTogglePocketBg?.addEventListener('click', () => {
  pocketBgActive = !pocketBgActive;
  toggleAndroidPocketService(pocketBgActive);
  el.btnTogglePocketBg.textContent = `Servicio 2º Plano: ${pocketBgActive ? 'ON' : 'OFF'}`;
});

// Cloud opcional y pestañas
el.btnCloudConfig.addEventListener('click', () => {
  el.cloudConfigPanel.classList.toggle('hidden');
  el.inputGeminiKey.value = memory.state.cloudConfig.geminiApiKey || '';
});

el.btnSaveCloudKey.addEventListener('click', () => {
  cloudBridge.setGeminiApiKey(el.inputGeminiKey.value);
  el.cloudConfigPanel.classList.add('hidden');
});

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

// Bootstrap Móvil
(async function bootstrap() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.getVoices();
    setTimeout(populateButlerVoices, 250);
  }

  if (isNativeAndroidApp()) {
    el.platformBadge.textContent = 'ANDROID APK';
    el.desktopInstallCard?.classList.add('hidden');
    const perms = getAndroidPermissionsState();
    if (!perms.notificationListenerGranted) {
      el.nativeSetupCard.classList.remove('hidden');
    }
    toggleAndroidPocketService(true);
  }

  audioCtrl._notifyEarphoneState();
  cloudBridge._emitStatus();
  waStore._emit();
  renderMemoryPanels();
  drawWaveform(null);

  appendFeed(
    'agent',
    isNativeAndroidApp()
      ? 'AuraVoz Android activo en tu celular. Conecta tus audífonos y activa el acceso a notificaciones de WhatsApp arriba si aún no lo hiciste.'
      : 'App Móvil lista. Escanea el código QR a la derecha para instalar el APK nativo en tu celular Android, o pruébala aquí mismo.',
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
