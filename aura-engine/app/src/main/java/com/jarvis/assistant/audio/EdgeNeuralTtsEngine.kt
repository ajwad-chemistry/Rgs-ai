package com.jarvis.assistant.audio

import android.content.Context
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.util.Log
import com.jarvis.assistant.data.preferences.AppPreferences
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.isActive
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import java.io.ByteArrayOutputStream
import java.io.File
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume

/**
 * 100% FREE, UNLIMITED, Zero-API-Key Microsoft Edge Neural Text-to-Speech Engine!
 * Supports ultra-natural Urdu (`ur-PK-AsadNeural`, `ur-PK-UzmaNeural`),
 * Hindi (`hi-IN-MadhurNeural`, `hi-IN-SwaraNeural`), and JARVIS British/US English
 * (`en-GB-RyanNeural`, `en-US-GuyNeural`).
 *
 * Synthesizes 24kHz neural MP3 via Edge Read-Aloud WebSocket (with Sec-MS-GEC DRM token),
 * decodes to raw 24kHz 16-bit Mono PCM using Android hardware [MediaCodec], and streams
 * directly into [AudioPlayer] so the 3D WebGL Orb reacts identically to Gemini Live!
 */
object EdgeNeuralTtsEngine {
    private const val TAG = "EdgeNeuralTTS"
    private const val TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4"
    private const val CHROMIUM_FULL_VERSION = "131.0.2903.112"
    private const val SEC_MS_GEC_VERSION = "1-$CHROMIUM_FULL_VERSION"
    private const val WIN_EPOCH_OFFSET_SEC = 11644473600L

    val SUPPORTED_VOICES: List<Pair<String, String>> = listOf(
        "auto" to "Auto Smart Voice (Urdu Asad / Hindi Madhur / British Ryan)",
        "ur-PK-AsadNeural" to "Urdu Male — Asad Neural (Pakistan • Realistic)",
        "ur-PK-UzmaNeural" to "Urdu Female — Uzma Neural (Pakistan • Realistic)",
        "hi-IN-MadhurNeural" to "Hindi/Hinglish Male — Madhur Neural (India • Realistic)",
        "hi-IN-SwaraNeural" to "Hindi/Hinglish Female — Swara Neural (India • Realistic)",
        "en-GB-RyanNeural" to "JARVIS British Male — Ryan Neural (UK • Classic)",
        "en-US-GuyNeural" to "English Male — Guy Neural (US • Warm)"
    )

