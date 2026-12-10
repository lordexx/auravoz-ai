package com.lordexx.auravoz

import android.app.Notification
import android.app.PendingIntent
import android.app.Person
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Parcelable
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.speech.tts.TextToSpeech
import androidx.core.app.NotificationCompat
import androidx.core.app.RemoteInput as CompatRemoteInput
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedDeque

class WhatsAppNotificationService : NotificationListenerService() {

    data class CapturedMessage(
        val key: String,
        val packageName: String,
        val sourceApp: String,
        val sender: String,
        val text: String,
        val timestamp: Long,
        val hasExactTimestamp: Boolean = false
    )

    companion object {
        const val ACTION_WHATSAPP_INCOMING = "com.lordexx.auravoz.WHATSAPP_INCOMING"
        const val ACTION_LISTENER_CONNECTED = "com.lordexx.auravoz.LISTENER_CONNECTED"
        private val WHATSAPP_PACKAGES = setOf(
            "com.whatsapp",
            "com.whatsapp.w4b" // WhatsApp Business oficial
        )

        @Volatile
        var instance: WhatsAppNotificationService? = null

        private val pendingReplyActions = ConcurrentHashMap<String, NotificationCompat.Action>()
        private val seenMessageSignatures = ConcurrentHashMap<String, Long>()
        private val queuedMessages = ConcurrentLinkedDeque<CapturedMessage>()

        fun isWhatsAppPackage(pkg: String?): Boolean {
            if (pkg.isNullOrBlank()) return false
            // Cubre WhatsApp, WhatsApp Business y variantes Dual App / clonadas en Xiaomi/Samsung
            return pkg in WHATSAPP_PACKAGES || pkg.contains("whatsapp", ignoreCase = true)
        }

        fun getSourceAppLabel(pkg: String?): String {
            return if (pkg != null && pkg.contains("w4b", ignoreCase = true)) {
                "WhatsApp Business"
            } else {
                "WhatsApp"
            }
        }

        fun drainQueuedMessages(): List<CapturedMessage> {
            val out = mutableListOf<CapturedMessage>()
            while (true) {
                val item = queuedMessages.pollFirst() ?: break
                out.add(item)
            }
            return out
        }

        fun syncActiveNotificationsJson(context: Context): String {
            val svc = instance ?: return "[]"
            val collected = JSONArray()
            try {
                val active = svc.activeNotifications ?: emptyArray()
                for (sbn in active) {
                    if (!isWhatsAppPackage(sbn.packageName)) continue
                    val extracted = svc.extractMessagesFromSbn(sbn)
                    for (msg in extracted) {
                        collected.put(
                            JSONObject().apply {
                                put("sender", msg.sender)
                                put("message", msg.text)
                                put("sourceApp", msg.sourceApp)
                                put("packageName", msg.packageName)
                                put("timestamp", msg.timestamp)
                            }
                        )
                    }
                }
            } catch (_: Exception) {
                // El servicio puede no estar conectado aún si falta el permiso de notificaciones
            }
            return collected.toString()
        }

        fun getActiveWhatsAppNotificationStats(): Pair<Int, List<String>> {
            val svc = instance ?: return Pair(0, emptyList())
            return try {
                val active = svc.activeNotifications ?: emptyArray()
                val wspNotifs = active.filter { isWhatsAppPackage(it.packageName) }
                val packages = wspNotifs.mapNotNull { it.packageName }.distinct().take(10)
                Pair(wspNotifs.size, packages)
            } catch (_: Exception) {
                Pair(0, emptyList())
            }
        }

        fun replyToWhatsAppContact(context: Context, contactQuery: String, messageText: String): Boolean {
            val normalizedQuery = contactQuery.trim().lowercase()
            val cleanReply = messageText.trim()
            if (normalizedQuery.isBlank() || cleanReply.isBlank()) return false

            val matchedEntry = pendingReplyActions.entries.firstOrNull { (k, _) ->
                k == normalizedQuery
            } ?: pendingReplyActions.entries.firstOrNull { (k, _) ->
                k.isNotBlank() && (k.contains(normalizedQuery) || normalizedQuery.contains(k))
            } ?: return false

            val action = matchedEntry.value
            val actionIntent = action.actionIntent ?: return false
            val remoteInputs = action.remoteInputs
            if (remoteInputs.isNullOrEmpty()) return false

            val localIntent = Intent()
            val localBundle = Bundle()
            for (remoteInput in remoteInputs) {
                localBundle.putCharSequence(remoteInput.resultKey, cleanReply)
            }
            CompatRemoteInput.addResultsToIntent(remoteInputs, localIntent, localBundle)

            return try {
                actionIntent.send(context, 0, localIntent)
                true
            } catch (_: PendingIntent.CanceledException) {
                pendingReplyActions.remove(matchedEntry.key)
                false
            } catch (_: Exception) {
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
                    AudioDeviceInfo.TYPE_BLE_SPEAKER,
                    AudioDeviceInfo.TYPE_HEARING_AID -> {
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
            @Suppress("DEPRECATION")
            if (audioManager.isBluetoothA2dpOn || audioManager.isWiredHeadsetOn) {
                return Pair(true, "Audífonos Conectados")
            }
            return Pair(false, "Altavoz del Celular")
        }
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private var neuralTts: NeuralButlerTts? = null
    private var systemTts: TextToSpeech? = null
    private var systemTtsReady = false
    private var pendingSystemPhrase: String? = null

    override fun onListenerConnected() {
        super.onListenerConnected()
        instance = this
        // Al conectarse, capturar mensajes no leídos ya presentes en WhatsApp / WhatsApp Business
        try {
            val active = activeNotifications ?: emptyArray()
            for (sbn in active) {
                if (isWhatsAppPackage(sbn.packageName)) {
                    val extracted = extractMessagesFromSbn(sbn)
                    for (msg in extracted) {
                        enqueueForUi(msg)
                    }
                }
            }
        } catch (_: Exception) {}
        try {
            sendBroadcast(Intent(ACTION_LISTENER_CONNECTED).setPackage(packageName))
        } catch (_: Exception) {}
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        if (instance === this) instance = null
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null || !isWhatsAppPackage(sbn.packageName)) return

        val extracted = extractMessagesFromSbn(sbn)
        if (extracted.isEmpty()) return

        for (msg in extracted) {
            val sig = if (msg.hasExactTimestamp) {
                "${msg.packageName}|${msg.sender}|${msg.text}|${msg.timestamp}"
            } else {
                "${msg.packageName}|${msg.sender}|${msg.text}"
            }
            val dedupWindowMs = if (msg.hasExactTimestamp) 600_000L else 4500L
            val now = System.currentTimeMillis()
            val prevTime = seenMessageSignatures[sig] ?: 0L
            if (now - prevTime < dedupWindowMs) continue
            seenMessageSignatures[sig] = now
            if (seenMessageSignatures.size > 200) {
                seenMessageSignatures.clear()
            }

            enqueueForUi(msg)

            val broadcast = Intent(ACTION_WHATSAPP_INCOMING).apply {
                setPackage(packageName)
                putExtra("sender", msg.sender)
                putExtra("message", msg.text)
                putExtra("sourceApp", msg.sourceApp)
                putExtra("packageName", msg.packageName)
            }
            sendBroadcast(broadcast)

            // Si la app está en segundo plano o pantalla apagada, avisar de forma nativa en los audífonos
            if (!MainActivity.isForeground) {
                announceInBackground(msg.sender, msg.text, msg.sourceApp)
            }
        }
    }

    private fun enqueueForUi(msg: CapturedMessage) {
        queuedMessages.addLast(msg)
        while (queuedMessages.size > 40) {
            queuedMessages.pollFirst()
        }
    }

    private fun findReplyAction(notification: Notification): NotificationCompat.Action? {
        val count = NotificationCompat.getActionCount(notification)
        val directActions = (0 until count).mapNotNull { NotificationCompat.getAction(notification, it) }
        val wearableActions = try {
            NotificationCompat.WearableExtender(notification).actions
        } catch (_: Exception) {
            emptyList()
        }
        val allActions = directActions + wearableActions
        return allActions.firstOrNull {
            it.actionIntent != null &&
                !it.remoteInputs.isNullOrEmpty() &&
                it.semanticAction == NotificationCompat.Action.SEMANTIC_ACTION_REPLY
        } ?: allActions.firstOrNull {
            it.actionIntent != null && !it.remoteInputs.isNullOrEmpty()
        }
    }

    private fun extractMessagesFromSbn(sbn: StatusBarNotification): List<CapturedMessage> {
        val notification = sbn.notification ?: return emptyList()
        val extras = notification.extras ?: return emptyList()
        val pkg = sbn.packageName
        val sourceApp = getSourceAppLabel(pkg)

        // Guardar RemoteInput oficial (soporta acciones estándar, SEMANTIC_ACTION_REPLY y WearableExtender)
        val replyAction = findReplyAction(notification)

        val rawTitle = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim()
            ?: extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)?.toString()?.trim()
            ?: ""
        val rawText = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim() ?: ""
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim() ?: ""

        val results = mutableListOf<CapturedMessage>()

        // 1. Extractor primario: NotificationCompat.MessagingStyle oficial (WhatsApp Business y WhatsApp)
        val messagingStyle = NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(notification)
        if (messagingStyle != null) {
            val convTitle = messagingStyle.conversationTitle?.toString()?.trim().orEmpty()
            val localUserName = messagingStyle.user.name?.toString()?.trim().orEmpty()
            val styleMessages = messagingStyle.messages
            if (styleMessages.isNotEmpty()) {
                val hasExternalPerson = styleMessages.any { msgItem ->
                    val pName = msgItem.person?.name?.toString()?.trim().orEmpty()
                    pName.isNotBlank() &&
                        !pName.equals("Tú", ignoreCase = true) &&
                        !pName.equals("You", ignoreCase = true) &&
                        (localUserName.isBlank() || !pName.equals(localUserName, ignoreCase = true))
                }

                for (m in styleMessages.takeLast(3)) {
                    val msgText = m.text?.toString()?.trim().orEmpty()
                    if (msgText.isBlank() || isPlaceholderSystemText(msgText)) continue

                    val personName = m.person?.name?.toString()?.trim().orEmpty()
                    val isSelfMessage = (m.person == null && localUserName.isNotBlank()) ||
                        personName.equals("Tú", ignoreCase = true) ||
                        personName.equals("You", ignoreCase = true) ||
                        (localUserName.isNotBlank() && personName.equals(localUserName, ignoreCase = true))

                    if (isSelfMessage && hasExternalPerson) continue

                    val rawSender = when {
                        personName.isNotBlank() && !isSelfMessage -> personName
                        convTitle.isNotBlank() -> convTitle
                        else -> rawTitle
                    }
                    val msgSender = cleanTitleSender(rawSender, sourceApp)
                    if (msgSender.isNotBlank()) {
                        val hasExactTs = m.timestamp > 0L
                        val ts = if (hasExactTs) m.timestamp else sbn.postTime
                        registerReplyTarget(msgSender, rawTitle, convTitle, replyAction)
                        results.add(CapturedMessage(sbn.key, pkg, sourceApp, msgSender, msgText, ts, hasExactTs))
                    }
                }
                if (results.isNotEmpty()) return results
            }
        }

        // 2. Fallback Bundle crudo EXTRA_MESSAGES
        val msgParcelables: Array<Parcelable>? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            extras.getParcelableArray(Notification.EXTRA_MESSAGES, Parcelable::class.java)
        } else {
            @Suppress("DEPRECATION")
            extras.getParcelableArray(Notification.EXTRA_MESSAGES)
        }

        if (!msgParcelables.isNullOrEmpty()) {
            // Tomar los últimos mensajes recientes del hilo (hasta 3)
            val recentBundles = msgParcelables.filterIsInstance<Bundle>().takeLast(3)
            for (b in recentBundles) {
                val msgText = b.getCharSequence("text")?.toString()?.trim() ?: ""
                if (msgText.isBlank() || isPlaceholderSystemText(msgText)) continue

                var msgSender = ""
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    val person = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        b.getParcelable("sender_person", Person::class.java)
                    } else {
                        @Suppress("DEPRECATION")
                        b.getParcelable("sender_person")
                    }
                    msgSender = person?.name?.toString()?.trim() ?: ""
                }
                if (msgSender.isBlank()) {
                    msgSender = b.getCharSequence("sender")?.toString()?.trim() ?: ""
                }
                if (msgSender.isBlank() || msgSender.equals("Tú", ignoreCase = true) || msgSender.equals("You", ignoreCase = true)) {
                    msgSender = cleanTitleSender(rawTitle, sourceApp)
                }

                if (msgSender.isNotBlank()) {
                    registerReplyTarget(msgSender, rawTitle, "", replyAction)
                    results.add(CapturedMessage(sbn.key, pkg, sourceApp, msgSender, msgText, sbn.postTime))
                }
            }
            if (results.isNotEmpty()) return results
        }

        // 3. Si es notificación agrupada o resumen, revisar EXTRA_TEXT_LINES
        val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)
        if (!lines.isNullOrEmpty()) {
            for (line in lines.takeLast(3)) {
                val lineStr = line?.toString()?.trim() ?: continue
                if (lineStr.isBlank() || isPlaceholderSystemText(lineStr)) continue

                val colonIdx = lineStr.indexOf(':')
                if (colonIdx in 2..35) {
                    val lineSender = cleanTitleSender(lineStr.substring(0, colonIdx), sourceApp)
                    val lineMsg = lineStr.substring(colonIdx + 1).trim()
                    if (lineSender.isNotBlank() && lineMsg.isNotBlank()) {
                        registerReplyTarget(lineSender, rawTitle, "", replyAction)
                        results.add(CapturedMessage(sbn.key, pkg, sourceApp, lineSender, lineMsg, sbn.postTime))
                    }
                } else {
                    val senderFallback = cleanTitleSender(rawTitle, sourceApp)
                    if (senderFallback.isNotBlank()) {
                        registerReplyTarget(senderFallback, rawTitle, "", replyAction)
                        results.add(CapturedMessage(sbn.key, pkg, sourceApp, senderFallback, lineStr, sbn.postTime))
                    }
                }
            }
            if (results.isNotEmpty()) return results
        }

        // 4. Ignorar resúmenes puros sin contenido real (ej: "3 mensajes de 2 chats")
        if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) {
            return emptyList()
        }

        // 5. Notificación estándar individual (BIG_TEXT o EXTRA_TEXT)
        val bestBody = if (bigText.length > rawText.length) bigText else rawText
        val cleanSender = cleanTitleSender(rawTitle, sourceApp)
        if (cleanSender.isNotBlank() && bestBody.isNotBlank() && !isPlaceholderSystemText(bestBody)) {
            registerReplyTarget(cleanSender, rawTitle, "", replyAction)
            results.add(CapturedMessage(sbn.key, pkg, sourceApp, cleanSender, bestBody, sbn.postTime))
        }

        return results
    }

    private fun registerReplyTarget(sender: String, rawTitle: String, convTitle: String, action: NotificationCompat.Action?) {
        if (action == null || action.actionIntent == null || action.remoteInputs.isNullOrEmpty()) return
        val senderKey = sender.trim().lowercase()
        if (senderKey.isNotBlank()) {
            pendingReplyActions[senderKey] = action
        }
        val titleKey = rawTitle.trim().lowercase()
        if (titleKey.isNotBlank()) {
            pendingReplyActions[titleKey] = action
        }
        val convKey = convTitle.trim().lowercase()
        if (convKey.isNotBlank()) {
            pendingReplyActions[convKey] = action
        }
    }

    private fun cleanTitleSender(rawTitle: String, sourceApp: String): String {
        val cleaned = rawTitle
            .replace(Regex("\\(\\d+\\s+mensajes?.*\\)$", RegexOption.IGNORE_CASE), "")
            .trim()
        if (cleaned.equals("WhatsApp", ignoreCase = true) || cleaned.equals("WhatsApp Business", ignoreCase = true)) {
            return sourceApp
        }
        return cleaned
    }

    private fun isPlaceholderSystemText(text: String): Boolean {
        val lower = text.lowercase()
        return lower.contains("buscando mensajes nuevos") ||
            lower.contains("checking for new messages") ||
            lower.contains("web está activo") ||
            lower.contains("esperando este mensaje") ||
            Regex("^\\d+\\s+mensajes?\\s+(nuevos?|de\\s+\\d+\\s+chats?)$").matches(lower)
    }

    private fun prefs() = getSharedPreferences("auravoz_prefs", Context.MODE_PRIVATE)

    private fun announceInBackground(sender: String, text: String, sourceApp: String) {
        val p = prefs()
        if (!p.getBoolean("auto_announce", true)) return
        if (!hasHeadphonesConnected(this).first) return

        val mode = p.getString("announce_mode", "ask") ?: "ask"
        val persona = p.getString("persona_id", "jarvis_alvaro") ?: "jarvis_alvaro"

        val phrase = when (mode) {
            "read_direct" -> "Mensaje de $sourceApp de $sender: $text"
            "summary_direct" -> {
                val short = text.split(Regex("(?<=[.!?])\\s+")).take(2).joinToString(" ")
                "En síntesis, señor, $sender por $sourceApp indica: $short"
            }
            else -> "Disculpe señor, tiene un mensaje nuevo en $sourceApp de $sender. Abra la aplicación y diga léelo, para escucharlo."
        }

        mainHandler.post {
            requestSpeechAudioFocus()
            if (neuralTts == null) neuralTts = NeuralButlerTts(applicationContext)
            neuralTts?.speak(
                personaId = persona,
                text = phrase,
                onDone = {},
                onFallbackOffline = {
                    mainHandler.post { speakWithSystemTts(phrase) }
                }
            )
        }
    }

    private fun requestSpeechAudioFocus() {
        try {
            val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val focusReq = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
                    )
                    .build()
                am.requestAudioFocus(focusReq)
            }
        } catch (_: Exception) {}
    }

    private fun speakWithSystemTts(phrase: String) {
        if (systemTts == null) {
            pendingSystemPhrase = phrase
            systemTts = TextToSpeech(applicationContext) { status ->
                if (status == TextToSpeech.SUCCESS) {
                    systemTtsReady = true
                    val res = systemTts?.setLanguage(Locale("es", "ES"))
                    if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                        systemTts?.setLanguage(Locale("es", "US"))
                    }
                    try {
                        val maleRegex = Regex("(eed|eef|esd|esf|male|masculin|jorge|pablo|alvaro|alonso|raul)", RegexOption.IGNORE_CASE)
                        val femaleRegex = Regex("(eea|eec|sfb|female|femenin|sabina|elena|paulina)", RegexOption.IGNORE_CASE)
                        val spanishVoices = systemTts?.voices?.filter { v ->
                            v.locale.language.equals("es", ignoreCase = true)
                        }.orEmpty()
                        val bestVoice = spanishVoices.firstOrNull { v ->
                            !v.isNetworkConnectionRequired && maleRegex.containsMatchIn(v.name) && !femaleRegex.containsMatchIn(v.name)
                        } ?: spanishVoices.firstOrNull { v ->
                            !v.isNetworkConnectionRequired
                        }
                        if (bestVoice != null) {
                            systemTts?.voice = bestVoice
                        }
                    } catch (_: Exception) {}
                    systemTts?.setPitch(1.0f)
                    systemTts?.setSpeechRate(1.0f)
                    val toSpeak = pendingSystemPhrase
                    pendingSystemPhrase = null
                    if (!toSpeak.isNullOrBlank()) {
                        systemTts?.speak(toSpeak, TextToSpeech.QUEUE_FLUSH, null, "auravoz-bg")
                    }
                }
            }
        } else if (systemTtsReady) {
            systemTts?.speak(phrase, TextToSpeech.QUEUE_FLUSH, null, "auravoz-bg")
        } else {
            pendingSystemPhrase = phrase
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        if (instance === this) instance = null
        neuralTts?.stop()
        systemTts?.shutdown()
    }
}
