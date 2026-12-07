import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseVoiceCommand,
  summarizeSpanishConversation
} from '../public/src/nlpOffline.js';
import {
  verifySpeakerBiometrics,
  createIntruderTestSample
} from '../public/src/voiceBiometrics.js';
import { PersonalMemoryStore } from '../public/src/memoryStore.js';
import { WhatsAppBridgeStore, PRESET_INCOMING_SCENARIOS } from '../public/src/whatsappSim.js';
import {
  isNativeAndroidApp,
  getAndroidPermissionsState,
  getWhatsAppDiagnostics
} from '../public/src/nativeBridge.js';

test('Motor NLU Offline entiende comandos de lectura, resumen, salto y respuesta WhatsApp', () => {
  assert.equal(parseVoiceCommand('léelo', { hasPendingMessage: true }).intent, 'READ_MESSAGE');
  assert.equal(parseVoiceCommand('sí por favor', { hasPendingMessage: true }).intent, 'READ_MESSAGE');
  assert.equal(parseVoiceCommand('está muy largo, resúmelo').intent, 'SUMMARIZE_MESSAGE');
  assert.equal(parseVoiceCommand('pásalo').intent, 'SKIP_MESSAGE');

  const replyCmd = parseVoiceCommand(
    'por favor respóndele directamente diciendo que llego en 15 minutos',
    { activeContact: 'Mamá' }
  );
  assert.equal(replyCmd.intent, 'REPLY_WHATSAPP');
  assert.equal(replyCmd.targetContact, 'Mamá');
  assert.match(replyCmd.replyText, /Llego en 15 minutos/i);

  const directedReply = parseVoiceCommand('dile a Carlos que confirmo la reunión de las 5');
  assert.equal(directedReply.intent, 'REPLY_WHATSAPP');
  assert.equal(directedReply.targetContact, 'Carlos');
  assert.match(directedReply.replyText, /Confirmo la reunión/i);
});

test('Resumidor Offline en Español sintetiza conversaciones largas extrayendo lo urgente', () => {
  const summary = summarizeSpanishConversation(
    PRESET_INCOMING_SCENARIOS.long_partner.messages,
    'Carlos Socio'
  );
  assert.match(summary, /Carlos Socio/);
  assert.match(summary, /5:00 PM|\$1,800|reunión/i);
  assert.ok(summary.length < PRESET_INCOMING_SCENARIOS.long_partner.messages.join(' ').length);
});

test('Biometría de Huella Vocal verifica al propietario y rechaza voces externas', () => {
  const ownerProfile = {
    meanPitchHz: 138,
    vector: [0.24, 0.78, 0.31, 0.42, 0.68, 0.74, 0.55, 0.49, 0.38, 0.31, 0.25, 0.22, 0.18, 0.14]
  };
  const ownerLive = {
    meanPitchHz: 142,
    vector: [0.25, 0.76, 0.30, 0.43, 0.67, 0.73, 0.56, 0.48, 0.39, 0.30, 0.24, 0.21, 0.19, 0.15]
  };

  const okResult = verifySpeakerBiometrics(ownerProfile, ownerLive, 0.82);
  assert.equal(okResult.verified, true);
  assert.ok(okResult.similarity > 0.95);

  const intruder = createIntruderTestSample(ownerProfile);
  const blockedResult = verifySpeakerBiometrics(ownerProfile, intruder, 0.82);
  assert.equal(blockedResult.verified, false);
});

test('Memoria Evolutiva aprende prioridades de contactos y reglas dictadas por voz', () => {
  const memMap = new Map();
  const mockStorage = {
    getItem: (k) => memMap.get(k) || null,
    setItem: (k, v) => memMap.set(k, v)
  };

  const store = new PersonalMemoryStore(mockStorage);
  store.recordContactInteraction('Grupo Vecinos', 'skip');
  store.recordContactInteraction('Grupo Vecinos', 'skip');
  assert.equal(store.state.contacts['Grupo Vecinos'].priority, 'baja_pasa_frecuente');

  store.addLearnedRule('Cuando escriba Carlos Socio avísame siempre urgente', 'voz');
  assert.equal(store.state.contacts['Carlos Socio'].priority, 'alta');
});

test('WhatsAppBridgeStore encola notificaciones y envía respuestas con sello IA', () => {
  const wa = new WhatsAppBridgeStore();
  const notif = wa.receiveIncomingWhatsApp({
    contact: 'Mamá',
    messages: ['¿Ya vienes a cenar?']
  });
  assert.equal(notif.contact, 'Mamá');
  assert.equal(wa.getTotalUnread(), 1);

  const sent = wa.sendWhatsAppReply('mama', 'Sí ma, llego en 10 minutos.');
  assert.equal(sent.contact, 'Mamá');
  assert.equal(sent.message.status, 'sent_by_ai');
  assert.equal(wa.getTotalUnread(), 0);
});

test('WhatsAppBridgeStore soporta WhatsApp Business y evita duplicados al sincronizar', () => {
  const wa = new WhatsAppBridgeStore();
  const first = wa.receiveIncomingWhatsApp({
    contact: 'Cliente Tienda',
    sourceApp: 'WhatsApp Business',
    messages: ['Hola, ¿tienes stock para hoy?'],
    silentQueue: true
  });
  assert.equal(first.sourceApp, 'WhatsApp Business');
  assert.equal(wa.getTotalUnread(), 1);

  const dup = wa.receiveIncomingWhatsApp({
    contact: 'Cliente Tienda',
    sourceApp: 'WhatsApp Business',
    messages: ['Hola, ¿tienes stock para hoy?'],
    silentQueue: true
  });
  assert.equal(dup.contact, 'Cliente Tienda');
  assert.equal(wa.getTotalUnread(), 1);
});

test('WhatsAppBridgeStore inicia vacío con 0 hilos inventados y 0 no leídos', () => {
  const wa = new WhatsAppBridgeStore();
  assert.deepEqual(Object.keys(wa.threads), []);
  assert.equal(wa.activeChat, null);
  assert.deepEqual(wa.pendingQueue, []);
  assert.equal(wa.getTotalUnread(), 0);
  assert.equal(wa.getCurrentPendingNotification(), null);

  const replyAttempt = wa.sendWhatsAppReply(null, 'Hola');
  assert.equal(replyAttempt.error, 'NO_TARGET_CONTACT');
  assert.equal(replyAttempt.contact, null);
});

test('nativeBridge reporta entorno no nativo y sin permisos falsos fuera de Android', () => {
  assert.equal(isNativeAndroidApp(), false);

  const perms = getAndroidPermissionsState();
  assert.equal(perms.isNative, false);
  assert.equal(perms.notificationListenerGranted, false);
  assert.equal(perms.micGranted, false);

  const diag = getWhatsAppDiagnostics();
  assert.equal(diag.isNative, false);
  assert.equal(diag.wspBusinessInstalled, false);
  assert.equal(diag.permissionGranted, false);
  assert.equal(diag.serviceBound, false);
  assert.equal(diag.activeRealMessagesCount, 0);
});