    private val wsClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .build()
    }

    fun resolveVoiceName(text: String, prefs: AppPreferences): String {
        val chosen = prefs.edgeTtsVoice.trim()
        if (chosen.isNotEmpty() && chosen != "auto") return chosen

        // Auto-detect script & user language preference
        val hasArabicUrduScript = text.any { it.code in 0x0600..0x06FF || it.code in 0x0750..0x077F }
        if (hasArabicUrduScript) return "ur-PK-AsadNeural"

        val hasDevanagariScript = text.any { it.code in 0x0900..0x097F }
        if (hasDevanagariScript) return "hi-IN-MadhurNeural"

        val langPref = prefs.language.lowercase(Locale.ROOT)
        return when {
            langPref.contains("urdu") -> "ur-PK-AsadNeural"
            langPref.contains("hindi") || langPref.contains("hinglish") -> "hi-IN-MadhurNeural"
            else -> {
                // Check common Roman Urdu/Hinglish conversational markers
                val lower = " ${text.lowercase(Locale.ROOT)} "
                val romanMarkers = listOf(" hai ", " hain ", " kar ", " diya ", " aap ", " main ", " nahi ", " kya ", " mein ", " aur ")
                if (romanMarkers.count { lower.contains(it) } >= 2) {
                    "hi-IN-MadhurNeural"
                } else {
                    "en-GB-RyanNeural"
                }
            }
        }
    }

    suspend fun speakToAudioPlayer(
        context: Context,
        text: String,
        prefs: AppPreferences,
        audioPlayer: AudioPlayer?
    ): Boolean = withContext(Dispatchers.IO) {
        if (!prefs.edgeTtsEnabled || audioPlayer == null) return@withContext false
        val cleanText = text.trim()
        if (cleanText.isEmpty()) return@withContext false

        val voice = resolveVoiceName(cleanText, prefs)
        val mp3Bytes = withTimeoutOrNull(16_000L) {
            fetchEdgeMp3Bytes(cleanText.take(1800), voice)
        }
        if (mp3Bytes == null || mp3Bytes.size < 256) {
            Log.w(TAG, "Edge Neural TTS returned empty audio for voice=$voice")
            return@withContext false
        }

        return@withContext decodeMp3ToAudioPlayer24k(context, mp3Bytes, audioPlayer) { isActive }
    }

    private fun generateSecMsGecToken(): String {
        val unixSec = System.currentTimeMillis() / 1000L
        var ticks = unixSec + WIN_EPOCH_OFFSET_SEC
        ticks -= (ticks % 300L) // Round down to nearest 5-minute window
        val winTicks100ns = ticks * 10_000_000L
        val toHash = "$winTicks100ns$TRUSTED_CLIENT_TOKEN"
        val digest = MessageDigest.getInstance("SHA-256").digest(toHash.toByteArray(Charsets.US_ASCII))
        return digest.joinToString("") { "%02X".format(it) }
    }

    private fun buildEdgeTimestamp(): String {
        val sdf = SimpleDateFormat("EEE MMM dd yyyy HH:mm:ss 'GMT+0000 (Coordinated Universal Time)'", Locale.US)
        sdf.timeZone = TimeZone.getTimeZone("UTC")
        return sdf.format(Date())
    }

    private fun escapeXml(input: String): String {
        return input
            .replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
            .replace("\"", "&quot;")
            .replace("'", "&apos;")
    }

    private suspend fun fetchEdgeMp3Bytes(text: String, voice: String): ByteArray? =
        suspendCancellableCoroutine { cont ->
            val connId = UUID.randomUUID().toString().replace("-", "")
            val reqId = UUID.randomUUID().toString().replace("-", "")
            val secMsGec = generateSecMsGecToken()
            val url = "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1" +
                "?TrustedClientToken=$TRUSTED_CLIENT_TOKEN&Sec-MS-GEC=$secMsGec&Sec-MS-GEC-Version=$SEC_MS_GEC_VERSION&ConnectionId=$connId"

            val request = Request.Builder()
                .url(url)
                .header("Origin", "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold")
                .header("Pragma", "no-cache")
                .header("Cache-Control", "no-cache")
                .header(
                    "User-Agent",
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/$CHROMIUM_FULL_VERSION Safari/537.36 Edg/$CHROMIUM_FULL_VERSION"
                )
                .build()

            val mp3Out = ByteArrayOutputStream(32_768)
            var completed = false

            fun finishOnce(result: ByteArray?) {
                synchronized(mp3Out) {
                    if (completed) return
                    completed = true
                }
                if (cont.isActive) cont.resume(result)
            }

            val ws = wsClient.newWebSocket(request, object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    val ts = buildEdgeTimestamp()
                    val configMsg = "X-Timestamp:$ts\r\n" +
                        "Content-Type:application/json; charset=utf-8\r\n" +
                        "Path:speech.config\r\n\r\n" +
                        "{\"context\":{\"synthesis\":{\"audio\":{\"metadataoptions\":{\"sentenceBoundaryEnabled\":\"false\",\"wordBoundaryEnabled\":\"false\"},\"outputFormat\":\"audio-24khz-48kbitrate-mono-mp3\"}}}}"
                    webSocket.send(configMsg)

                    val langCode = voice.split("-").take(2).joinToString("-").ifEmpty { "en-US" }
                    val ssml = "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='$langCode'>" +
                        "<voice name='$voice'><prosody pitch='+0Hz' rate='+4%' volume='+0%'>${escapeXml(text)}</prosody></voice></speak>"
                    val ssmlMsg = "X-RequestId:$reqId\r\n" +
                        "Content-Type:application/ssml+xml\r\n" +
                        "X-Timestamp:${buildEdgeTimestamp()}Z\r\n" +
                        "Path:ssml\r\n\r\n$ssml"
                    webSocket.send(ssmlMsg)
                }

                override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                    val arr = bytes.toByteArray()
                    if (arr.size < 2) return
                    val headerLen = ((arr[0].toInt() and 0xFF) shl 8) or (arr[1].toInt() and 0xFF)
                    val audioStart = 2 + headerLen
                    if (audioStart < arr.size) {
                        val headerText = String(arr, 2, headerLen, Charsets.UTF_8)
                        if (headerText.contains("Path:audio", ignoreCase = true)) {
                            synchronized(mp3Out) {
                                mp3Out.write(arr, audioStart, arr.size - audioStart)
                            }
                        }
                    }
                }

                override fun onMessage(webSocket: WebSocket, text: String) {
                    if (text.contains("Path:turn.end", ignoreCase = true)) {
                        val bytes = synchronized(mp3Out) { mp3Out.toByteArray() }
                        try { webSocket.close(1000, "done") } catch (_: Exception) {}
                        finishOnce(bytes)
                    }
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    Log.w(TAG, "Edge TTS WebSocket failure: ${t.message}")
                    finishOnce(null)
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    val bytes = synchronized(mp3Out) { mp3Out.toByteArray() }
                    finishOnce(bytes.takeIf { it.isNotEmpty() })
                }
            })

            cont.invokeOnCancellation {
                try { ws.cancel() } catch (_: Exception) {}
            }
        }

    private fun decodeMp3ToAudioPlayer24k(
        context: Context,
        mp3Bytes: ByteArray,
        audioPlayer: AudioPlayer,
        shouldContinue: () -> Boolean
    ): Boolean {
        val tempFile = File(context.cacheDir, "edge_tts_${System.nanoTime()}.mp3")
        var extractor: MediaExtractor? = null
        var codec: MediaCodec? = null
        return try {
            tempFile.writeBytes(mp3Bytes)
            extractor = MediaExtractor().apply { setDataSource(tempFile.absolutePath) }
            if (extractor.trackCount <= 0) return false

            val format = extractor.getTrackFormat(0)
            val mime = format.getString(MediaFormat.KEY_MIME) ?: return false
            var sampleRate = if (format.containsKey(MediaFormat.KEY_SAMPLE_RATE)) format.getInteger(MediaFormat.KEY_SAMPLE_RATE) else 24000
            var channelCount = if (format.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) format.getInteger(MediaFormat.KEY_CHANNEL_COUNT) else 1

            extractor.selectTrack(0)
            codec = MediaCodec.createDecoderByType(mime).apply {
                configure(format, null, null, 0)
                start()
            }

            val bufferInfo = MediaCodec.BufferInfo()
            var inputDone = false
            var outputDone = false
            val pcmAccumulator = ByteArrayOutputStream(9600)
            var totalQueued = 0

            while (!outputDone && shouldContinue()) {
                if (!inputDone) {
                    val inIdx = codec.dequeueInputBuffer(10_000L)
                    if (inIdx >= 0) {
                        val inBuf = codec.getInputBuffer(inIdx)
                        if (inBuf != null) {
                            inBuf.clear()
                            val sampleSize = extractor.readSampleData(inBuf, 0)
                            if (sampleSize < 0) {
                                codec.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                                inputDone = true
                            } else {
                                codec.queueInputBuffer(inIdx, 0, sampleSize, extractor.sampleTime, 0)
                                extractor.advance()
                            }
                        }
                    }
                }

                val outIdx = codec.dequeueOutputBuffer(bufferInfo, 10_000L)
                when {
                    outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                        val newFmt = codec.outputFormat
                        if (newFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
                            sampleRate = newFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                        }
                        if (newFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
                            channelCount = newFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
                        }
                    }
                    outIdx >= 0 -> {
                        val outBuf = codec.getOutputBuffer(outIdx)
                        if (outBuf != null && bufferInfo.size > 0) {
                            outBuf.position(bufferInfo.offset)
                            outBuf.limit(bufferInfo.offset + bufferInfo.size)
                            val rawChunk = ByteArray(bufferInfo.size)
                            outBuf.get(rawChunk)

                            val mono24k = normalizePcmTo24kMono16Bit(rawChunk, sampleRate, channelCount)
                            pcmAccumulator.write(mono24k)
                            while (pcmAccumulator.size() >= 4800) {
                                val all = pcmAccumulator.toByteArray()
                                audioPlayer.enqueueAudio(all.copyOfRange(0, 4800))
                                totalQueued += 4800
                                pcmAccumulator.reset()
                                if (all.size > 4800) {
                                    pcmAccumulator.write(all, 4800, all.size - 4800)
                                }
                            }
                        }
                        codec.releaseOutputBuffer(outIdx, false)
                        if ((bufferInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                            outputDone = true
                        }
                    }
                }
            }

            val tail = pcmAccumulator.toByteArray()
            val alignedTailLen = tail.size and 1.inv()
            if (alignedTailLen >= 16) {
                audioPlayer.enqueueAudio(tail.copyOf(alignedTailLen))
                totalQueued += alignedTailLen
            }
            if (totalQueued > 0) {
                audioPlayer.notifyTurnComplete()
            }
            totalQueued > 0
        } catch (e: Exception) {
            Log.w(TAG, "Failed decoding Edge MP3 to 24kHz PCM: ${e.message}")
            false
        } finally {
            try { codec?.stop() } catch (_: Exception) {}
            try { codec?.release() } catch (_: Exception) {}
            try { extractor?.release() } catch (_: Exception) {}
            try { tempFile.delete() } catch (_: Exception) {}
        }
    }

    private fun normalizePcmTo24kMono16Bit(rawPcm: ByteArray, srcRate: Int, channels: Int): ByteArray {
        if (srcRate == 24000 && channels == 1) {
            val even = rawPcm.size and 1.inv()
            return if (even == rawPcm.size) rawPcm else rawPcm.copyOf(even)
        }
        val frameBytes = 2 * channels.coerceAtLeast(1)
        val totalFrames = rawPcm.size / frameBytes
        if (totalFrames <= 0) return ByteArray(0)

        val monoSamples = ShortArray(totalFrames)
        for (i in 0 until totalFrames) {
            val base = i * frameBytes
            val lo = rawPcm[base].toInt() and 0xFF
            val hi = rawPcm[base + 1].toInt()
            monoSamples[i] = ((hi shl 8) or lo).toShort()
        }

        if (srcRate == 24000 || srcRate <= 0) {
            val out = ByteArray(totalFrames * 2)
            for (i in 0 until totalFrames) {
                val s = monoSamples[i].toInt()
                out[i * 2] = (s and 0xFF).toByte()
                out[i * 2 + 1] = ((s shr 8) and 0xFF).toByte()
            }
            return out
        }

        val outFrames = ((totalFrames.toLong() * 24000L) / srcRate.toLong()).toInt().coerceAtLeast(1)
        val out = ByteArray(outFrames * 2)
        for (i in 0 until outFrames) {
            val srcPos = (i.toDouble() * srcRate.toDouble()) / 24000.0
            val idx0 = srcPos.toInt().coerceIn(0, totalFrames - 1)
            val idx1 = (idx0 + 1).coerceIn(0, totalFrames - 1)
            val frac = srcPos - idx0
            val sample = (monoSamples[idx0] * (1.0 - frac) + monoSamples[idx1] * frac).toInt().coerceIn(-32768, 32767)
            out[i * 2] = (sample and 0xFF).toByte()
            out[i * 2 + 1] = ((sample shr 8) and 0xFF).toByte()
        }
        return out
    }
}
