package com.jarvis.assistant.security

import com.jarvis.assistant.data.preferences.AppPreferences
import org.json.JSONObject
import java.util.Locale

/**
 * Upgrade #15: Secret Voice Passphrase Protocol Lock for sensitive actions.
 */
object ProtocolVoiceLockManager {

    val SENSITIVE_TOOLS = setOf(
        "send_whatsapp_message",
        "send_file_on_whatsapp",
        "send_direct_sms",
        "call_contact",
        "control_pc_bridge"
    )

    @Volatile
    private var unlockedUntilMs: Long = 0L

    fun isActionAuthorized(toolName: String, recentUserSpeech: String, prefs: AppPreferences): Boolean {
        if (!prefs.isProtocolLockEnabled) return true
        if (toolName !in SENSITIVE_TOOLS) return true
        val secret = prefs.protocolPassphraseSecret.trim().lowercase(Locale.ROOT)
        if (secret.isEmpty()) return true
        val now = System.currentTimeMillis()
        if (now < unlockedUntilMs) return true
        if (recentUserSpeech.lowercase(Locale.ROOT).contains(secret)) {
            unlockedUntilMs = now + 5 * 60_000L
            return true
        }
        return false
    }

    fun manageProtocolLock(
        action: String,
        passphrase: String,
        prefs: AppPreferences
    ): JSONObject {
        return when (action.trim().lowercase(Locale.ROOT)) {
            "set", "enable", "arm" -> {
                if (passphrase.trim().length < 3) {
                    return JSONObject().put("status", "error").put("message", "Passphrase must be at least 3 characters.")
                }
                prefs.protocolPassphraseSecret = passphrase.trim()
                prefs.isProtocolLockEnabled = true
                unlockedUntilMs = System.currentTimeMillis() + 5 * 60_000L
                JSONObject().put("status", "success")
                    .put("message", "Secret Voice Protocol Lock armed.")
            }

            "unlock" -> {
                val saved = prefs.protocolPassphraseSecret.trim().lowercase(Locale.ROOT)
                if (saved.isNotEmpty() && passphrase.trim().lowercase(Locale.ROOT) == saved) {
                    unlockedUntilMs = System.currentTimeMillis() + 10 * 60_000L
                    JSONObject().put("status", "success").put("message", "Protocol unlocked for 10 minutes.")
                } else {
                    JSONObject().put("status", "error").put("message", "Incorrect secret passphrase.")
                }
            }

            "disable", "off" -> {
                prefs.isProtocolLockEnabled = false
                unlockedUntilMs = 0L
                JSONObject().put("status", "success").put("message", "Protocol Voice Lock disabled.")
            }

            else -> JSONObject().apply {
                put("status", "success")
                put("enabled", prefs.isProtocolLockEnabled)
                put("currently_unlocked", System.currentTimeMillis() < unlockedUntilMs)
            }
        }
    }
}
