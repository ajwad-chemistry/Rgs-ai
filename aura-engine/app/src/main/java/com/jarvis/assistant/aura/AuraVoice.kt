package com.jarvis.assistant.aura

import org.json.JSONObject

/**
 * Phase 8: Zoya voice contract for the preserved engine.
 *
 * Holds the shared wake word, locale selection, barge-in and consent rules.
 * It does NOT start the microphone, does NOT load the Vosk model and does NOT
 * claim device behaviour; those belong to the native service and require a
 * real Gradle build plus on-device QA.
 */
object AuraVoice {

    const val WAKE_WORD = "Hey Zoya"
    const val DEFAULT_LOCALE = "en-PK"

    private val VARIANTS = listOf(
        "hey zoya", "hi zoya", "hello zoya", "zoya", "zoya ji",
        "ao zoya", "suno zoya", "زویا"
    )

    private val LOCALES = mapOf(
        "ur" to "ur-PK",
        "hi" to "hi-IN",
        "hinglish" to "en-PK",
        "en" to "en-US"
    )

    @JvmStatic
    fun normalize(transcript: String): String =
        transcript.lowercase().trim().replace(Regex("[^\\p{L}\\p{N}\\s]"), " ")
            .replace(Regex("\\s+"), " ").take(300)

    /** Wake word fires only with explicit consent AND authorization. */
    @JvmStatic
    fun matchWakeWord(transcript: String, consent: Boolean, authorized: Boolean): Pair<Boolean, String> {
        if (!consent) return Pair(false, "Wake word disabled: user consent not granted.")
        if (!authorized) return Pair(false, "Hands-free wake word requires explicit authorization.")
        val clean = normalize(transcript)
        val hit = VARIANTS.any { clean == it || clean.startsWith("$it ") || clean.contains(" $it ") }
        return Pair(hit, if (hit) "Wake word matched." else "No wake word in transcript.")
    }

    @JvmStatic
    fun localeFor(language: String): String = LOCALES[language] ?: DEFAULT_LOCALE

    @JvmStatic
    fun detectLanguage(transcript: String): String {
        val sample = transcript.take(800)
        if (sample.any { it.code in 0x0600..0x06FF }) return "ur"
        if (sample.any { it.code in 0x0900..0x097F }) return "hi"
        val lower = sample.lowercase()
        val markers = listOf("kya", "hai", "kar", "nahi", "aap", "tum", "abhi", "batao", "theek", "yaar")
        return if (markers.count { lower.contains(it) } >= 2) "hinglish" else "en"
    }

    @JvmStatic
    fun shouldBargeIn(state: String, transcript: String, confidence: Float): Boolean =
        state == "speaking" && normalize(transcript).length >= 2 && confidence >= 0.3f

    @JvmStatic
    fun capabilities(): JSONObject = JSONObject()
        .put("wakeWord", WAKE_WORD)
        .put("manualMicAlwaysAvailable", true)
        .put("handsFreeRequiresAuthorization", true)
        .put("bargeIn", true)
        .put("hybrid", "on-device Vosk wake/STT + online provider when available")
        .put("echoCancellation", "required, not yet verified on device")
        .put("deviceTested", false)
}
