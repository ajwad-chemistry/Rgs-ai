package com.jarvis.assistant.automation.pc

import com.jarvis.assistant.data.preferences.AppPreferences
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.TimeUnit

/**
 * JARVIS Desktop / Laptop Remote Control Bridge!
 * Controls Windows / Mac / Linux PCs over:
 *  1. Local Wi-Fi / Tailscale HTTP Companion Server (`pc_companion/jarvis_pc_server.py`)
 *  2. Telegram Bot Bridge fallback (works anywhere over 4G/5G mobile internet!)
 */
object PcCompanionBridge {

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(7, TimeUnit.SECONDS)
            .readTimeout(12, TimeUnit.SECONDS)
            .build()
    }

    suspend fun executePcCommand(
        prefs: AppPreferences,
        action: String,
        targetOrValue: String = ""
    ): JSONObject = withContext(Dispatchers.IO) {
        val cleanAction = action.trim().lowercase(Locale.ROOT)

        // Allow configuring PC IP/URL directly via voice tool if user says "connect PC at 192.168.1.25:8765"
        if (cleanAction == "configure" || cleanAction == "set_url") {
            val normalized = normalizeBridgeUrl(targetOrValue)
            if (normalized.isEmpty()) {
                return@withContext JSONObject().put("status", "error").put("message", "Provide valid PC IP or URL (e.g. 192.168.1.20:8765).")
            }
            prefs.pcBridgeUrl = normalized
            return@withContext JSONObject()
                .put("status", "success")
                .put("pc_bridge_url", normalized)
                .put("message", "PC Companion Bridge URL saved as $normalized.")
        }

        val pcUrl = normalizeBridgeUrl(prefs.pcBridgeUrl)
        if (pcUrl.isNotEmpty()) {
            try {
                val endpoint = if (pcUrl.endsWith("/jarvis")) pcUrl else "${pcUrl.trimEnd('/')}/jarvis"
                val payload = JSONObject().apply {
                    put("action", cleanAction)
                    put("value", targetOrValue)
                }.toString()

                val builder = Request.Builder()
                    .url(endpoint)
                    .header("Content-Type", "application/json")
                if (prefs.pcBridgeToken.isNotBlank()) {
                    builder.header("Authorization", "Bearer ${prefs.pcBridgeToken.trim()}")
                }
                builder.post(payload.toRequestBody("application/json; charset=utf-8".toMediaType()))

                httpClient.newCall(builder.build()).execute().use { resp ->
                    val raw = resp.body?.string().orEmpty()
                    if (resp.isSuccessful) {
                        val parsed = try { JSONObject(raw) } catch (_: Exception) { JSONObject().put("output", raw) }
                        return@withContext JSONObject().apply {
                            put("status", "success")
                            put("transport", "Wi-Fi/HTTP Bridge")
                            put("action", cleanAction)
                            put("pc_response", parsed)
                            put("message", parsed.optString("message", "Executed '$cleanAction' on PC successfully."))
                        }
                    } else {
                        return@withContext JSONObject()
                            .put("status", "error")
                            .put("message", "PC server returned HTTP ${resp.code}: ${raw.take(140)}")
                    }
                }
            } catch (e: Exception) {
                // Fall through to Telegram bridge if configured
                if (prefs.pcTelegramBotToken.isBlank() || prefs.pcTelegramChatId.isBlank()) {
                    return@withContext JSONObject()
                        .put("status", "error")
                        .put("message", "Could not reach PC at $pcUrl (${e.message}). Ensure jarvis_pc_server.py is running on your PC on the same Wi-Fi/Tailscale network.")
                }
            }
        }

        // Fallback: Telegram Bot PC Command Relay
        if (prefs.pcTelegramBotToken.isNotBlank() && prefs.pcTelegramChatId.isNotBlank()) {
            return@withContext try {
                val tgUrl = "https://api.telegram.org/bot${prefs.pcTelegramBotToken.trim()}/sendMessage"
                val cmdMsg = "/jarvis_pc $cleanAction $targetOrValue".trim()
                val body = JSONObject()
                    .put("chat_id", prefs.pcTelegramChatId.trim())
                    .put("text", cmdMsg)
                    .toString()
                val req = Request.Builder()
                    .url(tgUrl)
                    .header("Content-Type", "application/json")
                    .post(body.toRequestBody("application/json; charset=utf-8".toMediaType()))
                    .build()
                httpClient.newCall(req).execute().use { resp ->
                    if (resp.isSuccessful) {
                        JSONObject()
                            .put("status", "success")
                            .put("transport", "Telegram Relay")
                            .put("message", "Dispatched PC command '$cleanAction' via Telegram bridge.")
                    } else {
                        JSONObject().put("status", "error").put("message", "Telegram relay HTTP ${resp.code}")
                    }
                }
            } catch (e: Exception) {
                JSONObject().put("status", "error").put("message", "Telegram relay error: ${e.message}")
            }
        }

        JSONObject()
            .put("status", "error")
            .put(
                "message",
                "PC Bridge is not configured yet. Open Settings -> MCP & PC Bridge (or tell JARVIS 'connect PC at 192.168.x.x:8765') and run pc_companion/jarvis_pc_server.py on your computer."
            )
    }

    private fun normalizeBridgeUrl(raw: String): String {
        val clean = raw.trim()
        if (clean.isEmpty()) return ""
        return if (clean.startsWith("http://") || clean.startsWith("https://")) clean else "http://$clean"
    }
}
