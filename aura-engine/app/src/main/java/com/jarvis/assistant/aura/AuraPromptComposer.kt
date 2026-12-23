package com.jarvis.assistant.aura

import android.content.Context

/**
 * Phase 3 integration point for the preserved JARVIS engine.
 *
 * The original `PromptGenerator.generateSystemPrompt(...)` output is NOT
 * removed or rewritten. It is passed here as a legacy voice style and wrapped
 * with the centralized Zoya instruction, so every existing capability line in
 * the 65 KB prompt (tools, routines, vision, gaming, security) stays intact.
 */
object AuraPromptComposer {

    private const val PREFS = "aura_prefs"
    private const val KEY_MODE = "aura_mode"

    @JvmStatic
    fun currentMode(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_MODE, ZoyaPersona.DEFAULT_MODE) ?: ZoyaPersona.DEFAULT_MODE

    @JvmStatic
    fun setMode(context: Context, mode: String) {
        val config = AuraConfig.load(context)
        val safe = ZoyaPersona.normalizeMode(config, mode)
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putString(KEY_MODE, safe).apply()
    }

    @JvmStatic
    fun compose(
        context: Context,
        legacy: String,
        language: String = "hinglish",
        activeAssessment: Boolean = false
    ): String {
        val config = AuraConfig.load(context)
        return ZoyaPersona.buildInstruction(
            config = config,
            mode = currentMode(context),
            language = language,
            legacyVoiceStyle = legacy,
            activeAssessment = activeAssessment
        )
    }
}
