package com.jarvis.assistant.data.preferences

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import com.jarvis.assistant.data.model.ChatTurn
import com.jarvis.assistant.data.model.GeminiConstants

class AppPreferences(context: Context) {
    private val prefs: SharedPreferences = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
    private val gson = Gson()

    // API key ab encrypted storage me rehti hai (plain prefs me nahi).
    private val securePrefs: SharedPreferences? = try {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            context,
            "jarvis_secure_prefs",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    } catch (e: Exception) {
        Log.e("AppPreferences", "Secure storage unavailable: ${e.message}")
        null
    }

    init {
        migrateApiKeyToSecureStorage()
        val current = prefs.getString(KEY_MODEL, null)
        if (current == null || current !in GeminiConstants.SUPPORTED_MODELS) {
            prefs.edit().putString(KEY_MODEL, GeminiConstants.DEFAULT_MODEL).apply()
        }
    }

    companion object {
        private const val PREF_NAME = "jarvis_prefs"
        private const val KEY_API_KEY = "key_api_key"
        private const val KEY_MODEL = "key_model"
        private const val KEY_VOICE = "key_voice"
        private const val KEY_PERSONALITY = "key_personality"
        private const val KEY_USER_NAME = "key_user_name"
        private const val KEY_MIC_MUTED = "key_mic_muted"
        private const val KEY_CHAT_HISTORY = "key_chat_history"
        private const val KEY_FAVORITE_SONG = "key_favorite_song"
        private const val KEY_FAVORITE_APP = "key_favorite_app"
        private const val KEY_SONG_COUNTS = "key_song_counts"
        private const val KEY_USER_BIRTHDAY = "key_user_birthday"
        private const val KEY_USER_LOCATION = "key_user_location"
        private const val KEY_USER_AGE = "key_user_age"
        private const val KEY_DAILY_ROUTINE = "key_daily_routine"
        private const val KEY_OWNER_VOICE_ENABLED = "key_owner_voice_enabled"
        private const val KEY_OWNER_VOICE_PROFILE = "key_owner_voice_profile"
        private const val KEY_OWNER_VOICE_SAMPLES = "key_owner_voice_samples"
        private const val KEY_OWNER_VOICE_THRESHOLD = "key_owner_voice_threshold"
        private const val KEY_OWNER_VOICE_SAMPLE_COUNT = "key_owner_voice_sample_count"
        private const val KEY_LANGUAGE = "key_language"
        private const val KEY_SILENT_EXECUTION_MODE = "key_silent_execution_mode"
        private const val KEY_TASK_OVERLAY_ENABLED = "key_task_overlay_enabled"
        private const val KEY_TASK_OVERLAY_AVATAR = "key_task_overlay_avatar"
        private const val KEY_TASK_OVERLAY_MODE = "key_task_overlay_mode"
        private const val KEY_TASK_OVERLAY_EDGE = "key_task_overlay_edge"
        private const val KEY_TASK_OVERLAY_FREE_POSITION = "key_task_overlay_free_position"
        private const val KEY_TASK_OVERLAY_X = "key_task_overlay_x"
        private const val KEY_TASK_OVERLAY_Y = "key_task_overlay_y"
        private const val KEY_APP_THEME = "key_app_theme"
        private const val KEY_CUSTOM_THEME_COLOR = "key_custom_theme_color"
        private const val KEY_ORB_ANIMATION = "key_orb_animation"
        private const val KEY_ORB_SPEED = "key_orb_speed"
        private const val KEY_ORB_GLOW = "key_orb_glow"
        private const val KEY_ORB_SCALE = "key_orb_scale"
        private const val KEY_ORB_HUE = "key_orb_hue"
        private const val KEY_CUSTOM_ENDPOINT = "key_custom_endpoint"

        // Multi-Provider AI & ElevenLabs Encrypted Keys
        private const val KEY_OPENROUTER_API = "key_openrouter_api"
        private const val KEY_GROQ_API = "key_groq_api"
        private const val KEY_CLAUDE_API = "key_claude_api"
        private const val KEY_OPENAI_API = "key_openai_api"
        private const val KEY_DEEPSEEK_API = "key_deepseek_api"
        private const val KEY_MISTRAL_API = "key_mistral_api"
        private const val KEY_ELEVENLABS_API = "key_elevenlabs_api"
        private const val KEY_ELEVENLABS_VOICE_ID = "key_elevenlabs_voice_id"

        // 5 Free-Tier Cloud AI Providers + OmniRouter + Tavily
        private const val KEY_CEREBRAS_API = "key_cerebras_api"
        private const val KEY_SAMBANOVA_API = "key_sambanova_api"
        private const val KEY_GITHUB_MODELS_API = "key_github_models_api"
        private const val KEY_NVIDIA_NIM_API = "key_nvidia_nim_api"
        private const val KEY_COHERE_API = "key_cohere_api"
        private const val KEY_OMNIROUTER_API = "key_omnirouter_api"
        private const val KEY_OMNIROUTER_ENDPOINT = "key_omnirouter_endpoint"
        private const val KEY_TAVILY_API = "key_tavily_api"

        private const val KEY_PREFERRED_PROVIDER_MODE = "key_preferred_provider_mode"

        // Free Edge Neural TTS, Secretary Mode, PC Bridge, Intruder Guard & MCP Servers
        private const val KEY_EDGE_TTS_ENABLED = "key_edge_tts_enabled"
        private const val KEY_EDGE_TTS_VOICE = "key_edge_tts_voice"
        private const val KEY_SECRETARY_ENABLED = "key_secretary_enabled"
        private const val KEY_SECRETARY_STATUS = "key_secretary_status"
        private const val KEY_PC_BRIDGE_URL = "key_pc_bridge_url"
        private const val KEY_PC_BRIDGE_TOKEN = "key_pc_bridge_token"
        private const val KEY_PC_TELEGRAM_BOT_TOKEN = "key_pc_telegram_bot_token"
        private const val KEY_PC_TELEGRAM_CHAT_ID = "key_pc_telegram_chat_id"
        private const val KEY_INTRUDER_GUARD_ARMED = "key_intruder_guard_armed"
        private const val KEY_INTRUDER_SIREN_ENABLED = "key_intruder_siren_enabled"
        private const val KEY_MCP_SERVERS_SECRET = "key_mcp_servers_secret_v1"

        const val GEMINI_KEY_SLOTS = 5
        const val OTHER_PROVIDER_KEY_SLOTS = 3
    }

