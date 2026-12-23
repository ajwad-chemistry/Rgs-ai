package com.jarvis.assistant.intelligence

import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Upgrade #52: Live Face-to-Face Two-Way Interpreter ("Real-Time Translator Mode").
 *
 * Supports real-time bidirectional conversation translation across Urdu, Hindi, English,
 * Arabic, Chinese, Turkish, Spanish, Punjabi, Pashto, French, German, Russian, Japanese & Korean.
 * When Interpreter Mode is ON, every user/guest utterance is auto-detected between Language A and
 * Language B and translated instantaneously without conversational fluff!
 */
object LiveInterpreterEngine {
    private val active = AtomicBoolean(false)

    @Volatile
    private var languageA: String = "Urdu"

    @Volatile
    private var languageB: String = "English"

    fun isActive(): Boolean = active.get()

    fun stopInterpreter(): JSONObject {
        val wasOn = active.getAndSet(false)
        return JSONObject().apply {
            put("status", "success")
            put("interpreter_active", false)
            put("message", if (wasOn) "Live Interpreter Mode turned OFF." else "Live Interpreter was already off.")
        }
    }

    /**
     * Intercepts live conversation speech when `isActive()` is true and returns the clean spoken translation.
     */
    suspend fun translateLiveTurn(utterance: String, prefs: AppPreferences): String? {
        if (!active.get()) return null
        val low = utterance.trim().lowercase(Locale.ROOT)
        if (low.isBlank()) return null
        if (low.contains("interpreter off") || low.contains("translator band") || low.contains("stop interpreter")) {
            active.set(false)
            return "Interpreter Mode band kar diya gaya hai, Sir."
        }
        val prompt = """
            You are a real-time professional bidirectional interpreter between $languageA and $languageB.
            Auto-detect which language the speaker used below:
            - If the input is in (or closer to) $languageA, translate it naturally into $languageB.
            - Otherwise, translate it naturally into $languageA.
            Output ONLY the spoken translation itself — zero explanations, zero quotes, zero notes!
            Input: $utterance
        """.trimIndent()
        val reply = MultiProviderAiRouter.simpleTextCompletion(prompt, prefs).trim()
        return reply.takeIf { it.isNotBlank() }
    }

    suspend fun handleCommand(
        action: String,
        langA: String,
        langB: String,
        textToTranslate: String,
        prefs: AppPreferences
    ): JSONObject {
        return when (action.trim().lowercase(Locale.ROOT)) {
            "start", "on", "enable" -> {
                languageA = langA.ifBlank { "Urdu" }
                languageB = langB.ifBlank { "English" }
                active.set(true)
                JSONObject().apply {
                    put("status", "success")
                    put("interpreter_active", true)
                    put("language_a", languageA)
                    put("language_b", languageB)
                    put("message", "Live Two-Way Interpreter ON ($languageA <-> $languageB). Speak in either language; say 'Interpreter off' anytime to exit.")
                }
            }

            "stop", "off", "disable" -> stopInterpreter()

            "translate_once", "translate" -> {
                val srcLang = langA.ifBlank { "Auto-Detect" }
                val dstLang = langB.ifBlank { "English" }
                if (textToTranslate.isBlank()) {
                    return JSONObject().put("status", "error").put("message", "Provide text_to_translate for one-shot translation.")
                }
                val prompt = "Translate the following from $srcLang into natural $dstLang. Return ONLY the translated text:\n$textToTranslate"
                val out = MultiProviderAiRouter.simpleTextCompletion(prompt, prefs).trim()
                JSONObject().apply {
                    put("status", "success")
                    put("source_language", srcLang)
                    put("target_language", dstLang)
                    put("translated_text", out)
                }
            }

            else -> JSONObject().apply {
                put("status", "success")
                put("interpreter_active", active.get())
                put("language_a", languageA)
                put("language_b", languageB)
            }
        }
    }
}
