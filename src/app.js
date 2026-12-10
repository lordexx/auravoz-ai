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
import { BUTLER_PERSONAS, DEFAULT_BUTLER_ID } from './butlerVoicesCatalog.js';
import { WhatsAppBridgeStore } from './whatsappSim.js';
import { HybridCloudBridge } from './cloudBoost.js';
import { initOtaAndServiceWorker, checkRemoteGitHubOta } from './otaUpdater.js';
import {
  isNativeAndroidApp,
  getAndroidPermissionsState,
  getWhatsAppDiagnostics,
  openWhatsAppNotificationPermissionSettings,
  toggleAndroidPocketService,
  sendNativeWhatsAppReply,
  syncNativeAutoWhatsAppConfig,
  syncNativeActiveWhatsApp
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
  disclosureModal: document.getElementById('disclosureModal'),
  btnAcceptDisclosure: document.getElementById('btnAcceptDisclosure'),
  btnCancelDisclosure: document.getElementById('btnCancelDisclosure'),
  desktopInstallCard: document.getElementById('desktopInstallCard'),
  earphonePill: document.getElementById('earphonePill'),
  earphonePillText: document.getElementById('earphonePillText'),
  networkPill: document.getElementById('networkPill'),
  networkPillText: document.getElementById('networkPillText'),
  otaVersionLabel: document.getElementById('otaVersionLabel'),
  otaBanner: document.getElementById('otaBanner'),
  btnApplyOta: document.getElementById('btnApplyOta'),
  pwaInstallBanner: document.getElementById('pwaInstallBanner'),
  btnInstallPwa: document.getElementById('btnInstallPwa'),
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
  butlerPersonasList: document.getElementById('butlerPersonasList'),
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
  navWaBadge: document.getElementById('navWaBadge'),
  autoWaCard: document.getElementById('autoWaCard'),
  autoWaStatusText: document.getElementById('autoWaStatusText'),
  toggleAutoAnnounceWa: document.getElementById('toggleAutoAnnounceWa'),
  waAnnounceModeSelect: document.getElementById('waAnnounceModeSelect'),
  btnTestAutoWaAlert: document.getElementById('btnTestAutoWaAlert'),
  waBridgeStatusNotice: document.getElementById('waBridgeStatusNotice'),
  btnSyncRealWhatsApp: document.getElementById('btnSyncRealWhatsApp'),
  btnPasteWspBusiness: document.getElementById('btnPasteWspBusiness'),
  homeWspStatusCard: document.getElementById('homeWspStatusCard'),
  homeWspEnvBadge: document.getElementById('homeWspEnvBadge'),
  homeWspMetrics: document.getElementById('homeWspMetrics'),
  homeWspHint: document.getElementById('homeWspHint'),
  waDiagnosticsPanel: document.getElementById('waDiagnosticsPanel'),
  waDiagMetrics: document.getElementById('waDiagMetrics'),
  btnRefreshWspDiag: document.getElementById('btnRefreshWspDiag')
};

