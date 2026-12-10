/**
 * AuraVoz AI — Puente Nativo Android (APK) <-> Capa de Aplicación
 * Cuando la app corre instalada como APK en el celular Android, usa `window.AuraVozAndroid`
 * para leer notificaciones REALES de WhatsApp, responder desde tu propio WhatsApp (RemoteInput),
 * detectar audífonos Bluetooth/cable reales, usar voz/escucha Offline nativa de Android
 * y mantener el servicio vivo con la pantalla apagada en el bolsillo.
 */

export const APK_RELEASE_DOWNLOAD_URL =
  'https://github.com/lordexx/auravoz-ai/releases/latest/download/AuraVoz-AI.apk';

export function isNativeAndroidApp() {
  return typeof window !== 'undefined' && Boolean(window.AuraVozAndroid);
}

export function getNativeBridge() {
  if (!isNativeAndroidApp()) return null;
  return window.AuraVozAndroid;
}

export function getAndroidPermissionsState() {
  const bridge = getNativeBridge();
  if (!bridge) {
    return {
      isNative: false,
      notificationListenerGranted: false,
      micGranted: false,
      earphonesHardwareConnected: false,
      pocketServiceRunning: false
    };
  }

  try {
    const raw = bridge.getSystemStatusJson();
    return {
      isNative: true,
      ...JSON.parse(raw)
    };
  } catch {
    return {
      isNative: true,
      notificationListenerGranted: false,
      micGranted: false,
      earphonesHardwareConnected: false,
      pocketServiceRunning: false
    };
  }
}

export function getWhatsAppDiagnostics() {
  const bridge = getNativeBridge();
  if (!bridge) {
    return {
      isNative: false,
      wspBusinessInstalled: false,
      whatsappInstalled: false,
      permissionGranted: false,
      serviceBound: false,
      activeRealMessagesCount: 0,
      activePackagesSample: []
    };
  }

  try {
    if (bridge.getWhatsAppDiagnosticsJson) {
      const raw = bridge.getWhatsAppDiagnosticsJson();
      const parsed = JSON.parse(raw || '{}');
      return {
        isNative: true,
        wspBusinessInstalled: Boolean(parsed.w4bInstalled ?? parsed.wspBusinessInstalled),
        whatsappInstalled: Boolean(parsed.waInstalled ?? parsed.whatsappInstalled),
        permissionGranted: Boolean(parsed.listenerSettingEnabled ?? parsed.permissionGranted),
        serviceBound: Boolean(parsed.listenerServiceBound ?? parsed.serviceBound),
        activeRealMessagesCount: Number(parsed.activeWspNotifsCount ?? parsed.activeRealMessagesCount ?? 0),
        activePackagesSample: Array.isArray(parsed.activePackagesSample) ? parsed.activePackagesSample : []
      };
    }

    const perms = getAndroidPermissionsState();
    return {
      isNative: true,
      wspBusinessInstalled: false,
      whatsappInstalled: false,
      permissionGranted: Boolean(perms.notificationListenerGranted),
      serviceBound: false,
      activeRealMessagesCount: 0,
      activePackagesSample: []
    };
  } catch {
    return {
      isNative: true,
      wspBusinessInstalled: false,
      whatsappInstalled: false,
      permissionGranted: false,
      serviceBound: false,
      activeRealMessagesCount: 0,
      activePackagesSample: []
    };
  }
}

export function openWhatsAppNotificationPermissionSettings() {
  const bridge = getNativeBridge();
  if (bridge?.openNotificationListenerSettings) {
    bridge.openNotificationListenerSettings();
    return true;
  }
  return false;
}

export function requestAndroidRuntimePermissions() {
  const bridge = getNativeBridge();
  if (bridge?.requestRuntimePermissions) {
    bridge.requestRuntimePermissions();
    return true;
  }
  return false;
}

export function toggleAndroidPocketService(enable) {
  const bridge = getNativeBridge();
  if (bridge?.setForegroundPocketService) {
    bridge.setForegroundPocketService(Boolean(enable));
    return true;
  }
  return false;
}

export function sendNativeWhatsAppReply(contactName, replyText) {
  const bridge = getNativeBridge();
  if (!bridge?.replyToWhatsApp) return { sentNative: false };
  try {
    const ok = bridge.replyToWhatsApp(String(contactName || ''), String(replyText || ''));
    return { sentNative: Boolean(ok) };
  } catch {
    return { sentNative: false };
  }
}

export function syncNativeAutoWhatsAppConfig({ enabled, mode, personaId }) {
  const bridge = getNativeBridge();
  if (!bridge?.setAutoAnnounceWhatsApp) return false;
  try {
    bridge.setAutoAnnounceWhatsApp(Boolean(enabled), String(mode || 'ask'), String(personaId || 'jarvis_alvaro'));
    return true;
  } catch {
    return false;
  }
}

export function syncNativeActiveWhatsApp() {
  const bridge = getNativeBridge();
  if (!bridge?.syncActiveWhatsAppMessages) return [];
  try {
    const raw = bridge.syncActiveWhatsAppMessages();
    const list = JSON.parse(raw || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
