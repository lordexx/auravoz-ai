package com.lordexx.auravoz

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
import android.speech.tts.TextToSpeech
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

class WhatsAppNotificationService : NotificationListenerService() {

    companion object {
        const val ACTION_WHATSAPP_INCOMING = "com.lordexx.auravoz.WHATSAPP_INCOMING"
        private val WHATSAPP_PACKAGES = setOf("com.whatsapp", "com.whatsapp.w4b")
        private val pendingReplyActions = ConcurrentHashMap<String, Notification.Action>()

        fun replyToWhatsAppContact(context: Context, contactQuery: String, messageText: String): Boolean {
            val normalizedQuery = contactQuery.trim().lowercase()
            val matchedEntry = pendingReplyActions.entries.firstOrNull { (k, _) ->
                k == normalizedQuery || k.contains(normalizedQuery) || normalizedQuery.contains(k)
            } ?: pendingReplyActions.entries.firstOrNull() ?: return false

            val action = matchedEntry.value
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
            } catch (_: PendingIntent.CanceledException) {
                false
            }
        }

        fun hasHeadphonesConnected(context: Context): Pair<Boolean, String> {
            val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val devices = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
            for (device in devices) {
                when (device.type) {
                    AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
                    AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
                    AudioDeviceInfo.TYPE_BLE_HEADSET,
                    AudioDeviceInfo.TYPE_BLE_SPEAKER -> {
                        val name = device.productName?.toString()?.takeIf { it.isNotBlank() } ?: "Audífonos Bluetooth"
                        return Pair(true, name)
                    }
                    AudioDeviceInfo.TYPE_WIRED_HEADSET,
                    AudioDeviceInfo.TYPE_WIRED_HEADPHONES -> {
                        return Pair(true, "Audífonos por Cable")
                    }
                    AudioDeviceInfo.TYPE_USB_HEADSET,
                    AudioDeviceInfo.TYPE_USB_DEVICE -> {
                        return Pair(true, "Audífonos USB-C")
                    }
                }
            }
            return Pair(false, "Altavoz del Celular")
        }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null || sbn.packageName !in WHATSAPP_PACKAGES) return
        if (sbn.notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return

        val extras = sbn.notification.extras ?: return
        val sender = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim() ?: return
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim() ?: return
        if (sender.isBlank() || text.isBlank()) return

        // Guardar RemoteInput oficial de WhatsApp para responder directamente desde el teléfono
        sbn.notification.actions?.firstOrNull { !it.remoteInputs.isNullOrEmpty() }?.let { replyAction ->
            pendingReplyActions[sender.lowercase()] = replyAction
        }

        val broadcast = Intent(ACTION_WHATSAPP_INCOMING).apply {
            setPackage(packageName)
            putExtra("sender", sender)
            putExtra("message", text)
        }
        sendBroadcast(broadcast)

        // App en segundo plano / pantalla apagada: avisar de forma nativa en los audífonos
        if (!MainActivity.isForeground) {
            announceInBackground(sender, text)
        }
    }

    private fun prefs() = getSharedPreferences("auravoz_prefs", Context.MODE_PRIVATE)

    private fun announceInBackground(sender: String, text: String) {
        val p = prefs()
        if (!p.getBoolean("auto_announce", true)) return
        if (!hasHeadphonesConnected(this).first) return

        val mode = p.getString("announce_mode", "ask") ?: "ask"
        val persona = p.getString("persona_id", "jarvis_alvaro") ?: "jarvis_alvaro"

        val phrase = when (mode) {
            "read_direct" -> "Mensaje de $sender: $text"
            "summary_direct" -> {
                val short = text.split(Regex("(?<=[.!?])\\s+")).take(2).joinToString(" ")
                "En síntesis, señor, $sender indica: $short"
            }
            else -> "Disculpe señor, tiene un mensaje nuevo de $sender. Abra la aplicación y diga léelo, para escucharlo."
        }

        if (neuralTts == null) neuralTts = NeuralButlerTts(applicationContext)
        neuralTts?.speak(
            personaId = persona,
            text = phrase,
            onDone = {},
            onFallbackOffline = { speakWithSystemTts(phrase) }
        )
    }

    private fun speakWithSystemTts(phrase: String) {
        if (systemTts == null) {
            systemTts = TextToSpeech(applicationContext) { status ->
                if (status == TextToSpeech.SUCCESS) {
                    systemTts?.language = Locale("es", "ES")
                    systemTts?.setPitch(0.80f)
                    systemTts?.speak(phrase, TextToSpeech.QUEUE_FLUSH, null, "auravoz-bg")
                }
            }
        } else {
            systemTts?.speak(phrase, TextToSpeech.QUEUE_FLUSH, null, "auravoz-bg")
        }
    }

    private var neuralTts: NeuralButlerTts? = null
    private var systemTts: TextToSpeech? = null

    override fun onDestroy() {
        super.onDestroy()
        neuralTts?.stop()
        systemTts?.shutdown()
    }
}
