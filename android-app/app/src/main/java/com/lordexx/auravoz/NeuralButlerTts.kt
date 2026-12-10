package com.lordexx.auravoz

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.TimeUnit

/**
 * Motor Neural HD Nativo de Mayordomo para Android (Voces humanas reales de estudio:
 * Álvaro, Jorge, Alonso y Gonzalo) con caché en disco para reproducción Offline instantánea
 * y soporte de corte inmediato (<15ms Barge-In) al hablar por audífonos.
 */
class NeuralButlerTts(private val context: Context) {

    companion object {
        private const val TRUSTED_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4"
        private const val WSS_BASE = "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1"
        private const val EDGE_COPYRIGHT = "Copyright (C) Microsoft Corporation. All rights reserved."

        private val MIX_FIRST = intArrayOf(0xCF98B111.toInt(), 0x87085B9F.toInt(), 0x12CEB96D, 0x257E1D83)
        private val MIX_SECOND = intArrayOf(0xA27416F5.toInt(), 0xD38396FF.toInt(), 0x7C932B89, 0xBFA49F69.toInt())

        private fun swapHalves(v: Int): Int = (v shl 16) or (v ushr 16)

        private fun swapTerm(word: Int, key: Int, swWord: Int, swSum: Int, swProd: Int): Int {
            val sum = (word * key) + (swapHalves(word) * swWord)
            val product = swapHalves(sum) * swSum
            return (swapHalves(product) * swProd) + product
        }

        private fun swapAndMultiply(initial: Int, mults: IntArray): Int {
            var v = initial
            for (m in mults) {
                v = swapHalves(v) * m
            }
            return v
        }

        fun generateSecMsGecV2(): String {
            val ticks = (System.currentTimeMillis() / 1000L) + 11644473600L
            val rounded = ticks - (ticks % 300L)
            val winTicks = rounded * 10000000L
            val inputBytes = (EDGE_COPYRIGHT + "${winTicks}${TRUSTED_TOKEN}").toByteArray(Charsets.UTF_8)
            val digest = MessageDigest.getInstance("SHA-256").digest(inputBytes)

            val dBuf = ByteBuffer.wrap(digest).order(ByteOrder.LITTLE_ENDIAN)
            val firstKey = dBuf.getInt(0) or 1
            val secondKey = dBuf.getInt(4) or 1

            val paddedLen = ((inputBytes.size + 7) / 8) * 8
            val padded = ByteArray(paddedLen)
            System.arraycopy(inputBytes, 0, padded, 0, inputBytes.size)
            val wBuf = ByteBuffer.wrap(padded).order(ByteOrder.LITTLE_ENDIAN)

            var swapSum = 0
            var lastSwap = 0
            var mix = 0
            var mixSum = 0

            var offset = 0
            while (offset < paddedLen) {
                val firstWord = wBuf.getInt(offset)
                val secondWord = wBuf.getInt(offset + 4)

                val firstSwap = swapTerm(firstWord, firstKey, 0xEF0569FB.toInt(), 0x76F50F34, 0xC3EFEA97.toInt())
                lastSwap = swapTerm(secondWord, secondKey, 0xC31713DB.toInt(), 0x1881CE3C, 0x35BD1EC9)
                swapSum += firstSwap + lastSwap

                mix = swapAndMultiply((mix + firstWord) * firstKey, MIX_FIRST)
                mixSum += mix
                mix = swapAndMultiply((mix + secondWord) * secondKey, MIX_SECOND)
                mixSum += mix

                offset += 8
            }

            val csBytes = ByteArray(8)
            ByteBuffer.wrap(csBytes).order(ByteOrder.LITTLE_ENDIAN).apply {
                putInt(0, lastSwap xor mix)
                putInt(4, swapSum xor mixSum)
            }

            return "${csBytes.toUpperHex()}-${digest.toUpperHex()}"
        }

        private fun ByteArray.toUpperHex(): String = joinToString("") { "%02X".format(it) }
    }

    private val client = OkHttpClient.Builder()
        .connectTimeout(4, TimeUnit.SECONDS)
        .readTimeout(8, TimeUnit.SECONDS)
        .build()

    private val cacheDir = File(context.cacheDir, "neural_butler_cache").apply { mkdirs() }
    private var mediaPlayer: MediaPlayer? = null
    private var activeSocket: WebSocket? = null

    fun resolveVoiceSpec(personaId: String): Triple<String, String, String> {
        return when (personaId) {
            "jarvis_alvaro" -> Triple("es-ES-AlvaroNeural", "+0Hz", "+0%")
            "alonso_exec" -> Triple("es-US-AlonsoNeural", "+0Hz", "+0%")
            "gonzalo_gentleman" -> Triple("es-CO-GonzaloNeural", "+0Hz", "+0%")
            else -> Triple("es-MX-JorgeNeural", "+0Hz", "+0%") // Default: Alfred Jorge HD natural
        }
    }

