package com.lordexx.auravoz

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

class MainActivity : AppCompatActivity(), TextToSpeech.OnInitListener {

    companion object {
        @Volatile
        var isForeground: Boolean = false
    }

    private lateinit var webView: WebView
    private lateinit var neuralTts: NeuralButlerTts
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var customPitch: Float = 0.80f
    private var speechRecognizer: SpeechRecognizer? = null
    private var keepNativeListening = false
    private var pocketServiceActive = false
    @Volatile
    private var webPageLoaded = false
    @Volatile
    private var lastRebindAttemptMs = 0L

    private val whatsappReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            when (intent?.action) {
                WhatsAppNotificationService.ACTION_WHATSAPP_INCOMING -> {
                    if (!isForeground || !webPageLoaded) return // Queda en cola y en notificaciones activas hasta volver al frente
                    val sender = intent.getStringExtra("sender") ?: return
                    val message = intent.getStringExtra("message") ?: return
                    val sourceApp = intent.getStringExtra("sourceApp") ?: "WhatsApp"
                    WhatsAppNotificationService.drainQueuedMessages()
                    val jsSender = JSONObject.quote(sender)
                    val jsMsg = JSONObject.quote(message)
                    val jsSource = JSONObject.quote(sourceApp)
                    runOnUiThread {
                        webView.evaluateJavascript(
                            "window.onNativeWhatsAppMessage && window.onNativeWhatsAppMessage($jsSender, $jsMsg, $jsSource, false);",
                            null
                        )
                    }
                }
                WhatsAppNotificationService.ACTION_LISTENER_CONNECTED -> {
                    if (isForeground && webPageLoaded) {
                        flushPendingAndActiveWhatsAppToJs(silentSync = true)
                    }
                }
            }
        }
    }

    private val audioDeviceCallback = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) {
            pushEarphoneStateToJs()
        }

        override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) {
            pushEarphoneStateToJs()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.statusBarColor = Color.parseColor("#050911")
        window.navigationBarColor = Color.parseColor("#050911")

        neuralTts = NeuralButlerTts(this)
        tts = TextToSpeech(this, this)

        webView = WebView(this)
        setContentView(webView)

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            safeBrowsingEnabled = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = WebSettings.LOAD_DEFAULT
        }

        webView.addJavascriptInterface(AuraVozJsBridge(), "AuraVozAndroid")

        webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                webPageLoaded = false
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                webPageLoaded = true
                pushEarphoneStateToJs()
                flushPendingAndActiveWhatsAppToJs(silentSync = true)
            }

            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val host = request.url.host ?: return false
                if (host != "appassets.androidplatform.net") {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, request.url))
                    } catch (_: Exception) {}
                    return true
                }
                return false
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread {
                    val originHost = request.origin?.host
                    val allowed = request.resources.filter {
                        it == PermissionRequest.RESOURCE_AUDIO_CAPTURE
                    }.toTypedArray()
                    if (originHost == "appassets.androidplatform.net" && allowed.isNotEmpty()) {
                        request.grant(allowed)
                    } else {
                        request.deny()
                    }
                }
            }
        }

        val audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        audioManager.registerAudioDeviceCallback(audioDeviceCallback, null)

        val filter = IntentFilter().apply {
            addAction(WhatsAppNotificationService.ACTION_WHATSAPP_INCOMING)
            addAction(WhatsAppNotificationService.ACTION_LISTENER_CONNECTED)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(whatsappReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(whatsappReceiver, filter)
        }

        ensureNotificationListenerBound(force = true)
        webView.loadUrl("https://appassets.androidplatform.net/assets/public/index.html")
    }

    override fun onResume() {
        super.onResume()
        isForeground = true
        pushEarphoneStateToJs()
        flushPendingAndActiveWhatsAppToJs(silentSync = true)
    }

    override fun onPause() {
        super.onPause()
        isForeground = false
    }

    private fun flushPendingAndActiveWhatsAppToJs(silentSync: Boolean) {
        if (!::webView.isInitialized) return
        val enabled = isNotificationListenerEnabled()
        if (enabled && WhatsAppNotificationService.instance == null) {
            ensureNotificationListenerBound(force = true)
        }
        if (!webPageLoaded) return

        runOnUiThread {
            webView.evaluateJavascript(
                "window.onAuraVozPermissionSync && window.onAuraVozPermissionSync($enabled);",
                null
            )
        }
        if (!enabled) return

        val queued = WhatsAppNotificationService.drainQueuedMessages()
        if (queued.isNotEmpty()) {
            for (msg in queued) {
                val jsSender = JSONObject.quote(msg.sender)
                val jsMsg = JSONObject.quote(msg.text)
                val jsSource = JSONObject.quote(msg.sourceApp)
                runOnUiThread {
                    webView.evaluateJavascript(
                        "window.onNativeWhatsAppMessage && window.onNativeWhatsAppMessage($jsSender, $jsMsg, $jsSource, $silentSync);",
                        null
                    )
                }
            }
            return
        }

        // Si la cola estaba vacía, leer notificaciones activas actuales de WhatsApp y WhatsApp Business en la barra
        val activeJson = WhatsAppNotificationService.syncActiveNotificationsJson(this)
        if (activeJson != "[]") {
            val quotedJson = JSONObject.quote(activeJson)
            runOnUiThread {
                webView.evaluateJavascript(
                    "window.onNativeWhatsAppBatch && window.onNativeWhatsAppBatch($quotedJson, $silentSync);",
                    null
                )
            }
        }
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            val res = tts?.setLanguage(Locale("es", "ES"))
            if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                tts?.setLanguage(Locale("es", "US"))
            }

            // Seleccionar voz masculina en español disponible en el motor TTS de Android (ej. Google TTS eed / eef / esd / esf / male)
            try {
                val maleRegex = Regex("(eed|eef|esd|esf|male|masculin|jorge|pablo|alvaro|alonso|raul)", RegexOption.IGNORE_CASE)
                val femaleRegex = Regex("(eea|eec|sfb|female|femenin|sabina|elena|paulina)", RegexOption.IGNORE_CASE)
                val spanishVoices = tts?.voices?.filter { v ->
                    v.locale.language.equals("es", ignoreCase = true)
                }.orEmpty()

                val bestMaleVoice = spanishVoices.firstOrNull { v ->
                    !v.isNetworkConnectionRequired && maleRegex.containsMatchIn(v.name) && !femaleRegex.containsMatchIn(v.name)
                } ?: spanishVoices.firstOrNull { v ->
                    maleRegex.containsMatchIn(v.name) && !femaleRegex.containsMatchIn(v.name)
                }

                if (bestMaleVoice != null) {
                    tts?.voice = bestMaleVoice
                    customPitch = 0.84f
                } else {
                    // Si el teléfono solo tiene instalada la voz base offline, aplicamos registro barítono grave de mayordomo
                    customPitch = 0.74f
                }
            } catch (_: Exception) {
                customPitch = 0.78f
            }

            tts?.setPitch(customPitch)
            tts?.setSpeechRate(0.95f)

            tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {}
                override fun onDone(utteranceId: String?) {
                    runOnUiThread {
                        webView.evaluateJavascript("window.onAuraVozNativeTtsDone && window.onAuraVozNativeTtsDone();", null)
                    }
                }
                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) {
                    runOnUiThread {
                        webView.evaluateJavascript("window.onAuraVozNativeTtsDone && window.onAuraVozNativeTtsDone();", null)
                    }
                }
            })
            ttsReady = true
        }
    }

    private fun pushEarphoneStateToJs() {
        val (connected, name) = WhatsAppNotificationService.hasHeadphonesConnected(this)
        val jsName = JSONObject.quote(name)
        runOnUiThread {
            if (::webView.isInitialized) {
                webView.evaluateJavascript(
                    "window.onAuraVozEarphoneState && window.onAuraVozEarphoneState($connected, $jsName);",
                    null
                )
            }
        }
    }

    private fun isNotificationListenerEnabled(): Boolean {
        val cn = ComponentName(this, WhatsAppNotificationService::class.java)
        val flat = Settings.Secure.getString(contentResolver, "enabled_notification_listeners") ?: return false
        return flat.split(':').any { entry ->
            val parsed = ComponentName.unflattenFromString(entry)
            parsed == cn || parsed?.packageName == packageName
        } || flat.contains(packageName)
    }

    private fun ensureNotificationListenerBound(force: Boolean = false) {
        if (!isNotificationListenerEnabled()) return
        if (WhatsAppNotificationService.instance != null) return
        val now = System.currentTimeMillis()
        if (!force && now - lastRebindAttemptMs < 5000L) return
        lastRebindAttemptMs = now
        try {
            NotificationListenerService.requestRebind(
                ComponentName(this, WhatsAppNotificationService::class.java)
            )
        } catch (_: Exception) {}
    }

    private fun isPackageInstalled(targetPackage: String): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.getPackageInfo(targetPackage, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                packageManager.getPackageInfo(targetPackage, 0)
            }
            true
        } catch (_: PackageManager.NameNotFoundException) {
            false
        } catch (_: Exception) {
            false
        }
    }

    private fun startNativeRecognizerCycle() {
        if (!keepNativeListening) return
        if (!SpeechRecognizer.isRecognitionAvailable(this)) return

        if (speechRecognizer == null) {
            speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this).apply {
                setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {}
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {}
                    override fun onEvent(eventType: Int, params: Bundle?) {}

                    override fun onPartialResults(partialResults: Bundle?) {
                        val partial = partialResults
                            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            ?.firstOrNull()
                        if (!partial.isNullOrBlank()) {
                            val q = JSONObject.quote(partial)
                            webView.evaluateJavascript(
                                "window.onAuraVozNativeSpeechResult && window.onAuraVozNativeSpeechResult($q, false);",
                                null
                            )
                        }
                    }

                    override fun onResults(results: Bundle?) {
                        val best = results
                            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            ?.firstOrNull()
                        if (!best.isNullOrBlank()) {
                            val q = JSONObject.quote(best)
                            webView.evaluateJavascript(
                                "window.onAuraVozNativeSpeechResult && window.onAuraVozNativeSpeechResult($q, true);",
                                null
                            )
                        }
                        if (keepNativeListening) {
                            webView.postDelayed({ startNativeRecognizerCycle() }, 250)
                        }
                    }

                    override fun onError(error: Int) {
                        if (keepNativeListening) {
                            webView.postDelayed({ startNativeRecognizerCycle() }, 450)
                        }
                    }
                })
            }
        }

        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, "es-ES")
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            // Preferencia Offline activa para que funcione incluso sin conexión a internet si el paquete español está en el celular
            putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
        }
        try {
            speechRecognizer?.startListening(intent)
        } catch (_: Exception) {
        }
    }

    inner class AuraVozJsBridge {

        @JavascriptInterface
        fun getSystemStatusJson(): String {
            val (earConnected, earName) = WhatsAppNotificationService.hasHeadphonesConnected(this@MainActivity)
            val micOk = ContextCompat.checkSelfPermission(
                this@MainActivity,
                Manifest.permission.RECORD_AUDIO
            ) == PackageManager.PERMISSION_GRANTED

            return JSONObject().apply {
                put("notificationListenerGranted", isNotificationListenerEnabled())
                put("micGranted", micOk)
                put("earphonesHardwareConnected", earConnected)
                put("audioDeviceName", earName)
                put("pocketServiceRunning", pocketServiceActive)
            }.toString()
        }

        @JavascriptInterface
        fun areEarphonesConnected(): Boolean {
            return WhatsAppNotificationService.hasHeadphonesConnected(this@MainActivity).first
        }

        @JavascriptInterface
        fun getConnectedAudioDeviceName(): String {
            return WhatsAppNotificationService.hasHeadphonesConnected(this@MainActivity).second
        }

        @JavascriptInterface
        fun openNotificationListenerSettings() {
            val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        }

        @JavascriptInterface
        fun requestRuntimePermissions() {
            val perms = mutableListOf(Manifest.permission.RECORD_AUDIO)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                perms.add(Manifest.permission.BLUETOOTH_CONNECT)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                perms.add(Manifest.permission.POST_NOTIFICATIONS)
            }
            ActivityCompat.requestPermissions(this@MainActivity, perms.toTypedArray(), 201)
        }

        @JavascriptInterface
        fun setAutoAnnounceWhatsApp(enabled: Boolean, mode: String, personaId: String) {
            getSharedPreferences("auravoz_prefs", Context.MODE_PRIVATE).edit()
                .putBoolean("auto_announce", enabled)
                .putString("announce_mode", mode)
                .putString("persona_id", personaId)
                .apply()
        }

        @JavascriptInterface
        fun setVoicePitch(pitch: Float) {
            customPitch = pitch.coerceIn(0.60f, 1.15f)
            tts?.setPitch(customPitch)
        }

        @JavascriptInterface
        fun speakOfflineSpanish(text: String) {
            if (!ttsReady) return
            tts?.setPitch(customPitch)
            tts?.setSpeechRate(0.95f)
            val params = Bundle().apply {
                putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, AudioManager.STREAM_MUSIC)
            }
            tts?.speak(text, TextToSpeech.QUEUE_FLUSH, params, "auravoz-${System.currentTimeMillis()}")
        }

        @JavascriptInterface
        fun speakButlerNeural(personaId: String, text: String, forceOfflineOnly: Boolean) {
            if (forceOfflineOnly || personaId == "davefx_offline") {
                speakOfflineSpanish(text)
                return
            }
            neuralTts.speak(
                personaId = personaId,
                text = text,
                onDone = {
                    runOnUiThread {
                        webView.evaluateJavascript("window.onAuraVozNativeTtsDone && window.onAuraVozNativeTtsDone();", null)
                    }
                },
                onFallbackOffline = {
                    runOnUiThread {
                        speakOfflineSpanish(text)
                    }
                }
            )
        }

        @JavascriptInterface
        fun stopSpeaking() {
            neuralTts.stop()
            tts?.stop()
        }

        @JavascriptInterface
        fun startOfflineSpeechListening() {
            runOnUiThread {
                keepNativeListening = true
                startNativeRecognizerCycle()
            }
        }

        @JavascriptInterface
        fun stopOfflineSpeechListening() {
            runOnUiThread {
                keepNativeListening = false
                speechRecognizer?.stopListening()
                speechRecognizer?.destroy()
                speechRecognizer = null
            }
        }

        @JavascriptInterface
        fun getWhatsAppDiagnosticsJson(): String {
            val listenerEnabled = isNotificationListenerEnabled()
            if (listenerEnabled && WhatsAppNotificationService.instance == null) {
                ensureNotificationListenerBound(force = false)
            }
            val (activeCount, activePackages) = WhatsAppNotificationService.getActiveWhatsAppNotificationStats()
            return JSONObject().apply {
                put("w4bInstalled", isPackageInstalled("com.whatsapp.w4b"))
                put("waInstalled", isPackageInstalled("com.whatsapp"))
                put("listenerSettingEnabled", listenerEnabled)
                put("listenerServiceBound", WhatsAppNotificationService.instance != null)
                put("activeWspNotifsCount", activeCount)
                put("activePackagesSample", JSONArray(activePackages))
            }.toString()
        }

        @JavascriptInterface
        fun replyToWhatsApp(contact: String, message: String): Boolean {
            return WhatsAppNotificationService.replyToWhatsAppContact(this@MainActivity, contact, message)
        }

        @JavascriptInterface
        fun syncActiveWhatsAppMessages(): String {
            if (isNotificationListenerEnabled() && WhatsAppNotificationService.instance == null) {
                ensureNotificationListenerBound(force = true)
            }
            return WhatsAppNotificationService.syncActiveNotificationsJson(this@MainActivity)
        }

        @JavascriptInterface
        fun setForegroundPocketService(enable: Boolean) {
            pocketServiceActive = enable
            val svc = Intent(this@MainActivity, EarphoneForegroundService::class.java)
            if (enable) {
                ContextCompat.startForegroundService(this@MainActivity, svc)
            } else {
                stopService(svc)
            }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        try {
            unregisterReceiver(whatsappReceiver)
        } catch (_: Exception) {}
        val audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        audioManager.unregisterAudioDeviceCallback(audioDeviceCallback)
        neuralTts.stop()
        tts?.shutdown()
        speechRecognizer?.destroy()
    }
}