function switchMobileTab(viewId) {
  document.querySelectorAll('.m-view').forEach((sec) => {
    sec.classList.toggle('hidden', sec.id !== viewId);
  });
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewId);
  });
  if (viewId === 'viewHome' || viewId === 'viewWhatsapp') {
    updateWaBridgeNotice();
  }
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
      // Si no hay cola local aún y estamos en APK Android, sincronizar notificaciones activas de WhatsApp / Business primero
      if (!pendingNotif && isNativeAndroidApp()) {
        pullRealWhatsAppFromPhone({ announceIfFound: false, showDisclosure: false });
      }
      const msgPacket = waStore.getCurrentPendingNotification() || lastActiveMessageContext;
      if (!msgPacket) {
        agentSay(
          isNativeAndroidApp()
            ? 'Disculpe señor, por el momento no tiene mensajes nuevos pendientes en WhatsApp ni WhatsApp Business.'
            : 'En el navegador Chrome Web no puedo acceder a tu WhatsApp Business. Instala el APK Android o usa «Pegar WSP».',
          isNativeAndroidApp() ? 'WhatsApp' : 'Modo Web'
        );
        return;
      }
      lastActiveMessageContext = msgPacket;
      waStore.markCurrentNotificationHandled('read');
      memory.recordContactInteraction(msgPacket.contact, 'read');
      renderMemoryPanels();

      const appTag = msgPacket.sourceApp ? ` (${msgPacket.sourceApp})` : '';
      agentSay(`Con gusto, señor. Mensaje de ${msgPacket.contact}${appTag}: ${msgPacket.combinedText}. ¿Desea responderle o lo pasamos?`, msgPacket.sourceApp || 'WhatsApp');
      break;
    }

    case 'SUMMARIZE_MESSAGE': {
      const msgPacket = pendingNotif || lastActiveMessageContext;
      if (!msgPacket) {
        const activeThread = waStore.activeChat ? waStore.threads[waStore.activeChat] : null;
        if (!activeThread || !activeThread.messages?.length) {
          agentSay(
            isNativeAndroidApp()
              ? 'Disculpe señor, por el momento no tiene mensajes nuevos de WhatsApp Business para resumir.'
              : 'En el navegador Web no hay mensajes reales de WhatsApp Business para resumir. Instala el APK Android o pega un mensaje manual.',
            isNativeAndroidApp() ? 'WhatsApp' : 'Modo Web'
          );
          return;
        }
        const recentTexts = activeThread.messages.slice(-4).map((m) => m.text);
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
      const contactMeta = (contact && memory.state.contacts[contact]) || {};
      const formattedReply = composeSmartReply(parsed.replyText, memory.state.styleProfile, contactMeta);

      if (!contact) {
        agentSay(
          'No hay ningún contacto activo ni notificación reciente de WhatsApp Business para responder.',
          'WhatsApp'
        );
        return;
      }

      if (!formattedReply) {
        agentSay(`Disculpe señor, ¿qué mensaje exacto desea que envíe a ${contact}?`);
        return;
      }

      if (!isNativeAndroidApp()) {
        agentSay(
          `No puedo enviar respuestas a WhatsApp Business desde Chrome Web. Solo el APK Android instalado puede responder a ${contact}.`,
          'Modo Web'
        );
        appendFeed(
          'warn',
          `Respuesta NO enviada a ${contact}: Chrome Web no puede acceder a WhatsApp Business.`,
          'Modo Web'
        );
        return;
      }

      // Intentar envío real por RemoteInput en APK Android; nunca fingir envío si sentNative === false
      const nativeRes = sendNativeWhatsAppReply(contact, formattedReply);
      if (!nativeRes.sentNative) {
        agentSay(
          'No hay notificación activa reciente de ese contacto en WhatsApp Business para responder directo.',
          'Sin Notificación'
        );
        appendFeed(
          'warn',
          `Respuesta NO enviada a ${contact}: no hay notificación activa reciente de ese contacto en WhatsApp Business para responder directo.`,
          'Sin Respuesta'
        );
        updateWaBridgeNotice();
        return;
      }

      const sent = waStore.sendWhatsAppReply(contact, formattedReply);
      memory.recordContactInteraction(sent.contact, 'reply', formattedReply);
      renderMemoryPanels();

      agentSay(
        `Enseguida, señor. He enviado su respuesta por WhatsApp Business a ${sent.contact}: "${formattedReply}"`,
        'WhatsApp Real ✓✓'
      );
      updateWaBridgeNotice();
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
  if (!notif) return null;
  lastActiveMessageContext = notif;

  if (payload.silentQueue) {
    return notif;
  }

  const learnedContact = memory.state.contacts[notif.contact];
  let suggestion = '¿Desea que proceda a leerlo, que lo resuma o lo pasamos?';
  if (learnedContact?.priority === 'resumir_sugerido') {
    suggestion = 'Como es habitual en este chat, señor, ¿prefiere que se lo resuma directamente?';
  } else if (learnedContact?.priority === 'baja_pasa_frecuente') {
    suggestion = 'Suele descartar este grupo, señor. Diga «pásalo» o «resúmelo».';
  }

  if (!memory.state.autoAnnounceWhatsApp) {
    appendFeed('warn', `${notif.sourceApp || 'WhatsApp'} de ${notif.contact} recibido. Aviso automático desactivado.`, 'Aviso OFF');
    return notif;
  }

  if (!audioCtrl.isEarphoneActive()) {
    appendFeed('warn', `${notif.sourceApp || 'WhatsApp'} de ${notif.contact} recibido en silencio (sin audífonos).`, 'Privacidad');
    return notif;
  }

  const appPrefix = notif.sourceApp === 'WhatsApp Business' ? ' en WhatsApp Business' : '';
  const mode = memory.state.waAnnounceMode || 'ask';
  if (mode === 'read_direct') {
    waStore.markCurrentNotificationHandled('read');
    memory.recordContactInteraction(notif.contact, 'read');
    renderMemoryPanels();
    agentSay(`Mensaje${appPrefix} de ${notif.contact}: ${notif.combinedText}. ¿Desea responderle?`, notif.sourceApp || 'Lectura Automática');
  } else if (mode === 'summary_direct') {
    waStore.markCurrentNotificationHandled('summarized');
    memory.recordContactInteraction(notif.contact, 'summarize');
    renderMemoryPanels();
    agentSay(summarizeSpanishConversation(notif.texts, notif.contact), 'Resumen Automático');
  } else {
    agentSay(`Disculpe señor, tiene un mensaje nuevo${appPrefix} de ${notif.contact}. ${suggestion}`, notif.sourceApp || 'Mayordomo');
  }
  return notif;
}

function pullRealWhatsAppFromPhone({ announceIfFound = true, showDisclosure = true } = {}) {
  if (!isNativeAndroidApp()) return 0;
  const diag = getWhatsAppDiagnostics();
  if (!diag.permissionGranted) {
    el.nativeSetupCard?.classList.remove('hidden');
    if (showDisclosure) {
      requestWhatsAppAccessWithDisclosure();
    }
    updateWaBridgeNotice();
    return 0;
  }
  const items = syncNativeActiveWhatsApp();
  let added = 0;
  for (const item of items) {
    const res = triggerIncomingWhatsApp({
      contact: String(item.sender || 'Contacto WSP Business'),
      subtitle: item.sourceApp || 'WhatsApp Business',
      sourceApp: item.sourceApp || 'WhatsApp',
      messages: [String(item.message || '')],
      silentQueue: true
    });
    if (res) added++;
  }
  if (added > 0 && announceIfFound) {
    const latest = waStore.getCurrentPendingNotification();
    if (latest) {
      agentSay(`Sincronicé ${added} mensaje(s) pendiente(s) de ${latest.sourceApp || 'WhatsApp'}. El más reciente es de ${latest.contact}. ¿Lo leo o lo resumo?`, latest.sourceApp || 'Sincronizado');
    }
  }
  updateWaBridgeNotice();
  return added;
}

function buildDiagnosticMetricsHtml(diag) {
  const items = diag.isNative
    ? [
        {
          label: 'WhatsApp Business',
          val: diag.wspBusinessInstalled
            ? '✅ Instalado'
            : diag.whatsappInstalled
              ? '⚠️ Solo WA Normal'
              : '❌ No instalado',
          cls: diag.wspBusinessInstalled ? 'ok' : 'warn'
        },
        {
          label: 'Permiso Notif.',
          val: diag.permissionGranted ? '✅ Concedido' : '❌ Falta activar',
          cls: diag.permissionGranted ? 'ok' : 'err'
        },
        {
          label: 'Servicio Listener',
          val: diag.serviceBound ? '✅ Conectado' : '⏳ Desconectado',
          cls: diag.serviceBound ? 'ok' : 'warn'
        },
        {
          label: 'Mensajes Reales',
          val: `${diag.activeRealMessagesCount} en barra`,
          cls: diag.activeRealMessagesCount > 0 ? 'ok' : ''
        }
      ]
    : [
        { label: 'WhatsApp Business', val: 'No en Web', cls: 'warn' },
        { label: 'Permiso Notif.', val: 'Requiere APK', cls: 'warn' },
        { label: 'Servicio Listener', val: 'Inactivo (Web)', cls: 'err' },
        { label: 'Mensajes Reales', val: '0 (Web)', cls: '' }
      ];

  return items
    .map(
      (item) => `
      <div class="wsp-metric-item">
        <span class="wsp-metric-label">${escapeHtml(item.label)}</span>
        <span class="wsp-metric-val ${item.cls}">${escapeHtml(item.val)}</span>
      </div>`
    )
    .join('');
}

function updateWaBridgeNotice() {
  const diag = getWhatsAppDiagnostics();
  const metricsHtml = buildDiagnosticMetricsHtml(diag);

  if (el.homeWspMetrics) el.homeWspMetrics.innerHTML = metricsHtml;
  if (el.waDiagMetrics) el.waDiagMetrics.innerHTML = metricsHtml;

  if (!diag.isNative) {
    if (el.homeWspEnvBadge) {
      el.homeWspEnvBadge.className = 'wsp-badge wsp-badge-warn';
      el.homeWspEnvBadge.textContent = 'Solo Web (Sin acceso)';
    }
    if (el.homeWspHint) {
      el.homeWspHint.textContent =
        'Chrome Web NO puede acceder a tu WhatsApp Business del celular. Solo el APK Android instalado puede leer y responder mensajes reales.';
    }
    if (el.waBridgeStatusNotice) {
      el.waBridgeStatusNotice.className = 'wa-bridge-notice is-web';
      el.waBridgeStatusNotice.innerHTML =
        '🌐 <strong>Navegador Web (Chrome):</strong> Chrome NO tiene acceso a tu app <strong>WhatsApp Business</strong>. Solo el <strong>APK Android instalado</strong> puede leer notificaciones reales y responder directo. No se muestran chats inventados.';
    }
    return;
  }

  let badgeCls = 'wsp-badge wsp-badge-warn';
  let badgeText = 'APK Activo';
  let hintText = '';
  let noticeCls = 'wa-bridge-notice';
  let noticeHtml = '';

  if (!diag.permissionGranted) {
    badgeCls = 'wsp-badge wsp-badge-danger';
    badgeText = 'Falta Permiso';
    hintText =
      'Falta activar el permiso de Acceso a Notificaciones en Android para leer tu WhatsApp Business.';
    noticeCls = 'wa-bridge-notice is-error';
    noticeHtml =
      '⚠️ Falta autorizar el permiso de notificaciones para leer tu <strong>WhatsApp Business</strong>. Toca «Activar Acceso WhatsApp» arriba.';
  } else if (!diag.serviceBound) {
    badgeCls = 'wsp-badge wsp-badge-warn';
    badgeText = 'Enlazando...';
    hintText =
      'Permiso concedido, esperando enlace del servicio NotificationListenerService de Android. Pulsa «🔄 Leer WSP / Business» para reintentar.';
    noticeCls = 'wa-bridge-notice is-web';
    noticeHtml =
      '⏳ Permiso concedido, pero el servicio de notificaciones aún no está enlazado (<code>serviceBound: false</code>). Pulsa <strong>«🔄 Leer WSP / Business»</strong>.';
  } else if (!diag.wspBusinessInstalled && !diag.whatsappInstalled) {
    badgeCls = 'wsp-badge wsp-badge-warn';
    badgeText = 'WSP no hallado';
    hintText =
      'Servicio enlazado, pero no se detectó WhatsApp Business (com.whatsapp.w4b) instalado en este celular.';
    noticeCls = 'wa-bridge-notice is-web';
    noticeHtml =
      '⚠️ Servicio enlazado, pero no se detectó <strong>WhatsApp Business</strong> instalado en el teléfono.';
  } else {
    badgeCls = 'wsp-badge wsp-badge-ok';
    badgeText = 'Conectado';
    const pkgNote = diag.activePackagesSample.length
      ? ` Paquetes activos: ${diag.activePackagesSample.join(', ')}.`
      : '';
    hintText = `Conectado en tiempo real a ${diag.wspBusinessInstalled ? 'WhatsApp Business' : 'WhatsApp'}. ${diag.activeRealMessagesCount} notificación(es) activa(s) en barra.${pkgNote}`;
    noticeHtml = `✅ <strong>Conectado a ${diag.wspBusinessInstalled ? 'WhatsApp Business' : 'WhatsApp'} real</strong> del celular (${diag.activeRealMessagesCount} notif. en barra). Pulsa «🔄 Leer WSP / Business» si ya tenías mensajes sin leer.`;
  }

  if (el.homeWspEnvBadge) {
    el.homeWspEnvBadge.className = badgeCls;
    el.homeWspEnvBadge.textContent = badgeText;
  }
  if (el.homeWspHint) el.homeWspHint.textContent = hintText;
  if (el.waBridgeStatusNotice) {
    el.waBridgeStatusNotice.className = noticeCls;
    el.waBridgeStatusNotice.innerHTML = noticeHtml;
  }
}

function applyAutoAnnounceUI() {
  const on = Boolean(memory.state.autoAnnounceWhatsApp);
  el.toggleAutoAnnounceWa.checked = on;
  el.autoWaCard.classList.toggle('off', !on);
  el.waAnnounceModeSelect.value = memory.state.waAnnounceMode || 'ask';
  el.waAnnounceModeSelect.disabled = !on;
  const modeText = {
    ask: 'te avisará y esperará tu orden',
    read_direct: 'leerá cada mensaje automáticamente',
    summary_direct: 'resumirá cada mensaje automáticamente'
  }[memory.state.waAnnounceMode || 'ask'];
  el.autoWaStatusText.textContent = on
    ? `Activado · ${modeText}`
    : 'Desactivado · No se anunciarán mensajes';
  syncNativeAutoWhatsAppConfig({
    enabled: on,
    mode: memory.state.waAnnounceMode || 'ask',
    personaId: memory.state.selectedButlerId || audioCtrl.selectedPersonaId
  });
}

// Callbacks globales invocados por WhatsAppNotificationService.kt / MainActivity.kt dentro del APK Android real
if (typeof window !== 'undefined') {
  window.onNativeWhatsAppMessage = (sender, messageText, sourceApp = 'WhatsApp', silentSync = false) => {
    triggerIncomingWhatsApp({
      contact: String(sender || 'Contacto WhatsApp'),
      subtitle: `${sourceApp} del Celular`,
      sourceApp: String(sourceApp || 'WhatsApp'),
      messages: [String(messageText || '')],
      silentQueue: Boolean(silentSync)
    });
    updateWaBridgeNotice();
  };

  window.onNativeWhatsAppBatch = (jsonStr, silentSync = true) => {
    try {
      const list = JSON.parse(jsonStr || '[]');
      if (!Array.isArray(list)) return;
      for (const item of list) {
        triggerIncomingWhatsApp({
          contact: String(item.sender || 'Contacto WSP Business'),
          subtitle: `${item.sourceApp || 'WhatsApp'} del Celular`,
          sourceApp: String(item.sourceApp || 'WhatsApp'),
          messages: [String(item.message || '')],
          silentQueue: Boolean(silentSync)
        });
      }
      updateWaBridgeNotice();
    } catch {
      // Ignorar JSON inválido
    }
  };

  window.onAuraVozPermissionSync = (granted) => {
    if (granted) {
      el.nativeSetupCard?.classList.add('hidden');
    } else if (isNativeAndroidApp()) {
      el.nativeSetupCard?.classList.remove('hidden');
    }
    updateWaBridgeNotice();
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

  const current = activeChat ? threads[activeChat] : null;
  if (!current) {
    const isNative = isNativeAndroidApp();
    el.waActiveAvatar.textContent = '💬';
    el.waActiveName.textContent = isNative ? 'Sin mensajes reales aún' : 'Chrome Web (Sin acceso a WhatsApp)';
    el.waActiveSub.textContent = isNative
      ? 'Esperando notificaciones reales de WhatsApp Business'
      : 'Solo el APK Android puede leer tu WhatsApp Business';
    el.waMessagesViewport.innerHTML = `
      <div class="wa-empty-state">
        <strong>${isNative ? '📭 No hay mensajes reales en este momento' : '🌐 Modo Navegador Web'}</strong>
        <span>
          ${
            isNative
              ? 'Cuando recibas un mensaje en WhatsApp Business (o pulses «🔄 Leer WSP / Business»), aparecerá aquí con el remitente real.'
              : 'Chrome Web NO puede conectarse a la app WhatsApp Business de tu teléfono. Instala el APK Android para conexión real, o usa «📋 Pegar WSP» para probar un texto manual.'
          }
        </span>
      </div>
    `;
    return;
  }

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

  const grad = canvasCtx.createLinearGradient(0, 0, w, 0);
  if (audioCtrl.isSpeaking) {
    grad.addColorStop(0, '#34d399');
    grad.addColorStop(0.5, '#38bdf8');
    grad.addColorStop(1, '#a78bfa');
  } else {
    grad.addColorStop(0, '#06b6d4');
    grad.addColorStop(0.5, '#8b5cf6');
    grad.addColorStop(1, '#10b981');
  }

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

    canvasCtx.fillStyle = grad;
    canvasCtx.beginPath();
    canvasCtx.roundRect(x, y, barWidth, barHeight, 3);
    canvasCtx.fill();
  }
}

function initGalaxyStarfield() {
  const canvas = document.getElementById('galaxyCanvas');
  if (!canvas || typeof window === 'undefined') return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const palette = ['248,250,252', '125,211,252', '196,181,253', '110,231,183'];
  let stars = [];
  let w = 0;
  let h = 0;

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const count = Math.min(110, Math.max(55, Math.floor((w * h) / 14000)));
    stars = Array.from({ length: count }, (_, i) => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: 0.6 + Math.random() * 1.6,
      vx: (Math.random() - 0.5) * 0.08,
      vy: 0.03 + Math.random() * 0.1,
      phase: Math.random() * Math.PI * 2,
      speed: 0.015 + Math.random() * 0.025,
      color: palette[i % palette.length]
    }));
  };

  resize();
  window.addEventListener('resize', resize);

  const renderFrame = () => {
    ctx.clearRect(0, 0, w, h);
    for (const s of stars) {
      if (!reduceMotion) {
        s.phase += s.speed;
        s.x += s.vx;
        s.y += s.vy;
        if (s.y > h + 4) {
          s.y = -4;
          s.x = Math.random() * w;
        }
        if (s.x < -4) s.x = w + 4;
        if (s.x > w + 4) s.x = -4;
      }
      const alpha = 0.28 + 0.62 * (0.5 + 0.5 * Math.sin(s.phase));
      ctx.fillStyle = `rgba(${s.color},${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    if (!reduceMotion && !document.hidden) {
      requestAnimationFrame(renderFrame);
    }
  };

  if (!reduceMotion) {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) requestAnimationFrame(renderFrame);
    });
    requestAnimationFrame(renderFrame);
  } else {
    renderFrame();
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
audioCtrl.setForceOfflineMode(Boolean(memory.state.cloudConfig.simulateOffline));
el.toggleSimulateOffline.addEventListener('change', (e) => {
  cloudBridge.setSimulateOffline(e.target.checked);
  audioCtrl.setForceOfflineMode(e.target.checked);
  appendFeed(
    'agent',
    e.target.checked
      ? 'Modo 0% Internet activado. Todo funciona 100% en tu celular con síntesis local.'
      : 'Red habilitada para voz Neural HD de estudio y apoyo secundario.',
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
  triggerIncomingWhatsApp({
    contact,
    subtitle: 'Entrada manual (No real)',
    sourceApp: 'Manual',
    messages: [text]
  });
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

// Galería Interactiva de 5 Voces Humanas Neurales de Mayordomo
const savedButlerId = memory.state.selectedButlerId || DEFAULT_BUTLER_ID;
audioCtrl.setButlerPersona(savedButlerId);

function renderButlerPersonaCards() {
  if (!el.butlerPersonasList) return;
  el.butlerPersonasList.innerHTML = '';
  const currentId = audioCtrl.selectedPersonaId;

  for (const persona of Object.values(BUTLER_PERSONAS)) {
    const card = document.createElement('div');
    card.className = `persona-card ${persona.id === currentId ? 'selected' : ''}`;
    card.innerHTML = `
      <div class="persona-info">
        <strong>${escapeHtml(persona.label)}</strong>
        <span>${escapeHtml(persona.subtitle)}</span>
      </div>
      <button type="button" class="btn-play-persona">
        ${persona.id === currentId ? '▶ Activa' : '▶ Escuchar'}
      </button>
    `;

    card.addEventListener('click', () => {
      memory.state.selectedButlerId = persona.id;
      memory.save();
      applyAutoAnnounceUI();
      audioCtrl.speakSamplePreview(persona.id);
      renderButlerPersonaCards();
      appendFeed('agent', persona.sampleText, persona.label);
    });

    el.butlerPersonasList.appendChild(card);
  }
}

function playButlerGreeting() {
  const persona = audioCtrl.speakSamplePreview(audioCtrl.selectedPersonaId);
  appendFeed('agent', persona.sampleText, persona.label);
}

el.btnTestButlerHome?.addEventListener('click', playButlerGreeting);

// Permisos nativos en APK Android con Declaración Destacada previa (Google Play User Data Policy)
function requestWhatsAppAccessWithDisclosure() {
  if (memory.state.disclosureAccepted) {
    openWhatsAppNotificationPermissionSettings();
    return;
  }
  el.disclosureModal?.classList.remove('hidden');
}

el.btnAcceptDisclosure?.addEventListener('click', () => {
  memory.state.disclosureAccepted = true;
  memory.save();
  el.disclosureModal?.classList.add('hidden');
  openWhatsAppNotificationPermissionSettings();
});

el.btnCancelDisclosure?.addEventListener('click', () => {
  el.disclosureModal?.classList.add('hidden');
});

el.btnGrantNotifAccess?.addEventListener('click', () => {
  requestWhatsAppAccessWithDisclosure();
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

// Aviso automático de WhatsApp (interruptor principal)
el.toggleAutoAnnounceWa.addEventListener('change', (e) => {
  memory.state.autoAnnounceWhatsApp = e.target.checked;
  memory.save();
  applyAutoAnnounceUI();
  appendFeed(
    'agent',
    e.target.checked
      ? 'Aviso automático de WhatsApp activado. Le informaré de cada mensaje nuevo en sus audífonos.'
      : 'Aviso automático de WhatsApp desactivado.',
    'Aviso WSP'
  );
  if (e.target.checked && isNativeAndroidApp() && !getAndroidPermissionsState().notificationListenerGranted) {
    requestWhatsAppAccessWithDisclosure();
  }
});

el.waAnnounceModeSelect.addEventListener('change', (e) => {
  memory.state.waAnnounceMode = e.target.value;
  memory.save();
  applyAutoAnnounceUI();
});

el.btnTestAutoWaAlert.addEventListener('click', () => {
  agentSay(
    'Prueba de aviso en audífonos activa. Cuando llegue un mensaje real en tu WhatsApp Business, lo anunciaré por aquí sin inventar chats.',
    'Prueba Audio'
  );
});

el.btnClearLog.addEventListener('click', () => {
  el.agentFeed.innerHTML = '';
});

el.btnRefreshWspDiag?.addEventListener('click', () => {
  updateWaBridgeNotice();
});

el.btnSyncRealWhatsApp?.addEventListener('click', () => {
  if (!isNativeAndroidApp()) {
    updateWaBridgeNotice();
    appendFeed(
      'warn',
      'Chrome Web NO puede conectarse a WhatsApp Business del celular. Solo el APK Android instalado puede leer notificaciones reales.',
      'Modo Web'
    );
    return;
  }
  const count = pullRealWhatsAppFromPhone({ announceIfFound: true, showDisclosure: true });
  if (count === 0) {
    const diag = getWhatsAppDiagnostics();
    appendFeed(
      'agent',
      diag.permissionGranted
        ? `Sin notificaciones nuevas de WhatsApp Business en la barra (serviceBound=${diag.serviceBound ? 'sí' : 'no'}, activas=${diag.activeRealMessagesCount}).`
        : 'Falta conceder el permiso de Acceso a Notificaciones en Android para leer WhatsApp Business.',
      'Sincronizado'
    );
  }
});

el.btnPasteWspBusiness?.addEventListener('click', async () => {
  try {
    const clip = await navigator.clipboard.readText();
    if (clip && clip.trim()) {
      triggerIncomingWhatsApp({
        contact: 'Mensaje Pegado',
        subtitle: 'Texto pegado manualmente',
        sourceApp: 'Manual (Pegado)',
        messages: [clip.trim()]
      });
      switchMobileTab('viewHome');
      return;
    }
  } catch {
    // Portapapeles restringido, abrir formulario rápido
  }
  el.customWaSender.value = 'Cliente WSP Business';
  el.customWaForm.classList.remove('hidden');
  el.customWaText.focus();
});

// Instalación directa PWA en 1 toque (cero bloqueos de Google Play Protect)
let deferredInstallPrompt = null;
const isStandalone =
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator?.standalone === true);

if (typeof window !== 'undefined' && !isNativeAndroidApp() && !isStandalone) {
  el.pwaInstallBanner?.classList.remove('hidden');

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    el.pwaInstallBanner?.classList.remove('hidden');
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    el.pwaInstallBanner?.classList.add('hidden');
    appendFeed('agent', '¡AuraVoz AI instalada en tu celular sin bloqueos!', 'App Lista');
  });

  el.btnInstallPwa?.addEventListener('click', async () => {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
    } else {
      const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
      appendFeed(
        'agent',
        isIOS
          ? 'En Safari toca el botón Compartir (cuadro con flecha) y luego «Agregar a pantalla de inicio».'
          : 'En Chrome del celular toca el menú ⋮ (arriba a la derecha) y luego «Instalar aplicación» o «Agregar a pantalla de inicio».',
        'Instalar App'
      );
    }
  });
}

// Bootstrap Móvil
(async function bootstrap() {
  initGalaxyStarfield();
  renderButlerPersonaCards();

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
  applyAutoAnnounceUI();
  updateWaBridgeNotice();
  drawWaveform(null);

  // Soporte Web Share Target: si el usuario comparte un mensaje desde WhatsApp Business hacia la PWA
  if (typeof window !== 'undefined' && window.location.search) {
    const params = new URLSearchParams(window.location.search);
    const sharedText = params.get('shared_text') || params.get('text');
    const sharedTitle = params.get('shared_title') || params.get('title') || 'WhatsApp Business';
    if (sharedText && sharedText.trim()) {
      triggerIncomingWhatsApp({
        contact: sharedTitle.trim(),
        subtitle: 'Compartido desde WSP Business',
        sourceApp: 'WhatsApp Business',
        messages: [sharedText.trim()]
      });
    }
  }

  if (isNativeAndroidApp()) {
    pullRealWhatsAppFromPhone({ announceIfFound: false, showDisclosure: false });
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) updateWaBridgeNotice();
    });
  }
  setInterval(() => {
    if (isNativeAndroidApp() && typeof document !== 'undefined' && !document.hidden) {
      updateWaBridgeNotice();
    }
  }, 5000);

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
