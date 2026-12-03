# 🎧 AuraVoz AI — Agente IA de Voz para Audífonos (Offline-First + Control WhatsApp)

**AuraVoz AI** es un agente personal de inteligencia artificial diseñado para operar **manos libres directamente desde tus audífonos** sin tocar el celular y **sin depender de conexión a internet**.

## ✨ Funciones Principales (Fase Beta)

- **🎧 Activación Exclusiva con Audífonos:** Detecta si llevas audífonos puestos (`MediaDevices` en Web / `AudioDeviceCallback` en Android). Si llegan mensajes de WhatsApp sin audífonos, protege tu privacidad en silencio; con audífonos, te avisa al oído: *"Tienes un mensaje de [Contacto]"*.
- **⚡ Interrupción en Vivo (*Barge-In*):** Mientras te lee una conversación larga, puedes interrumpirlo en cualquier instante diciendo **«Resúmelo»** o **«Pásalo»**.
- **🔐 Verificación Biométrica de Voz (Solo Tu Voz):** Extrae tu huella vocal ($F_0$ + centroide espectral + 10 bandas formantes) y bloquea órdenes emitidas por voces de terceros.
- **💬 Respuesta Directa en WhatsApp:** Ordena *«Por favor respóndele directamente diciendo...»* y el agente redacta y envía la respuesta al hilo de WhatsApp (incluye simulador interactivo en vivo en Web + puente nativo `NotificationListenerService` + `RemoteInput` en `android-bridge/`).
- **📴 100% Funcional Offline + Boost Online Opcional:** Service Worker con caché completo, motor NLU en español, resumidor extractivo, notas, agenda y memoria evolutiva corriendo en local (`<10ms`), con conector opcional a IA en la nube cuando hay internet.
- **🔄 Actualizaciones Directas Antigravity → GitHub → App (OTA):** Pipeline automatizado en GitHub Actions que ejecuta pruebas, genera `version.json` y despliega actualizaciones automáticas a la PWA.

## 🚀 Ejecución Local Rápida

```bash
npm test        # Ejecuta pruebas unitarias (NLU, Biometría, Memoria y WhatsApp)
npm run build   # Compila el paquete OTA en dist/
npm start       # Inicia el servidor local en http://localhost:4173
```

## 📁 Estructura del Proyecto

- `public/` — Interfaz PWA, Service Worker Offline (`sw.js`) y módulos ES (`src/`):
  - `src/nlpOffline.js` — Intenciones en español, resumidor offline y redactor adaptativo.
  - `src/voiceBiometrics.js` — Motor DSP de huella vocal y verificación de hablante.
  - `src/earphoneAudio.js` — Detector de audífonos, síntesis de voz y escucha con *Barge-In*.
  - `src/memoryStore.js` — Aprendizaje continuo de hábitos, contactos, notas y tareas.
  - `src/whatsappSim.js` — Cola de notificaciones y chat de WhatsApp en tiempo real.
  - `src/otaUpdater.js` — Sincronización automática con GitHub OTA.
- `android-bridge/` — Código nativo Kotlin (`WhatsAppNotificationService.kt`) listo para Capacitor Android.
- `tests/` — Suite de pruebas automatizadas.