    fun stop() {
        try {
            activeSocket?.cancel()
            activeSocket = null
        } catch (_: Exception) {}
        try {
            mediaPlayer?.let {
                if (it.isPlaying) it.stop()
                it.release()
            }
        } catch (_: Exception) {}
        mediaPlayer = null
    }

    fun speak(
        personaId: String,
        text: String,
        pitchOffsetHz: Int = 0,
        onDone: () -> Unit,
        onFallbackOffline: () -> Unit
    ) {
        stop()
        val (voiceName, basePitch, rate) = resolveVoiceSpec(personaId)
        val rawPitchNum = (basePitch.replace("Hz", "").replace("+", "").toIntOrNull() ?: 0) + pitchOffsetHz
        val finalPitchHz = if (rawPitchNum >= 0) "+${rawPitchNum}Hz" else "${rawPitchNum}Hz"
        val cacheKey = MessageDigest.getInstance("SHA-256")
            .digest("$voiceName|$finalPitchHz|$rate|$text".toByteArray())
            .toUpperHex()
            .take(28)

        val cachedMp3 = File(cacheDir, "$cacheKey.mp3")
        if (cachedMp3.exists() && cachedMp3.length() > 512) {
            playMp3File(cachedMp3, onDone, onFallbackOffline)
            return
        }

        val connId = UUID.randomUUID().toString().replace("-", "")
        val secGec = generateSecMsGecV2()
        val url = "$WSS_BASE?TrustedClientToken=$TRUSTED_TOKEN&Sec-MS-GEC=$secGec&Sec-MS-GEC-Version=2-143.0.3650.96&ConnectionId=$connId"

        val req = Request.Builder()
            .url(url)
            .header("Origin", "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold")
            .header(
                "User-Agent",
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0"
            )
            .build()

        val reqId = UUID.randomUUID().toString().replace("-", "")
        val locale = voiceName.substring(0, 5)
        val escapedText = text
            .replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")

        val audioOut = ByteArrayOutputStream()
        var completed = false

        activeSocket = client.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                val configMsg = "Content-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n" +
                    """{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}"""
                webSocket.send(configMsg)

                val ssml = "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='$locale'>" +
                    "<voice name='$voiceName'>" +
                    "<prosody pitch='$finalPitchHz' rate='$rate'>$escapedText</prosody>" +
                    "</voice></speak>"
                val ssmlMsg = "X-RequestId:$reqId\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\n\r\n$ssml"
                webSocket.send(ssmlMsg)
            }

            override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                val arr = bytes.toByteArray()
                val marker = "Path:audio\r\n".toByteArray(Charsets.UTF_8)
                val idx = indexOfSubArray(arr, marker)
                if (idx >= 0) {
                    val start = idx + marker.size
                    if (start < arr.size) {
                        audioOut.write(arr, start, arr.size - start)
                    }
                }
            }

            override fun onMessage(webSocket: WebSocket, textMsg: String) {
                if (textMsg.contains("Path:turn.end")) {
                    completed = true
                    webSocket.close(1000, null)
                    val mp3Bytes = audioOut.toByteArray()
                    if (mp3Bytes.size > 512) {
                        cachedMp3.writeBytes(mp3Bytes)
                        playMp3File(cachedMp3, onDone, onFallbackOffline)
                    } else {
                        onFallbackOffline()
                    }
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                if (!completed) {
                    completed = true
                    onFallbackOffline()
                }
            }
        })
    }

    private fun playMp3File(file: File, onDone: () -> Unit, onError: () -> Unit) {
        try {
            val mp = MediaPlayer()
            mediaPlayer = mp
            mp.setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
            mp.setDataSource(file.absolutePath)
            mp.setOnCompletionListener {
                it.release()
                if (mediaPlayer === it) mediaPlayer = null
                onDone()
            }
            mp.setOnErrorListener { player, _, _ ->
                player.release()
                if (mediaPlayer === player) mediaPlayer = null
                onError()
                true
            }
            mp.prepare()
            mp.start()
        } catch (_: Exception) {
            onError()
        }
    }

    private fun indexOfSubArray(haystack: ByteArray, needle: ByteArray): Int {
        outer@ for (i in 0..haystack.size - needle.size) {
            for (j in needle.indices) {
                if (haystack[i + j] != needle[j]) continue@outer
            }
            return i
        }
        return -1
    }
}
