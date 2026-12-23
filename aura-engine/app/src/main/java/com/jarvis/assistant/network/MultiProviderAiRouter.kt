package com.jarvis.assistant.network

import android.util.Base64
import android.util.Log
import com.jarvis.assistant.data.preferences.AppPreferences
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * Multi-Provider & Multi-Key Pool AI Failover, Vision, Whisper STT & MCP Router for JARVIS.
 *
 * Supports:
 *  - 5 separate Google Gemini API keys (rotating on both Live WebSocket & REST Vision/Chat)
 *  - 3 separate API keys for EVERY other provider:
 *      Groq, OmniRouter, OpenRouter, Claude (Anthropic), OpenAI, DeepSeek, Mistral,
 *      plus 5 Free-Tier Cloud Providers (Cerebras, SambaNova, GitHub Models, NVIDIA NIM, Cohere)
 *  - Multi-Modal Vision AI Waterfall (`analyzeImageWithFailover`) for Live Camera & PDF/Bill reading
 *  - Multi-Key Groq/OpenAI Whisper Speech-to-Text
 *  - Live MCP (Model Context Protocol) dynamic tool injection & execution
 */
object MultiProviderAiRouter {
    private const val TAG = "MultiProviderRouter"

    data class ProviderSpec(
        val id: String,
        val displayName: String,
        val defaultEndpoint: String,
        val models: List<String>,
        val isAnthropic: Boolean = false,
        val isFreeTierHighlight: Boolean = false,
        val prefKeyId: String = id
    ) {
        fun resolveEndpoint(prefs: AppPreferences): String {
            return if (id == "omnirouter") {
                val ep = prefs.omniRouterEndpoint.trim()
                if (ep.endsWith("/chat/completions")) ep
                else if (ep.endsWith("/v1")) "$ep/chat/completions"
                else ep.ifEmpty { defaultEndpoint }
            } else {
                defaultEndpoint
            }
        }
    }

    data class ToolCallItem(
        val id: String,
        val name: String,
        val args: JSONObject
    )

    data class RouterTurnResult(
        val success: Boolean,
        val providerUsed: String,
        val replyText: String,
        val errorMessage: String? = null
    )