    var isOwnerVoiceEnabled: Boolean
        get() = prefs.getBoolean(KEY_OWNER_VOICE_ENABLED, false)
        set(value) = prefs.edit().putBoolean(KEY_OWNER_VOICE_ENABLED, value).apply()

    var ownerVoiceThreshold: Float
        get() {
            val stored = prefs.getFloat(KEY_OWNER_VOICE_THRESHOLD, 0.70f)
            // Auto-migrate older builds that saved overly strict 0.50f threshold
            return if (stored < 0.60f) 0.70f else stored
        }
        set(value) = prefs.edit().putFloat(KEY_OWNER_VOICE_THRESHOLD, value).apply()

    var ownerVoiceSampleCount: Int
        get() = prefs.getInt(KEY_OWNER_VOICE_SAMPLE_COUNT, 0)
        set(value) = prefs.edit().putInt(KEY_OWNER_VOICE_SAMPLE_COUNT, value).apply()

    fun hasOwnerVoiceProfile(): Boolean {
        val str = prefs.getString(KEY_OWNER_VOICE_PROFILE, null)
        return !str.isNullOrBlank()
    }

    fun getOwnerVoiceProfile(): FloatArray? {
        val json = prefs.getString(KEY_OWNER_VOICE_PROFILE, null) ?: return null
        return try {
            val arr = org.json.JSONArray(json)
            FloatArray(arr.length()) { i -> arr.getDouble(i).toFloat() }
        } catch (e: Exception) {
            null
        }
    }

    fun getOwnerVoiceSamples(): List<FloatArray> {
        val json = prefs.getString(KEY_OWNER_VOICE_SAMPLES, null) ?: return emptyList()
        return try {
            val root = org.json.JSONArray(json)
            val list = mutableListOf<FloatArray>()
            for (i in 0 until root.length()) {
                val arr = root.getJSONArray(i)
                val vec = FloatArray(arr.length()) { j -> arr.getDouble(j).toFloat() }
                if (vec.isNotEmpty()) list.add(vec)
            }
            list
        } catch (e: Exception) {
            emptyList()
        }
    }

