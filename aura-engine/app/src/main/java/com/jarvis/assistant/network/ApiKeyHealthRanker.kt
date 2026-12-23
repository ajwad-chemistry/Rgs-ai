package com.jarvis.assistant.network

import com.jarvis.assistant.data.preferences.AppPreferences
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.TimeUnit

/**
 * Upgrade #65: 47-Slot Multi-Provider API Key Health Scanner & Fastest-Brain Auto-Ranker.
 *
 * Concurrently pings all configured API keys across Gemini (5 slots) + Groq, OpenRouter,
 * OmniRouter, Cerebras, SambaNova, Mistral, DeepSeek, OpenAI, Claude, NVIDIA NIM & Cohere:
 *  - Measures exact live response latency (`ms`)
 *  - Puts `401 / 403 / 429` exhausted or invalid slots on automatic router cooldown
 *  - Optionally re-orders healthy keys inside each provider so the fastest key becomes Slot #1!
 */
object ApiKeyHealthRanker {
    private val probeClient = OkHttpClient.Builder()
        .connectTimeout(7, TimeUnit.SECONDS)
        .readTimeout(9, TimeUnit.SECONDS)
        .build()

    private data class SlotProbeResult(
        val providerId: String,
        val displayName: String,
        val prefKeyId: String,
        val slotIndex: Int,
        val apiKey: String,
        val healthy: Boolean,
        val httpCode: Int,
        val latencyMs: Long,
        val note: String
    )

    suspend fun handleCommand(
        action: String,
        autoPromoteFastest: Boolean,
        prefs: AppPreferences
    ): JSONObject = withContext(Dispatchers.IO) {
        val act = action.trim().lowercase(Locale.ROOT)
        if (act == "summary_only") {
            return@withContext JSONObject().apply {
                put("status", "success")
                put("configured_providers", MultiProviderAiRouter.countConfiguredProviders(prefs))
                put("total_saved_keys", MultiProviderAiRouter.countTotalSavedKeys(prefs))
            }
        }

        val jobsInput = ArrayList<Triple<MultiProviderAiRouter.ProviderSpec, Int, String>>()
        val seenPrefSlot = HashSet<String>()
        for (spec in MultiProviderAiRouter.PROVIDERS) {
            val keys = prefs.getProviderKeys(spec.prefKeyId)
            for ((slotIdx, key) in keys) {
                val uniq = "${spec.prefKeyId}#$slotIdx"
                if (seenPrefSlot.add(uniq)) {
                    jobsInput.add(Triple(spec, slotIdx, key))
                }
            }
        }

        if (jobsInput.isEmpty()) {
            return@withContext JSONObject().put("status", "info")
                .put("message", "No API keys saved yet in the 47-slot vault.")
        }

        val probeResults = coroutineScope {
            jobsInput.map { (spec, slotIdx, key) ->
                async { probeSingleSlot(spec, slotIdx, key, prefs) }
            }.awaitAll()
        }

        var healthyCount = 0
        var rateLimitedCount = 0
        var invalidCount = 0

        for (r in probeResults) {
            if (r.healthy) {
                healthyCount++
            } else if (r.httpCode == 429) {
                rateLimitedCount++
                MultiProviderAiRouter.markProviderSlotCooldown(r.prefKeyId, r.slotIndex, 120_000L)
            } else {
                invalidCount++
                MultiProviderAiRouter.markProviderSlotCooldown(r.prefKeyId, r.slotIndex, 300_000L)
            }
        }

        // Auto-promote lowest-latency healthy key to Slot #0 within each provider if requested
        val promotedProviders = JSONArray()
        if (autoPromoteFastest) {
            val byPrefId = probeResults.groupBy { it.prefKeyId }
            for ((prefId, list) in byPrefId) {
                if (list.size < 2) continue
                val sorted = list.sortedWith(
                    compareByDescending<SlotProbeResult> { it.healthy }.thenBy { it.latencyMs }
                )
                if (sorted.first().healthy && sorted.first().slotIndex != 0) {
                    for ((newSlot, item) in sorted.withIndex()) {
                        prefs.setProviderKeySlot(prefId, newSlot, item.apiKey)
                    }
                    promotedProviders.put("$prefId (Slot #${sorted.first().slotIndex + 1} -> Primary #1 @ ${sorted.first().latencyMs}ms)")
                }
            }
        }

        val fastestOverall = probeResults.filter { it.healthy }.minByOrNull { it.latencyMs }
        val details = JSONArray()
        probeResults.sortedWith(compareByDescending<SlotProbeResult> { it.healthy }.thenBy { it.latencyMs })
            .forEach { r ->
                details.put(JSONObject().apply {
                    put("provider", r.displayName)
                    put("slot", r.slotIndex + 1)
                    put("healthy", r.healthy)
                    put("http_code", r.httpCode)
                    put("latency_ms", r.latencyMs)
                    put("status_note", r.note)
                })
            }

        JSONObject().apply {
            put("status", "success")
            put("total_keys_probed", probeResults.size)
            put("healthy_keys", healthyCount)
            put("rate_limited_429_keys", rateLimitedCount)
            put("failed_or_invalid_keys", invalidCount)
            if (fastestOverall != null) {
                put("fastest_brain", "${fastestOverall.displayName} Slot #${fastestOverall.slotIndex + 1} (${fastestOverall.latencyMs}ms)")
            }
            put("promoted_slots", promotedProviders)
            put("slot_diagnostics", details)
        }
    }

