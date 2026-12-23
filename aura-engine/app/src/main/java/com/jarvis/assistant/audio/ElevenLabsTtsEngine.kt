package com.jarvis.assistant.audio

import android.util.Log
import com.jarvis.assistant.data.preferences.AppPreferences
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * Streaming ElevenLabs Neural Text-to-Speech Engine (24kHz 16-bit Mono PCM)
 * with Multi-Key Auto-Rotation across up to 3 saved ElevenLabs API keys!
 * Feeds low-latency PCM audio directly into JARVIS's [AudioPlayer] so the 3D Orb
 * visualizer and speaker routing behave identically to native Gemini Live audio.
 */
object ElevenLabsTtsEngine {
    private const val TAG = "ElevenLabsTTS"
    private const val DEFAULT_VOICE_ID = "JBFqnCBsd6RMkjVDRZzb"
    private const val QUOTA_COOLDOWN_MS = 120_000L

    private val slotCooldownUntilMs = ConcurrentHashMap<Int, Long>()

    private val client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .build()
    }

    fun isAvailable(prefs: AppPreferences): Boolean {
        val now = System.currentTimeMillis()
        return prefs.getProviderKeys("elevenlabs").any { (slotIdx, _) ->
            now >= (slotCooldownUntilMs[slotIdx] ?: 0L)
        }
    }

    /**
     * Synthesizes [text] via ElevenLabs Flash v2.5 (multilingual Urdu/Hindi/English),
     * automatically rotating across Key #1 -> Key #2 -> Key #3 if any key hits quota.
     * Returns true if audio was streamed, or false if unavailable/failed.
     */
    suspend fun speakToAudioPlayer(
        text: String,
        prefs: AppPreferences,
        audioPlayer: AudioPlayer?
    ): Boolean = withContext(Dispatchers.IO) {
        val cleanText = text.trim()
        if (cleanText.isEmpty() || audioPlayer == null) {
            return@withContext false
        }

        val keys = prefs.getProviderKeys("elevenlabs")
        if (keys.isEmpty()) return@withContext false

        val voiceId = prefs.elevenLabsVoiceId.trim().ifEmpty { DEFAULT_VOICE_ID }
        val url = "https://api.elevenlabs.io/v1/text-to-speech/$voiceId/stream?output_format=pcm_24000&optimize_streaming_latency=3"

        val payload = JSONObject().apply {
            put("text", cleanText)
            put("model_id", "eleven_flash_v2_5")
            put("voice_settings", JSONObject().apply {
                put("stability", 0.50)
                put("similarity_boost", 0.78)
            })
        }.toString()

        val now = System.currentTimeMillis()
        for ((slotIdx, apiKey) in keys) {
            if (!isActive) break
            if (now < (slotCooldownUntilMs[slotIdx] ?: 0L)) continue

            val request = Request.Builder()
                .url(url)
                .header("xi-api-key", apiKey)
                .header("Content-Type", "application/json")
                .header("Accept", "audio/pcm")
                .post(payload.toRequestBody("application/json; charset=utf-8".toMediaType()))
                .build()

            try {
                client.newCall(request).execute().use { response ->
                    if (!response.isSuccessful) {
                        val code = response.code
                        Log.w(TAG, "ElevenLabs Key #${slotIdx + 1} returned HTTP $code — rotating to next key")
                        if (code == 401 || code == 402 || code == 403 || code == 429) {
                            slotCooldownUntilMs[slotIdx] = System.currentTimeMillis() + QUOTA_COOLDOWN_MS
                        }
                        return@use
                    }

                    val stream = response.body?.byteStream() ?: return@use
                    val buffer = ByteArray(4800) // 100ms of 24kHz 16-bit PCM
                    var carryByte: Int = -1
                    var totalBytesQueued = 0

                    while (isActive) {
                        val offset = if (carryByte != -1) {
                            buffer[0] = carryByte.toByte()
                            carryByte = -1
                            1
                        } else {
                            0
                        }
                        val read = stream.read(buffer, offset, buffer.size - offset)
                        if (read <= 0) break
                        val total = offset + read
                        val alignedLen = total and 1.inv()
                        if (alignedLen < total) {
                            carryByte = buffer[total - 1].toInt() and 0xFF
                        }
                        if (alignedLen >= 16) {
                            audioPlayer.enqueueAudio(buffer.copyOf(alignedLen))
                            totalBytesQueued += alignedLen
                        }
                    }
                    if (totalBytesQueued > 0) {
                        audioPlayer.notifyTurnComplete()
                        return@withContext true
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "ElevenLabs Key #${slotIdx + 1} failed (${e.message}), trying next slot...")
            }
        }
        return@withContext false
    }
}