    fun saveOwnerVoiceProfile(masterProfile: FloatArray, sampleVectors: List<FloatArray>) {
        val masterArr = org.json.JSONArray()
        for (v in masterProfile) {
            masterArr.put(v.toDouble())
        }

        val samplesArr = org.json.JSONArray()
        for (vec in sampleVectors) {
            val arr = org.json.JSONArray()
            for (v in vec) {
                arr.put(v.toDouble())
            }
            samplesArr.put(arr)
        }

        prefs.edit()
            .putString(KEY_OWNER_VOICE_PROFILE, masterArr.toString())
            .putString(KEY_OWNER_VOICE_SAMPLES, samplesArr.toString())
            .putInt(KEY_OWNER_VOICE_SAMPLE_COUNT, sampleVectors.size)
            .putBoolean(KEY_OWNER_VOICE_ENABLED, true)
            .apply()
    }

    fun saveOwnerVoiceProfile(profile: FloatArray, sampleCount: Int) {
        val arr = org.json.JSONArray()
        for (v in profile) {
            arr.put(v.toDouble())
        }
        prefs.edit()
            .putString(KEY_OWNER_VOICE_PROFILE, arr.toString())
            .putInt(KEY_OWNER_VOICE_SAMPLE_COUNT, sampleCount)
            .putBoolean(KEY_OWNER_VOICE_ENABLED, true)
            .apply()
    }

    fun clearOwnerVoiceProfile() {
        prefs.edit()
            .remove(KEY_OWNER_VOICE_PROFILE)
            .remove(KEY_OWNER_VOICE_SAMPLES)
            .remove(KEY_OWNER_VOICE_SAMPLE_COUNT)
            .putBoolean(KEY_OWNER_VOICE_ENABLED, false)
            .apply()
    }

    private fun migrateApiKeyToSecureStorage() {
        val secure = securePrefs ?: return
        val legacy = prefs.getString(KEY_API_KEY, null)
        if (!legacy.isNullOrBlank()) {
            if (secure.getString(KEY_API_KEY, "").isNullOrBlank()) {
                secure.edit().putString(KEY_API_KEY, legacy.trim()).apply()
            }
            prefs.edit().remove(KEY_API_KEY).apply()
        }
    }

    private fun readSecret(key: String): String {
        return try {
            (securePrefs ?: prefs).getString(key, "")?.trim() ?: ""
        } catch (e: Exception) {
            Log.w("AppPreferences", "Encrypted read fallback for $key: ${e.message}")
            prefs.getString(key, "")?.trim() ?: ""
        }
    }

    private fun writeSecret(key: String, value: String) {
        val trimmed = value.trim()
        try {
            (securePrefs ?: prefs).edit().putString(key, trimmed).apply()
        } catch (e: Exception) {
            Log.w("AppPreferences", "Encrypted write fallback for $key: ${e.message}")
            prefs.edit().putString(key, trimmed).apply()
        }
    }

    var apiKey: String
        get() = readSecret(KEY_API_KEY)
        set(value) = writeSecret(KEY_API_KEY, value)

    var openRouterApiKey: String
        get() = readSecret(KEY_OPENROUTER_API)
        set(value) = writeSecret(KEY_OPENROUTER_API, value)

    var groqApiKey: String
        get() = readSecret(KEY_GROQ_API)
        set(value) = writeSecret(KEY_GROQ_API, value)

    var claudeApiKey: String
        get() = readSecret(KEY_CLAUDE_API)
        set(value) = writeSecret(KEY_CLAUDE_API, value)

    var openAiApiKey: String
        get() = readSecret(KEY_OPENAI_API)
        set(value) = writeSecret(KEY_OPENAI_API, value)

    var deepSeekApiKey: String
        get() = readSecret(KEY_DEEPSEEK_API)
        set(value) = writeSecret(KEY_DEEPSEEK_API, value)

    var mistralApiKey: String
        get() = readSecret(KEY_MISTRAL_API)
        set(value) = writeSecret(KEY_MISTRAL_API, value)

    var elevenLabsApiKey: String
        get() = readSecret(KEY_ELEVENLABS_API)
        set(value) = writeSecret(KEY_ELEVENLABS_API, value)