    // Keyed by "$providerId#$slotIndex" so Key #1 exhausting quota immediately lets Key #2 take over!
    private val slotCooldownMap = ConcurrentHashMap<String, Long>()

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(38, TimeUnit.SECONDS)
            .build()
    }

    val PROVIDERS: List<ProviderSpec> = listOf(
        // 1. Groq (Ultra-fast LPU, 3 key slots)
        ProviderSpec(
            id = "groq",
            displayName = "Groq LPU",
            defaultEndpoint = "https://api.groq.com/openai/v1/chat/completions",
            models = listOf("llama-3.3-70b-versatile", "llama-3.1-8b-instant")
        ),
        // 2. OmniRouter (Unified Multi-Model Router, 3 key slots)
        ProviderSpec(
            id = "omnirouter",
            displayName = "OmniRouter",
            defaultEndpoint = "https://api.omnirouter.ai/v1/chat/completions",
            models = listOf("gpt-4o-mini", "llama-3.3-70b-versatile")
        ),
        // 3. Cerebras Cloud (FREE Provider #1 — 1M free tokens/day, 3 key slots)
        ProviderSpec(
            id = "cerebras",
            displayName = "Cerebras Cloud (Free)",
            defaultEndpoint = "https://api.cerebras.ai/v1/chat/completions",
            models = listOf("llama-3.3-70b", "llama3.1-8b"),
            isFreeTierHighlight = true
        ),
        // 4. SambaNova Cloud (FREE Provider #2 — 3 key slots)
        ProviderSpec(
            id = "sambanova",
            displayName = "SambaNova Cloud (Free)",
            defaultEndpoint = "https://api.sambanova.ai/v1/chat/completions",
            models = listOf("Meta-Llama-3.3-70B-Instruct", "DeepSeek-V3-0324"),
            isFreeTierHighlight = true
        ),
        // 5. OpenRouter (Free :free models + 300+ models, 3 key slots)
        ProviderSpec(
            id = "openrouter",
            displayName = "OpenRouter",
            defaultEndpoint = "https://openrouter.ai/api/v1/chat/completions",
            models = listOf(
                "deepseek/deepseek-chat-v3-0324:free",
                "meta-llama/llama-3.3-70b-instruct:free",
                "openai/gpt-4o-mini"
            )
        ),
        // 6. GitHub Models (FREE Provider #3 — 3 token slots)
        ProviderSpec(
            id = "github_models",
            displayName = "GitHub Models (Free)",
            defaultEndpoint = "https://models.github.ai/inference/chat/completions",
            models = listOf("openai/gpt-4o-mini", "meta/Llama-3.3-70B-Instruct"),
            isFreeTierHighlight = true
        ),
        // 7. OpenAI API (3 key slots)
        ProviderSpec(
            id = "openai",
            displayName = "OpenAI",
            defaultEndpoint = "https://api.openai.com/v1/chat/completions",
            models = listOf("gpt-4o-mini", "gpt-4o")
        ),
        // 8. Anthropic Claude API (3 key slots)
        ProviderSpec(
            id = "claude",
            displayName = "Claude (Anthropic)",
            defaultEndpoint = "https://api.anthropic.com/v1/messages",
            models = listOf("claude-sonnet-4-20250514", "claude-3-5-haiku-latest"),
            isAnthropic = true
        ),
        // 9. DeepSeek API (3 key slots)
        ProviderSpec(
            id = "deepseek",
            displayName = "DeepSeek",
            defaultEndpoint = "https://api.deepseek.com/chat/completions",
            models = listOf("deepseek-chat")
        ),
        // 10. Mistral API (3 key slots)
        ProviderSpec(
            id = "mistral",
            displayName = "Mistral AI",
            defaultEndpoint = "https://api.mistral.ai/v1/chat/completions",
            models = listOf("mistral-small-latest", "ministral-8b-latest")
        ),
        // 11. NVIDIA NIM (FREE Provider #4 — 3 key slots)
        ProviderSpec(
            id = "nvidia_nim",
            displayName = "NVIDIA NIM (Free)",
            defaultEndpoint = "https://integrate.api.nvidia.com/v1/chat/completions",
            models = listOf("meta/llama-3.3-70b-instruct"),
            isFreeTierHighlight = true
        ),
        // 12. Cohere Trial API (FREE Provider #5 — 3 key slots)
        ProviderSpec(
            id = "cohere",
            displayName = "Cohere (Free)",
            defaultEndpoint = "https://api.cohere.com/compatibility/v1/chat/completions",
            models = listOf("command-a-03-2025", "command-r-plus-08-2024"),
            isFreeTierHighlight = true
        ),
        // 13. Gemini REST OpenAI-Compat (Rotates across all 5 saved Gemini keys!)
        ProviderSpec(
            id = "gemini_rest",
            displayName = "Gemini REST Pool",
            defaultEndpoint = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
            models = listOf("gemini-2.5-flash", "gemini-2.0-flash"),
            prefKeyId = "gemini"
        )
    )

    private fun slotKey(providerKeyId: String, slotIdx: Int): String = "$providerKeyId#$slotIdx"

    fun markProviderSlotCooldown(providerKeyId: String, slotIdx: Int, durationMs: Long = 90_000L) {
        slotCooldownMap[slotKey(providerKeyId, slotIdx)] = System.currentTimeMillis() + durationMs
    }

    fun isSlotHealthy(providerKeyId: String, slotIdx: Int, now: Long = System.currentTimeMillis()): Boolean {
        return now >= (slotCooldownMap[slotKey(providerKeyId, slotIdx)] ?: 0L)
    }

    /**
     * Picks the first healthy (non-quota-exhausted) Gemini API key across all 5 Gemini slots
     * for [GeminiLiveWebSocket]! Returns `(slotIndex, apiKey)` or null if none healthy/configured.
     */
    fun pickHealthyGeminiLiveKey(prefs: AppPreferences): Pair<Int, String>? {
        val now = System.currentTimeMillis()
        return prefs.getProviderKeys("gemini").firstOrNull { (slot, _) ->
            isSlotHealthy("gemini", slot, now)
        }
    }

    private val baseOpenAiToolsJson: JSONArray by lazy {
        val rawDecls = GeminiLiveWebSocket.createSharedFunctionDeclarations()
        JSONArray().apply {
            for (i in 0 until rawDecls.length()) {
                val fn = rawDecls.getJSONObject(i)
                put(JSONObject().apply {
                    put("type", "function")
                    put("function", JSONObject().apply {
                        put("name", fn.optString("name"))
                        put("description", fn.optString("description"))
                        put("parameters", lowercaseSchemaTypes(fn.optJSONObject("parameters") ?: JSONObject()))
                    })
                })
            }
        }
    }

    private val baseAnthropicToolsJson: JSONArray by lazy {
        val rawDecls = GeminiLiveWebSocket.createSharedFunctionDeclarations()
        JSONArray().apply {
            for (i in 0 until rawDecls.length()) {
                val fn = rawDecls.getJSONObject(i)
                put(JSONObject().apply {
                    put("name", fn.optString("name"))
                    put("description", fn.optString("description"))
                    put("input_schema", lowercaseSchemaTypes(fn.optJSONObject("parameters") ?: JSONObject()))
                })
            }
        }
    }

    private fun buildCombinedOpenAiTools(prefs: AppPreferences): JSONArray {
        val dynamicMcp = McpClientManager.buildDynamicOpenAiTools(prefs)
        if (dynamicMcp.isEmpty()) return baseOpenAiToolsJson
        val combined = JSONArray()
        for (i in 0 until baseOpenAiToolsJson.length()) {
            combined.put(baseOpenAiToolsJson.getJSONObject(i))
        }
        for (mcpTool in dynamicMcp) {
            combined.put(mcpTool)
        }
        return combined
    }

    fun hasAnyFallbackProvider(prefs: AppPreferences): Boolean {
        return PROVIDERS.any { it.id != "gemini_rest" && prefs.getProviderKeys(it.prefKeyId).isNotEmpty() }
    }

    fun hasAnyProviderAtAll(prefs: AppPreferences): Boolean {
        return PROVIDERS.any { prefs.getProviderKeys(it.prefKeyId).isNotEmpty() }
    }

    fun countConfiguredProviders(prefs: AppPreferences): Int {
        var providerCount = PROVIDERS.count { prefs.getProviderKeys(it.prefKeyId).isNotEmpty() }
        if (prefs.getProviderKeys("elevenlabs").isNotEmpty()) providerCount++
        return providerCount
    }

    fun countTotalSavedKeys(prefs: AppPreferences): Int {
        val visitedKeyGroups = HashSet<String>()
        var total = 0
        for (p in PROVIDERS) {
            if (visitedKeyGroups.add(p.prefKeyId)) {
                total += prefs.getProviderKeys(p.prefKeyId).size
            }
        }
        total += prefs.getProviderKeys("elevenlabs").size
        total += prefs.getProviderKeys("tavily").size
        return total
    }

    fun orderedActiveProviders(prefs: AppPreferences): List<ProviderSpec> {
        val now = System.currentTimeMillis()
        val preferred = prefs.preferredProviderMode.trim().lowercase(Locale.ROOT)
        val configured = PROVIDERS.filter { prefs.getProviderKeys(it.prefKeyId).isNotEmpty() }
        if (configured.isEmpty()) return emptyList()

        return configured.sortedWith(
            compareBy(
                { spec ->
                    // Providers with at least one healthy (non-cooldown) key slot come first
                    val hasHealthyKey = prefs.getProviderKeys(spec.prefKeyId).any { (slot, _) ->
                        isSlotHealthy(spec.prefKeyId, slot, now)
                    }
                    !hasHealthyKey
                },
                { spec -> if (spec.id == preferred) 0 else 1 }
            )
        )
    }

    /**
     * Executes a full conversational turn with automatic Multi-Provider AND Multi-Key-Slot failover,
     * plus up to [maxToolRounds] sequential native Android & MCP tool executions.
     */
    suspend fun executeTurnWithFailover(
        userText: String,
        systemPrompt: String,
        recentHistory: List<Pair<String, String>>,
        prefs: AppPreferences,
        toolExecutor: suspend (name: String, args: JSONObject) -> JSONObject,
        maxToolRounds: Int = 6
    ): RouterTurnResult = withContext(Dispatchers.IO) {
        val candidates = orderedActiveProviders(prefs)
        if (candidates.isEmpty()) {
            return@withContext RouterTurnResult(
                success = false,
                providerUsed = "none",
                replyText = "",
                errorMessage = "No AI API keys configured. Open Settings -> API Connection to add keys."
            )
        }

        val wrappedExecutor: suspend (String, JSONObject) -> JSONObject = { fnName, fnArgs ->
            val mcpTarget = McpClientManager.parseDynamicMcpFunctionName(fnName, prefs)
            if (mcpTarget != null) {
                McpClientManager.executeMcpTool(prefs, mcpTarget.first, mcpTarget.second, fnArgs)
            } else {
                toolExecutor(fnName, fnArgs)
            }
        }

        val combinedOpenAiTools = buildCombinedOpenAiTools(prefs)
        var lastError = "All configured API keys failed."

        for (provider in candidates) {
            val now = System.currentTimeMillis()
            val savedSlots = prefs.getProviderKeys(provider.prefKeyId)
            // Try healthy slots first, then expired/cooldown slots as last resort
            val orderedSlots = savedSlots.sortedBy { (slotIdx, _) ->
                if (isSlotHealthy(provider.prefKeyId, slotIdx, now)) 0 else 1
            }

            for ((slotIdx, apiKey) in orderedSlots) {
                for (modelName in provider.models) {
                    try {
                        val outcome = if (provider.isAnthropic) {
                            runAnthropicConversation(
                                provider = provider,
                                model = modelName,
                                apiKey = apiKey,
                                userText = userText,
                                systemPrompt = systemPrompt,
                                recentHistory = recentHistory,
                                toolExecutor = wrappedExecutor,
                                maxToolRounds = maxToolRounds
                            )
                        } else {
                            runOpenAiCompatibleConversation(
                                provider = provider,
                                endpointUrl = provider.resolveEndpoint(prefs),
                                model = modelName,
                                apiKey = apiKey,
                                toolsJson = combinedOpenAiTools,
                                userText = userText,
                                systemPrompt = systemPrompt,
                                recentHistory = recentHistory,
                                toolExecutor = wrappedExecutor,
                                maxToolRounds = maxToolRounds
                            )
                        }
                        if (outcome != null && outcome.isNotBlank()) {
                            slotCooldownMap.remove(slotKey(provider.prefKeyId, slotIdx))
                            Log.i(TAG, "Turn succeeded via ${provider.displayName} Key #${slotIdx + 1} ($modelName)")
                            return@withContext RouterTurnResult(
                                success = true,
                                providerUsed = "${provider.displayName} #${slotIdx + 1}",
                                replyText = outcome.trim()
                            )
                        }
                    } catch (e: ProviderHttpException) {
                        lastError = "${provider.displayName} #${slotIdx + 1}: HTTP ${e.code} (${e.message})"
                        Log.w(TAG, "${provider.id} Key #${slotIdx + 1} ($modelName) HTTP ${e.code}: ${e.message}")
                        if (e.code == 401 || e.code == 402 || e.code == 403 || e.code == 429 || e.code >= 500) {
                            markProviderSlotCooldown(provider.prefKeyId, slotIdx, 75_000L)
                            // Jump immediately to the NEXT saved key slot (#2, #3, #4, #5) unless OpenRouter free model switched
                            if (provider.id != "openrouter" || e.code == 401 || e.code == 402) break
                        }
                    } catch (e: Exception) {
                        lastError = "${provider.displayName} #${slotIdx + 1}: ${e.message}"
                        Log.w(TAG, "${provider.id} Key #${slotIdx + 1} ($modelName) error: ${e.message}")
                        break
                    }
                }
            }
        }

        RouterTurnResult(
            success = false,
            providerUsed = "none",
            replyText = "",
            errorMessage = lastError
        )
    }

    /**
     * Multi-Modal Vision AI Waterfall for Live Camera Vision & PDF / Bill / Screenshot Analysis!
     * Automatically rotates across:
     *  1. Gemini Vision (5 keys) -> 2. Groq Llama-4 Scout Vision (3 keys) ->
     *  3. OpenRouter Vision (3 keys) -> 4. OpenAI GPT-4o-mini (3 keys) ->
     *  5. Claude Sonnet Vision (3 keys) -> 6. OmniRouter (3 keys) -> 7. GitHub Models (3 keys).
     */
    suspend fun analyzeVisionImage(
        jpegBytes: ByteArray,
        prompt: String,
        prefs: AppPreferences
    ): RouterTurnResult = analyzeImageWithFailover(listOf(jpegBytes), prompt, prefs)

    suspend fun simpleTextCompletion(
        systemPrompt: String,
        userPrompt: String,
        prefs: AppPreferences
    ): RouterTurnResult = executeTurnWithFailover(
        userText = userPrompt,
        systemPrompt = systemPrompt,
        recentHistory = emptyList(),
        prefs = prefs,
        toolExecutor = { _, _ -> JSONObject().put("status", "noop") },
        maxToolRounds = 0
    )

    suspend fun analyzeImageWithFailover(
        jpegBytesList: List<ByteArray>,
        prompt: String,
        prefs: AppPreferences
    ): RouterTurnResult = withContext(Dispatchers.IO) {
        if (jpegBytesList.isEmpty()) {
            return@withContext RouterTurnResult(false, "none", "", "No image data captured.")
        }
        val b64Images = jpegBytesList.take(4).map { Base64.encodeToString(it, Base64.NO_WRAP) }
        var lastErr = "No Vision-capable API key configured (add Gemini, Groq, OpenRouter, OpenAI, Claude, or GitHub Models key)."

        // 1. Try Gemini Native REST Vision across all 5 Gemini keys
        for ((slotIdx, gKey) in prefs.getProviderKeys("gemini")) {
            try {
                val url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=$gKey"
                val parts = JSONArray().apply {
                    put(JSONObject().put("text", prompt))
                    for (b64 in b64Images) {
                        put(JSONObject().put("inline_data", JSONObject().put("mime_type", "image/jpeg").put("data", b64)))
                    }
                }
                val body = JSONObject().put("contents", JSONArray().put(JSONObject().put("parts", parts))).toString()
                val req = Request.Builder()
                    .url(url)
                    .header("Content-Type", "application/json")
                    .post(body.toRequestBody("application/json; charset=utf-8".toMediaType()))
                    .build()
                httpClient.newCall(req).execute().use { resp ->
                    val raw = resp.body?.string().orEmpty()
                    if (resp.isSuccessful) {
                        val txt = JSONObject(raw)
                            .optJSONArray("candidates")?.optJSONObject(0)
                            ?.optJSONObject("content")?.optJSONArray("parts")
                            ?.let { arr ->
                                buildString {
                                    for (i in 0 until arr.length()) {
                                        val part = arr.optJSONObject(i) ?: continue
                                        if (!part.optBoolean("thought", false)) {
                                            append(part.optString("text", ""))
                                        }
                                    }
                                }
                            }.orEmpty().trim()
                        if (txt.isNotEmpty()) {
                            return@withContext RouterTurnResult(true, "Gemini Vision #${slotIdx + 1}", stripReasoningTags(txt))
                        }
                    } else {
                        lastErr = "Gemini #${slotIdx + 1} HTTP ${resp.code}"
                        if (resp.code == 429 || resp.code == 401 || resp.code == 403) {
                            markProviderSlotCooldown("gemini", slotIdx, 75_000L)
                        }
                    }
                }
            } catch (e: Exception) {
                lastErr = "Gemini #${slotIdx + 1}: ${e.message}"
            }
        }

        // 2. OpenAI-Compatible Vision Providers (Groq Llama-4 Vision, OpenRouter, OpenAI, OmniRouter, GitHub Models)
        data class VisionTarget(val prefId: String, val label: String, val endpoint: String, val model: String)
        val visionTargets = listOf(
            VisionTarget("groq", "Groq Vision", "https://api.groq.com/openai/v1/chat/completions", "meta-llama/llama-4-scout-17b-16e-instruct"),
            VisionTarget("openrouter", "OpenRouter Vision", "https://openrouter.ai/api/v1/chat/completions", "google/gemini-2.0-flash-exp:free"),
            VisionTarget("openrouter", "OpenRouter Qwen-VL", "https://openrouter.ai/api/v1/chat/completions", "qwen/qwen2.5-vl-32b-instruct:free"),
            VisionTarget("openai", "OpenAI Vision", "https://api.openai.com/v1/chat/completions", "gpt-4o-mini"),
            VisionTarget("omnirouter", "OmniRouter Vision", PROVIDERS.first { it.id == "omnirouter" }.resolveEndpoint(prefs), "gpt-4o-mini"),
            VisionTarget("github_models", "GitHub Models Vision", "https://models.github.ai/inference/chat/completions", "openai/gpt-4o-mini")
        )

        for (vt in visionTargets) {
            for ((slotIdx, key) in prefs.getProviderKeys(vt.prefId)) {
                try {
                    val contentParts = JSONArray().apply {
                        put(JSONObject().put("type", "text").put("text", prompt))
                        for (b64 in b64Images) {
                            put(
                                JSONObject().put("type", "image_url").put(
                                    "image_url",
                                    JSONObject().put("url", "data:image/jpeg;base64,$b64")
                                )
                            )
                        }
                    }
                    val reqJson = JSONObject().apply {
                        put("model", vt.model)
                        put("messages", JSONArray().put(JSONObject().put("role", "user").put("content", contentParts)))
                        put("max_tokens", 900)
                    }
                    val builder = Request.Builder()
                        .url(vt.endpoint)
                        .header("Content-Type", "application/json")
                        .header("Authorization", "Bearer ${key.trim()}")
                    if (vt.prefId == "openrouter") {
                        builder.header("HTTP-Referer", "https://jarvis.assistant.local")
                        builder.header("X-Title", "JARVIS Android Assistant")
                    }
                    builder.post(reqJson.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
                    httpClient.newCall(builder.build()).execute().use { resp ->
                        val raw = resp.body?.string().orEmpty()
                        if (resp.isSuccessful) {
                            val msg = JSONObject(raw).optJSONArray("choices")?.optJSONObject(0)?.optJSONObject("message")
                            val txt = if (msg == null || msg.isNull("content")) "" else msg.optString("content", "").trim()
                            if (txt.isNotEmpty()) {
                                return@withContext RouterTurnResult(true, "${vt.label} #${slotIdx + 1}", stripReasoningTags(txt))
                            }
                        } else {
                            lastErr = "${vt.label} #${slotIdx + 1}: HTTP ${resp.code}"
                        }
                    }
                } catch (e: Exception) {
                    lastErr = "${vt.label} #${slotIdx + 1}: ${e.message}"
                }
            }
        }

        // 3. Claude Vision across all 3 Anthropic keys
        for ((slotIdx, cKey) in prefs.getProviderKeys("claude")) {
            try {
                val contentBlocks = JSONArray().apply {
                    for (b64 in b64Images) {
                        put(
                            JSONObject().apply {
                                put("type", "image")
                                put(
                                    "source",
                                    JSONObject()
                                        .put("type", "base64")
                                        .put("media_type", "image/jpeg")
                                        .put("data", b64)
                                )
                            }
                        )
                    }
                    put(JSONObject().put("type", "text").put("text", prompt))
                }
                val reqJson = JSONObject().apply {
                    put("model", "claude-sonnet-4-20250514")
                    put("max_tokens", 900)
                    put("messages", JSONArray().put(JSONObject().put("role", "user").put("content", contentBlocks)))
                }
                val req = Request.Builder()
                    .url("https://api.anthropic.com/v1/messages")
                    .header("Content-Type", "application/json")
                    .header("x-api-key", cKey.trim())
                    .header("anthropic-version", "2023-06-01")
                    .post(reqJson.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
                    .build()
                httpClient.newCall(req).execute().use { resp ->
                    val raw = resp.body?.string().orEmpty()
                    if (resp.isSuccessful) {
                        val contentArr = JSONObject(raw).optJSONArray("content")
                        val txt = contentArr?.optJSONObject(0)?.optString("text", "").orEmpty().trim()
                        if (txt.isNotEmpty()) {
                            return@withContext RouterTurnResult(true, "Claude Vision #${slotIdx + 1}", txt)
                        }
                    } else {
                        lastErr = "Claude Vision #${slotIdx + 1}: HTTP ${resp.code}"
                    }
                }
            } catch (e: Exception) {
                lastErr = "Claude Vision #${slotIdx + 1}: ${e.message}"
            }
        }

        RouterTurnResult(false, "none", "", lastErr)
    }

    /**
     * Fast Cloud Speech-to-Text rotating across all 3 Groq Whisper keys -> all 3 OpenAI Whisper keys!
     */
    suspend fun transcribePcm16k(pcmBytes: ByteArray, prefs: AppPreferences): String? = withContext(Dispatchers.IO) {
        if (pcmBytes.size < 3200) return@withContext null
        val wavBytes = wrapPcm16kMonoAsWav(pcmBytes)

        // 1. Rotate across all 3 Groq Whisper keys
        for ((slotIdx, gKey) in prefs.getProviderKeys("groq")) {
            val out = transcribeViaWhisperEndpoint(
                endpoint = "https://api.groq.com/openai/v1/audio/transcriptions",
                apiKey = gKey,
                model = "whisper-large-v3-turbo",
                wavBytes = wavBytes,
                providerKeyId = "groq",
                slotIdx = slotIdx
            )
            if (!out.isNullOrBlank()) return@withContext out
        }

        // 2. Rotate across all 3 OpenAI Whisper keys
        for ((slotIdx, oKey) in prefs.getProviderKeys("openai")) {
            val out = transcribeViaWhisperEndpoint(
                endpoint = "https://api.openai.com/v1/audio/transcriptions",
                apiKey = oKey,
                model = "whisper-1",
                wavBytes = wavBytes,
                providerKeyId = "openai",
                slotIdx = slotIdx
            )
            if (!out.isNullOrBlank()) return@withContext out
        }

        null
    }

    private fun transcribeViaWhisperEndpoint(
        endpoint: String,
        apiKey: String,
        model: String,
        wavBytes: ByteArray,
        providerKeyId: String,
        slotIdx: Int
    ): String? {
        return try {
            val body = MultipartBody.Builder()
                .setType(MultipartBody.FORM)
                .addFormDataPart("model", model)
                .addFormDataPart(
                    "file",
                    "utterance.wav",
                    wavBytes.toRequestBody("audio/wav".toMediaType())
                )
                .build()
            val req = Request.Builder()
                .url(endpoint)
                .header("Authorization", "Bearer ${apiKey.trim()}")
                .post(body)
                .build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    if (resp.code == 429 || resp.code == 401) {
                        markProviderSlotCooldown(providerKeyId, slotIdx, 60_000L)
                    }
                    return null
                }
                val json = JSONObject(resp.body?.string().orEmpty())
                json.optString("text", "").trim()
            }
        } catch (e: Exception) {
            Log.w(TAG, "Whisper STT failed on $providerKeyId #${slotIdx + 1}: ${e.message}")
            null
        }
    }

    private suspend fun runOpenAiCompatibleConversation(
        provider: ProviderSpec,
        endpointUrl: String,
        model: String,
        apiKey: String,
        toolsJson: JSONArray,
        userText: String,
        systemPrompt: String,
        recentHistory: List<Pair<String, String>>,
        toolExecutor: suspend (String, JSONObject) -> JSONObject,
        maxToolRounds: Int
    ): String? {
        val messages = JSONArray().apply {
            put(JSONObject().put("role", "system").put("content", systemPrompt.take(14_000)))
            for ((u, a) in recentHistory.takeLast(6)) {
                if (u.isNotBlank()) put(JSONObject().put("role", "user").put("content", u))
                if (a.isNotBlank()) put(JSONObject().put("role", "assistant").put("content", a))
            }
            put(JSONObject().put("role", "user").put("content", userText))
        }

        var includeTools = true
        for (round in 0 until maxToolRounds) {
            val reqJson = JSONObject().apply {
                put("model", model)
                put("messages", messages)
                put("temperature", 0.5)
                if (includeTools) {
                    put("tools", toolsJson)
                    put("tool_choice", "auto")
                }
            }

            val respStr = try {
                postJson(provider, endpointUrl, apiKey, reqJson.toString())
            } catch (e: ProviderHttpException) {
                if (e.code == 400 && includeTools && round == 0) {
                    includeTools = false
                    val plainReq = JSONObject().apply {
                        put("model", model)
                        put("messages", messages)
                        put("temperature", 0.5)
                    }
                    postJson(provider, endpointUrl, apiKey, plainReq.toString())
                } else {
                    throw e
                }
            }

            val root = JSONObject(respStr)
            val choice = root.optJSONArray("choices")?.optJSONObject(0) ?: return null
            val msg = choice.optJSONObject("message") ?: return null
            val toolCalls = msg.optJSONArray("tool_calls")

            if (toolCalls != null && toolCalls.length() > 0) {
                val cleanAssistantMsg = JSONObject().apply {
                    put("role", "assistant")
                    val assistantText = if (msg.isNull("content")) "" else stripReasoningTags(msg.optString("content", ""))
                    put("content", assistantText)
                    put("tool_calls", toolCalls)
                }
                messages.put(cleanAssistantMsg)
                for (i in 0 until toolCalls.length()) {
                    val tc = toolCalls.getJSONObject(i)
                    val callId = tc.optString("id", "call_${round}_$i")
                    val fnObj = tc.optJSONObject("function") ?: JSONObject()
                    val fnName = fnObj.optString("name", "")
                    val rawArgs = fnObj.optString("arguments", "{}")
                    val parsedArgs = try { JSONObject(rawArgs) } catch (_: Exception) { JSONObject() }
                    val toolOut = if (fnName.isNotBlank()) {
                        toolExecutor(fnName, parsedArgs)
                    } else {
                        JSONObject().put("error", "Empty tool name")
                    }
                    messages.put(JSONObject().apply {
                        put("role", "tool")
                        put("tool_call_id", callId)
                        put("content", toolOut.toString())
                    })
                }
                continue
            }

            val content = if (msg.isNull("content")) "" else msg.optString("content", "").trim()
            if (content.isNotEmpty()) return stripReasoningTags(content)
            return "Done, Sir."
        }
        return "Done, Sir."
    }

    private suspend fun runAnthropicConversation(
        provider: ProviderSpec,
        model: String,
        apiKey: String,
        userText: String,
        systemPrompt: String,
        recentHistory: List<Pair<String, String>>,
        toolExecutor: suspend (String, JSONObject) -> JSONObject,
        maxToolRounds: Int
    ): String? {
        val messages = JSONArray().apply {
            for ((u, a) in recentHistory.takeLast(6)) {
                if (u.isNotBlank()) put(JSONObject().put("role", "user").put("content", u))
                if (a.isNotBlank()) put(JSONObject().put("role", "assistant").put("content", a))
            }
            put(JSONObject().put("role", "user").put("content", userText))
        }

        for (round in 0 until maxToolRounds) {
            val reqJson = JSONObject().apply {
                put("model", model)
                put("max_tokens", 1024)
                put("system", systemPrompt.take(14_000))
                put("messages", messages)
                put("tools", baseAnthropicToolsJson)
            }

            val respStr = postJson(provider, provider.defaultEndpoint, apiKey, reqJson.toString())
            val root = JSONObject(respStr)
            val contentArr = root.optJSONArray("content") ?: return null

            val toolUses = mutableListOf<ToolCallItem>()
            val textParts = StringBuilder()

            for (i in 0 until contentArr.length()) {
                val block = contentArr.getJSONObject(i)
                when (block.optString("type")) {
                    "text" -> {
                        val t = block.optString("text", "")
                        if (t.isNotBlank()) {
                            if (textParts.isNotEmpty()) textParts.append(" ")
                            textParts.append(t.trim())
                        }
                    }
                    "tool_use" -> {
                        toolUses.add(
                            ToolCallItem(
                                id = block.optString("id", "toolu_${round}_$i"),
                                name = block.optString("name", ""),
                                args = block.optJSONObject("input") ?: JSONObject()
                            )
                        )
                    }
                }
            }

            if (toolUses.isNotEmpty()) {
                messages.put(JSONObject().put("role", "assistant").put("content", contentArr))
                val resultsContent = JSONArray()
                for (tu in toolUses) {
                    val out = toolExecutor(tu.name, tu.args)
                    resultsContent.put(JSONObject().apply {
                        put("type", "tool_result")
                        put("tool_use_id", tu.id)
                        put("content", out.toString())
                    })
                }
                messages.put(JSONObject().put("role", "user").put("content", resultsContent))
                continue
            }

            val finalTxt = textParts.toString().trim()
            return if (finalTxt.isNotEmpty()) finalTxt else "Done, Sir."
        }
        return "Done, Sir."
    }

    private fun postJson(provider: ProviderSpec, endpointUrl: String, apiKey: String, jsonBody: String): String {
        val builder = Request.Builder()
            .url(endpointUrl)
            .header("Content-Type", "application/json")

        if (provider.isAnthropic) {
            builder.header("x-api-key", apiKey.trim())
            builder.header("anthropic-version", "2023-06-01")
        } else {
            builder.header("Authorization", "Bearer ${apiKey.trim()}")
            if (provider.id == "openrouter") {
                builder.header("HTTP-Referer", "https://jarvis.assistant.local")
                builder.header("X-Title", "JARVIS Android Assistant")
            }
        }

        builder.post(jsonBody.toRequestBody("application/json; charset=utf-8".toMediaType()))
        httpClient.newCall(builder.build()).execute().use { resp ->
            val respText = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) {
                throw ProviderHttpException(resp.code, respText.take(180))
            }
            return respText
        }
    }

    private fun lowercaseSchemaTypes(schema: JSONObject): JSONObject {
        val copy = JSONObject()
        val keys = schema.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            val v = schema.opt(k)
            when {
                k == "type" && v is String -> copy.put(k, v.lowercase(Locale.ROOT))
                v is JSONObject -> copy.put(k, lowercaseSchemaTypes(v))
                v is JSONArray -> {
                    val arr = JSONArray()
                    for (i in 0 until v.length()) {
                        val el = v.opt(i)
                        if (el is JSONObject) arr.put(lowercaseSchemaTypes(el)) else arr.put(el)
                    }
                    copy.put(k, arr)
                }
                else -> copy.put(k, v)
            }
        }
        return copy
    }

    private fun stripReasoningTags(raw: String): String {
        return raw.replace(Regex("(?is)<think>.*?</think>"), "").trim()
    }

    private fun wrapPcm16kMonoAsWav(pcmData: ByteArray): ByteArray {
        val sampleRate = 16000
        val channels = 1
        val bitsPerSample = 16
        val byteRate = sampleRate * channels * bitsPerSample / 8
        val totalDataLen = pcmData.size + 36

        val header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN).apply {
            put("RIFF".toByteArray(Charsets.US_ASCII))
            putInt(totalDataLen)
            put("WAVE".toByteArray(Charsets.US_ASCII))
            put("fmt ".toByteArray(Charsets.US_ASCII))
            putInt(16)
            putShort(1.toShort())
            putShort(channels.toShort())
            putInt(sampleRate)
            putInt(byteRate)
            putShort((channels * bitsPerSample / 8).toShort())
            putShort(bitsPerSample.toShort())
            put("data".toByteArray(Charsets.US_ASCII))
            putInt(pcmData.size)
        }.array()

        val out = ByteArrayOutputStream(44 + pcmData.size)
        out.write(header)
        out.write(pcmData)
        return out.toByteArray()
    }

    private class ProviderHttpException(val code: Int, message: String) : Exception(message)
}
