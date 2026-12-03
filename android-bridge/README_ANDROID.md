# Puente Nativo Android — AuraVoz AI (`com.lordexx.auravoz`)

Este directorio contiene el servicio nativo Android que conecta la aplicación compilada con Capacitor directamente con las notificaciones reales de **WhatsApp** y los **audífonos Bluetooth / cableados** del teléfono.

## Cómo funciona sin depender de servidores ni API paga de WhatsApp
1. **`WhatsAppNotificationService.kt`** extiende `NotificationListenerService` de Android.
2. Verifica con `AudioManager.getDevices(GET_DEVICES_OUTPUTS)` que el usuario tenga **audífonos puestos** (`TYPE_BLUETOOTH_A2DP`, `TYPE_BLE_HEADSET`, `TYPE_WIRED_HEADSET`, etc.). Si no lleva audífonos, respeta su privacidad y no habla en voz alta.
3. Captura el `RemoteInput` oficial incluido dentro de la notificación de `com.whatsapp` y permite responder con tu propia cuenta de WhatsApp ejecutando `action.actionIntent.send(...)` cuando das la orden por voz (*"Respóndele diciendo..."*).

## Comandos para empaquetar a APK cuando pasemos a prueba en teléfono físico
```bash
npm run build
npx @capacitor/cli add android
npx @capacitor/cli sync android
```
Luego se registra `WhatsAppNotificationService` en `AndroidManifest.xml` con el permiso `android.permission.BIND_NOTIFICATION_LISTENER_SERVICE`.