    var elevenLabsVoiceId: String
        get() {
            val v = prefs.getString(KEY_ELEVENLABS_VOICE_ID, "")?.trim().orEmpty()
            return v.ifEmpty { "JBFqnCBsd6RMkjVDRZzb" }
        }
        set(value) = prefs.edit().putString(KEY_ELEVENLABS_VOICE_ID, value.trim()).apply()

    // 5 Free API Providers
    var cerebrasApiKey: String
        get() = readSecret(KEY_CEREBRAS_API)
        set(value) = writeSecret(KEY_CEREBRAS_API, value)

    var sambaNovaApiKey: String
        get() = readSecret(KEY_SAMBANOVA_API)
        set(value) = writeSecret(KEY_SAMBANOVA_API, value)

    var githubModelsApiKey: String
        get() = readSecret(KEY_GITHUB_MODELS_API)
        set(value) = writeSecret(KEY_GITHUB_MODELS_API, value)

    var nvidiaNimApiKey: String
        get() = readSecret(KEY_NVIDIA_NIM_API)
        set(value) = writeSecret(KEY_NVIDIA_NIM_API, value)

    var cohereApiKey: String
        get() = readSecret(KEY_COHERE_API)
        set(value) = writeSecret(KEY_COHERE_API, value)

    var omniRouterApiKey: String
        get() = readSecret(KEY_OMNIROUTER_API)
        set(value) = writeSecret(KEY_OMNIROUTER_API, value)

    var omniRouterEndpoint: String
        get() {
            val raw = prefs.getString(KEY_OMNIROUTER_ENDPOINT, "")?.trim().orEmpty()
            return raw.ifEmpty { "https://api.omnirouter.ai/v1/chat/completions" }
        }
        set(value) = prefs.edit().putString(KEY_OMNIROUTER_ENDPOINT, value.trim()).apply()

    var tavilyApiKey: String
        get() = readSecret(KEY_TAVILY_API)
        set(value) = writeSecret(KEY_TAVILY_API, value)

    var preferredProviderMode: String
        get() = prefs.getString(KEY_PREFERRED_PROVIDER_MODE, "auto") ?: "auto"
        set(value) = prefs.edit().putString(KEY_PREFERRED_PROVIDER_MODE, value.trim()).apply()

    // -------------------------------------------------------------------------
    // Multi-Slot Key Vault (5 Separate Gemini Keys + 3 Separate Keys per Provider)
    // -------------------------------------------------------------------------
    fun maxSlotsForProvider(providerId: String): Int {
        return if (providerId == "gemini" || providerId == "gemini_rest") GEMINI_KEY_SLOTS else OTHER_PROVIDER_KEY_SLOTS
    }

    private fun baseStorageKeyForProvider(providerId: String): String {
        return when (providerId) {
            "gemini", "gemini_rest" -> KEY_API_KEY
            "omnirouter" -> KEY_OMNIROUTER_API
            "groq" -> KEY_GROQ_API
            "openrouter" -> KEY_OPENROUTER_API
            "claude" -> KEY_CLAUDE_API
            "openai" -> KEY_OPENAI_API
            "deepseek" -> KEY_DEEPSEEK_API
            "mistral" -> KEY_MISTRAL_API
            "elevenlabs" -> KEY_ELEVENLABS_API
            "cerebras" -> KEY_CEREBRAS_API
            "sambanova" -> KEY_SAMBANOVA_API
            "github_models" -> KEY_GITHUB_MODELS_API
            "nvidia_nim" -> KEY_NVIDIA_NIM_API
            "cohere" -> KEY_COHERE_API
            "tavily" -> KEY_TAVILY_API
            else -> "key_custom_${providerId}"
        }
    }

    private fun slotStorageKey(providerId: String, slotIndex: Int): String {
        val base = baseStorageKeyForProvider(providerId)
        return if (slotIndex <= 0) base else "${base}_slot_${slotIndex + 1}"
    }

    fun getProviderKeySlot(providerId: String, slotIndex: Int): String {
        val maxSlots = maxSlotsForProvider(providerId)
        if (slotIndex !in 0 until maxSlots) return ""
        return readSecret(slotStorageKey(providerId, slotIndex))
    }