    private fun probeSingleSlot(
        spec: MultiProviderAiRouter.ProviderSpec,
        slotIdx: Int,
        apiKey: String,
        prefs: AppPreferences
    ): SlotProbeResult {
        val t0 = System.currentTimeMillis()
        return try {
            val endpoint = spec.resolveEndpoint(prefs)
            val model = spec.models.firstOrNull() ?: "gpt-4o-mini"
            val req = if (spec.isAnthropic) {
                val body = JSONObject().apply {
                    put("model", model)
                    put("max_tokens", 4)
                    put("messages", JSONArray().put(JSONObject().put("role", "user").put("content", "ping")))
                }.toString()
                Request.Builder()
                    .url(endpoint)
                    .addHeader("x-api-key", apiKey)
                    .addHeader("anthropic-version", "2023-06-01")
                    .post(body.toRequestBody("application/json".toMediaType()))
                    .build()
            } else {
                val body = JSONObject().apply {
                    put("model", model)
                    put("max_tokens", 4)
                    put("messages", JSONArray().put(JSONObject().put("role", "user").put("content", "ping")))
                }.toString()
                Request.Builder()
                    .url(endpoint)
                    .addHeader("Authorization", "Bearer $apiKey")
                    .post(body.toRequestBody("application/json".toMediaType()))
                    .build()
            }

            probeClient.newCall(req).execute().use { resp ->
                val ms = (System.currentTimeMillis() - t0).coerceAtLeast(1L)
                val code = resp.code
                val ok = code in 200..299
                val note = when {
                    ok -> "Healthy (${ms}ms)"
                    code == 429 -> "Rate-Limited / Quota Exhausted (429)"
                    code == 401 || code == 403 -> "Invalid or Unauthorized Key ($code)"
                    else -> "HTTP $code"
                }
                SlotProbeResult(spec.id, spec.displayName, spec.prefKeyId, slotIdx, apiKey, ok, code, ms, note)
            }
        } catch (e: Exception) {
            val ms = (System.currentTimeMillis() - t0).coerceAtLeast(1L)
            SlotProbeResult(spec.id, spec.displayName, spec.prefKeyId, slotIdx, apiKey, false, -1, ms, "Timeout/Network: ${e.message?.take(40)}")
        }
    }
}
