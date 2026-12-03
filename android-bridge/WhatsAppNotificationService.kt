package com.lordexx.auravoz.bridge

import android.app.Notification
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.Context
import android.content.Intent
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/**
 * Puente Nativo Android de AuraVoz AI para Producción (APK).
 * 1. Detecta mensajes entrantes reales de WhatsApp / WhatsApp Business.
 * 2. Verifica por hardware si los audífonos Bluetooth/Cable están puestos.
 * 3. Almacena la acción RemoteInput para responder directamente desde el WhatsApp del usuario
 *    cuando el Agente IA reciba la orden por voz ("Respóndele diciendo...").
 */
class WhatsAppNotificationService : NotificationListenerService() {

    companion object {
        private val WHATSAPP_PACKAGES = setOf("com.whatsapp", "com.whatsapp.w4b")
        private val pendingReplyActions = mutableMapOf<String, Notification.Action>()

        fun replyToWhatsAppContact(context: Context, contactKey: String, messageText: String): Boolean {
            val action = pendingReplyActions[contactKey.lowercase()] ?: return false
            val remoteInputs = action.remoteInputs ?: return false

            val localIntent = Intent()
            val localBundle = Bundle()
            for (remoteInput in remoteInputs) {
                localBundle.putCharSequence(remoteInput.resultKey, messageText)
            }
            RemoteInput.addResultsToIntent(remoteInputs, localIntent, localBundle)

            return try {
                action.actionIntent.send(context, 0, localIntent)
                true
            } catch (e: PendingIntent.CanceledException) {
                false
            }
        }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null || sbn.packageName !in WHATSAPP_PACKAGES) return
        if (!areEarphonesConnected()) return // Regla de privacidad: solo actuar con audífonos

        val extras = sbn.notification.extras
        val sender = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: return
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString() ?: return
        if (sbn.notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return

        // Extraer acción nativa "Responder" (RemoteInput) de la notificación de WhatsApp
        sbn.notification.actions?.firstOrNull { !it.remoteInputs.isNullOrEmpty() }?.let { replyAction ->
            pendingReplyActions[sender.lowercase()] = replyAction
        }

        // Emitir evento al motor local de AuraVoz AI (WebView Capacitor / Motor Offline Sherpa-ONNX)
        val broadcast = Intent("com.lordexx.auravoz.WHATSAPP_INCOMING").apply {
            putExtra("sender", sender)
            putExtra("message", text)
            putExtra("timestamp", sbn.postTime)
        }
        sendBroadcast(broadcast)
    }

    private fun areEarphonesConnected(): Boolean {
        val audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val devices = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        return devices.any { device ->
            device.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                device.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                device.type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
                device.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                device.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                device.type == AudioDeviceInfo.TYPE_USB_HEADSET
        }
    }
}