    fun setProviderKeySlot(providerId: String, slotIndex: Int, value: String) {
        val maxSlots = maxSlotsForProvider(providerId)
        if (slotIndex !in 0 until maxSlots) return
        writeSecret(slotStorageKey(providerId, slotIndex), value)
    }

    /**
     * Returns all non-blank saved keys for [providerId] as `(slotIndex, apiKey)` pairs in priority order.
     * Deduplicates identical keys while keeping their distinct slot positions.
     */
    fun getProviderKeys(providerId: String): List<Pair<Int, String>> {
        val maxSlots = maxSlotsForProvider(providerId)
        val seen = HashSet<String>()
        val result = ArrayList<Pair<Int, String>>(maxSlots)
        for (slot in 0 until maxSlots) {
            val k = getProviderKeySlot(providerId, slot).trim()
            if (k.isNotEmpty() && seen.add(k)) {
                result.add(slot to k)
            }
        }
        return result
    }

    // Free Microsoft Edge Neural TTS
    var edgeTtsEnabled: Boolean
        get() = prefs.getBoolean(KEY_EDGE_TTS_ENABLED, true)
        set(value) = prefs.edit().putBoolean(KEY_EDGE_TTS_ENABLED, value).apply()

    var edgeTtsVoice: String
        get() = prefs.getString(KEY_EDGE_TTS_VOICE, "auto") ?: "auto"
        set(value) = prefs.edit().putString(KEY_EDGE_TTS_VOICE, value.trim().ifEmpty { "auto" }).apply()

    // WhatsApp / Call Auto-Secretary Mode
    var isSecretaryModeEnabled: Boolean
        get() = prefs.getBoolean(KEY_SECRETARY_ENABLED, false)
        set(value) = prefs.edit().putBoolean(KEY_SECRETARY_ENABLED, value).apply()

    var secretaryCustomStatus: String
        get() = prefs.getString(KEY_SECRETARY_STATUS, "busy right now") ?: "busy right now"
        set(value) = prefs.edit().putString(KEY_SECRETARY_STATUS, value.trim().ifEmpty { "busy right now" }).apply()

    // PC / Laptop Companion Bridge
    var pcBridgeUrl: String
        get() = prefs.getString(KEY_PC_BRIDGE_URL, "")?.trim().orEmpty()
        set(value) = prefs.edit().putString(KEY_PC_BRIDGE_URL, value.trim()).apply()

    var pcBridgeToken: String
        get() = readSecret(KEY_PC_BRIDGE_TOKEN)
        set(value) = writeSecret(KEY_PC_BRIDGE_TOKEN, value)

    var pcTelegramBotToken: String
        get() = readSecret(KEY_PC_TELEGRAM_BOT_TOKEN)
        set(value) = writeSecret(KEY_PC_TELEGRAM_BOT_TOKEN, value)

    var pcTelegramChatId: String
        get() = prefs.getString(KEY_PC_TELEGRAM_CHAT_ID, "")?.trim().orEmpty()
        set(value) = prefs.edit().putString(KEY_PC_TELEGRAM_CHAT_ID, value.trim()).apply()

    // Smart Intruder & Anti-Theft Guard
    var isIntruderGuardArmed: Boolean
        get() = prefs.getBoolean(KEY_INTRUDER_GUARD_ARMED, false)
        set(value) = prefs.edit().putBoolean(KEY_INTRUDER_GUARD_ARMED, value).apply()

    var isIntruderSirenEnabled: Boolean
        get() = prefs.getBoolean(KEY_INTRUDER_SIREN_ENABLED, true)
        set(value) = prefs.edit().putBoolean(KEY_INTRUDER_SIREN_ENABLED, value).apply()

    // MCP (Model Context Protocol) Servers Config (Encrypted because entries may include Bearer tokens)
    var mcpServersJson: String
        get() = readSecret(KEY_MCP_SERVERS_SECRET)
        set(value) = writeSecret(KEY_MCP_SERVERS_SECRET, value)

    var aiModel: String
        get() {
            val stored = prefs.getString(KEY_MODEL, GeminiConstants.DEFAULT_MODEL) ?: GeminiConstants.DEFAULT_MODEL
            if (stored !in GeminiConstants.SUPPORTED_MODELS) {
                prefs.edit().putString(KEY_MODEL, GeminiConstants.DEFAULT_MODEL).apply()
                return GeminiConstants.DEFAULT_MODEL
            }
            return stored
        }
        set(value) {
            val toSave = if (value in GeminiConstants.SUPPORTED_MODELS) value else GeminiConstants.DEFAULT_MODEL
            prefs.edit().putString(KEY_MODEL, toSave).apply()
        }

    var language: String
        get() {
            val stored = prefs.getString(KEY_LANGUAGE, GeminiConstants.DEFAULT_LANGUAGE) ?: GeminiConstants.DEFAULT_LANGUAGE
            return if (stored.contains("Auto", ignoreCase = true)) "Auto" else stored
        }
        set(value) {
            val clean = if (value.contains("Auto", ignoreCase = true)) "Auto" else value.trim()
            prefs.edit().putString(KEY_LANGUAGE, clean).apply()
        }

    var voice: String
        get() = prefs.getString(KEY_VOICE, GeminiConstants.DEFAULT_VOICE) ?: GeminiConstants.DEFAULT_VOICE
        set(value) = prefs.edit().putString(KEY_VOICE, value).apply()

    var personality: String
        get() = prefs.getString(KEY_PERSONALITY, GeminiConstants.PERSONALITY_ASSISTANT) ?: GeminiConstants.PERSONALITY_ASSISTANT
        set(value) = prefs.edit().putString(KEY_PERSONALITY, value).apply()

    var userName: String
        get() {
            val name = prefs.getString(KEY_USER_NAME, "") ?: ""
            return if (name.isBlank() || name == "Salaam") "TechGPT X" else name
        }
        set(value) {
            prefs.edit().putString(KEY_USER_NAME, value.trim()).commit()
        }

    var appTheme: String
        get() {
            val stored = prefs.getString(KEY_APP_THEME, "sunset") ?: "sunset"
            return when (stored) {
                "light", "pearl_white" -> "light"
                "dark", "midnight_onyx", "cyberpunk_neon", "emerald_obsidian" -> "dark"
                "red" -> "red"
                "sunset", "rose_gold" -> "sunset"
                "custom" -> "custom"
                else -> "light"
            }
        }
        set(value) = prefs.edit().putString(KEY_APP_THEME, value).apply()

    var customThemeColor: String
        get() = prefs.getString(KEY_CUSTOM_THEME_COLOR, "#FFFFFF") ?: "#FFFFFF"
        set(value) = prefs.edit().putString(KEY_CUSTOM_THEME_COLOR, value.trim()).apply()

    var orbAnimation: String
        get() {
            val valid = listOf("holographic_plasma", "cosmic_pulsar", "quantum_core", "cyber_ring", "siri_glow")
            val stored = prefs.getString(KEY_ORB_ANIMATION, "holographic_plasma") ?: "holographic_plasma"
            return if (stored in valid) stored else "holographic_plasma"
        }
        set(value) = prefs.edit().putString(KEY_ORB_ANIMATION, value).apply()

    var orbSpeed: Float
        get() = prefs.getFloat(KEY_ORB_SPEED, 1.0f)
        set(value) = prefs.edit().putFloat(KEY_ORB_SPEED, value).apply()

    var orbGlow: Float
        get() = prefs.getFloat(KEY_ORB_GLOW, 1.0f)
        set(value) = prefs.edit().putFloat(KEY_ORB_GLOW, value).apply()

    var orbScale: Float
        get() = prefs.getFloat(KEY_ORB_SCALE, 1.0f)
        set(value) = prefs.edit().putFloat(KEY_ORB_SCALE, value).apply()

    var orbHue: Float
        get() = prefs.getFloat(KEY_ORB_HUE, -1f)
        set(value) = prefs.edit().putFloat(KEY_ORB_HUE, value).apply()

    var customEndpoint: String
        get() = prefs.getString(KEY_CUSTOM_ENDPOINT, "") ?: ""
        set(value) = prefs.edit().putString(KEY_CUSTOM_ENDPOINT, value.trim()).apply()

    var userBirthday: String
        get() = prefs.getString(KEY_USER_BIRTHDAY, "") ?: ""
        set(value) {
            prefs.edit().putString(KEY_USER_BIRTHDAY, value.trim()).commit()
        }

    var userLocation: String
        get() = prefs.getString(KEY_USER_LOCATION, "") ?: ""
        set(value) {
            prefs.edit().putString(KEY_USER_LOCATION, value.trim()).commit()
        }

    var userAge: String
        get() = prefs.getString(KEY_USER_AGE, "") ?: ""
        set(value) {
            prefs.edit().putString(KEY_USER_AGE, value.trim()).commit()
        }

    var dailyRoutine: String
        get() = prefs.getString(KEY_DAILY_ROUTINE, "") ?: ""
        set(value) {
            prefs.edit().putString(KEY_DAILY_ROUTINE, value.trim()).commit()
        }

    var favoriteSong: String
        get() = prefs.getString(KEY_FAVORITE_SONG, "") ?: ""
        set(value) {
            prefs.edit().putString(KEY_FAVORITE_SONG, value.trim()).commit()
        }

    var favoriteApp: String
        get() = prefs.getString(KEY_FAVORITE_APP, "") ?: ""
        set(value) {
            prefs.edit().putString(KEY_FAVORITE_APP, value.trim()).commit()
        }

    var isMicMuted: Boolean
        get() = prefs.getBoolean(KEY_MIC_MUTED, false)
        set(value) = prefs.edit().putBoolean(KEY_MIC_MUTED, value).apply()

    var isSilentExecutionMode: Boolean
        get() = prefs.getBoolean(KEY_SILENT_EXECUTION_MODE, false)
        set(value) = prefs.edit().putBoolean(KEY_SILENT_EXECUTION_MODE, value).apply()

    var isTaskOverlayEnabled: Boolean
        get() = prefs.getBoolean(KEY_TASK_OVERLAY_ENABLED, true)
        set(value) = prefs.edit().putBoolean(KEY_TASK_OVERLAY_ENABLED, value).apply()

    var taskOverlayAvatar: String
        get() = prefs.getString(KEY_TASK_OVERLAY_AVATAR, "ghost") ?: "ghost"
        set(value) {
            val available = listOf("alien", "blob", "cat", "circle", "cloud", "droid", "drop", "flower", "ghost", "hexagon", "mech", "pebble", "pill", "puddle", "square", "star", "triangle")
            prefs.edit().putString(KEY_TASK_OVERLAY_AVATAR, value.takeIf { it in available } ?: "ghost").apply()
        }

    /** always keeps the avatar visible while the service is alive; working limits it to active tasks. */
    var taskOverlayMode: String
        get() = prefs.getString(KEY_TASK_OVERLAY_MODE, "always") ?: "always"
        set(value) = prefs.edit().putString(KEY_TASK_OVERLAY_MODE, if (value == "working") "working" else "always").apply()

    /** Preferred dock edge. Dragging the overlay updates this to the closest edge. */
    var taskOverlayEdge: String
        get() = prefs.getString(KEY_TASK_OVERLAY_EDGE, "right") ?: "right"
        set(value) = prefs.edit().putString(KEY_TASK_OVERLAY_EDGE, value.takeIf { it in setOf("left", "right", "top", "bottom") } ?: "right").apply()

    var taskOverlayFreePosition: Boolean
        get() = prefs.getBoolean(KEY_TASK_OVERLAY_FREE_POSITION, false)
        set(value) = prefs.edit().putBoolean(KEY_TASK_OVERLAY_FREE_POSITION, value).apply()

    var taskOverlayX: Int
        get() = prefs.getInt(KEY_TASK_OVERLAY_X, -1)
        set(value) = prefs.edit().putInt(KEY_TASK_OVERLAY_X, value.coerceAtLeast(0)).apply()

    var taskOverlayY: Int
        get() = prefs.getInt(KEY_TASK_OVERLAY_Y, -1)
        set(value) = prefs.edit().putInt(KEY_TASK_OVERLAY_Y, value.coerceAtLeast(0)).apply()

    fun getSongPlayCounts(): MutableMap<String, Int> {
        val json = prefs.getString(KEY_SONG_COUNTS, null) ?: return mutableMapOf()
        return try {
            val type = object : TypeToken<MutableMap<String, Int>>() {}.type
            gson.fromJson(json, type) ?: mutableMapOf()
        } catch (e: Exception) {
            mutableMapOf()
        }
    }

    fun recordSongPlay(rawSong: String): String {
        val cleanSong = rawSong.trim()
        if (cleanSong.isBlank()) return favoriteSong

        val counts = getSongPlayCounts()
        val currentCount = counts.getOrDefault(cleanSong.lowercase(), 0) + 1
        counts[cleanSong.lowercase()] = currentCount

        // Update stored JSON
        prefs.edit().putString(KEY_SONG_COUNTS, gson.toJson(counts)).apply()

        // Auto-promote to favorite song if played at least 2 times, or if favoriteSong is empty
        val currentFav = favoriteSong
        if (currentFav.isBlank() || currentCount >= 2) {
            // Find most played song
            val topSong = counts.maxByOrNull { it.value }?.key
            if (!topSong.isNullOrBlank()) {
                favoriteSong = cleanSong
            }
        }
        return favoriteSong
    }

    fun loadChatHistory(): List<ChatTurn> {
        val json = prefs.getString(KEY_CHAT_HISTORY, null) ?: return emptyList()
        return try {
            val type = object : TypeToken<List<ChatTurn>>() {}.type
            gson.fromJson(json, type) ?: emptyList()
        } catch (e: Exception) {
            emptyList()
        }
    }

    fun saveChatHistory(history: List<ChatTurn>) {
        val json = gson.toJson(history)
        prefs.edit().putString(KEY_CHAT_HISTORY, json).apply()
    }

    fun clearChatHistory() {
        prefs.edit().remove(KEY_CHAT_HISTORY).apply()
    }

    // =========================================================================
    // UPGRADES #11–#41 EXTENDED PREFERENCES & ENCRYPTED SECRETS
    // =========================================================================

    var isCallerAnnouncerEnabled: Boolean
        get() = prefs.getBoolean("caller_announcer_enabled", false)
        set(value) = prefs.edit().putBoolean("caller_announcer_enabled", value).apply()

    var protocolPassphraseSecret: String
        get() = readSecret("protocol_voice_passphrase_secret")
        set(value) = writeSecret("protocol_voice_passphrase_secret", value)

    var isProtocolLockEnabled: Boolean
        get() = prefs.getBoolean("protocol_voice_lock_enabled", false)
        set(value) = prefs.edit().putBoolean("protocol_voice_lock_enabled", value).apply()

    var isBatteryGuardianEnabled: Boolean
        get() = prefs.getBoolean("battery_thermal_guardian_enabled", true)
        set(value) = prefs.edit().putBoolean("battery_thermal_guardian_enabled", value).apply()

    var isBluetoothCockpitEnabled: Boolean
        get() = prefs.getBoolean("bluetooth_auto_cockpit_enabled", true)
        set(value) = prefs.edit().putBoolean("bluetooth_auto_cockpit_enabled", value).apply()

    var permanentVaultEncryptedJson: String
        get() = readSecret("permanent_memory_vault_json")
        set(value) = writeSecret("permanent_memory_vault_json", value)

    var isVoiceLockscreenWakeEnabled: Boolean
        get() = prefs.getBoolean("voice_lockscreen_wake_enabled", true)
        set(value) = prefs.edit().putBoolean("voice_lockscreen_wake_enabled", value).apply()

    var lockscreenPinSecret: String
        get() = readSecret("lockscreen_pin_encrypted_secret")
        set(value) = writeSecret("lockscreen_pin_encrypted_secret", value)

    var isMemoryScreenRecording: Boolean
        get() = prefs.getBoolean("memory_screen_recording_active", false)
        set(value) = prefs.edit().putBoolean("memory_screen_recording_active", value).apply()

    var activePersonaId: String
        get() = prefs.getString("active_jarvis_persona_id", "jarvis") ?: "jarvis"
        set(value) = prefs.edit().putString("active_jarvis_persona_id", value.trim().ifEmpty { "jarvis" }).apply()

    var isShakeTriggerEnabled: Boolean
        get() = prefs.getBoolean("shake_gesture_trigger_enabled", false)
        set(value) = prefs.edit().putBoolean("shake_gesture_trigger_enabled", value).apply()

    var shakeCustomCommand: String
        get() = prefs.getString("shake_gesture_custom_cmd", "") ?: ""
        set(value) = prefs.edit().putString("shake_gesture_custom_cmd", value.trim()).apply()
}
