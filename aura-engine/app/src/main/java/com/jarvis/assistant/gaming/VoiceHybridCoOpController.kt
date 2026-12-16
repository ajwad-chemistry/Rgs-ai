package com.jarvis.assistant.gaming

import android.content.Context
import com.jarvis.assistant.automation.accessibility.JarvisAccessibilityService
import kotlinx.coroutines.delay
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Upgrade #48: Voice + Touch Co-Op Hybrid Controller ("3rd & 4th Invisible Finger").
 *
 * Lets the player keep both thumbs on steering/aiming while firing instant <45ms HUD buttons
 * or multi-button combos by voice ("Heal!", "Nitro!", "Ultimate!", "Reload!", "Jump Shot!").
 */
object VoiceHybridCoOpController {
    private val hybridArmed = AtomicBoolean(false)

    private val FAST_TRIGGER_KEYWORDS = listOf(
        "heal", "medkit", "potion", "ultimate", "super", "reload",
        "nitro", "boost", "jump", "crouch", "slide", "map", "fire", "attack"
    )

    fun isHybridArmed(): Boolean = hybridArmed.get()

    fun disarm(): JSONObject {
        hybridArmed.set(false)
        return JSONObject().put("status", "success").put("hybrid_armed", false)
            .put("message", "Voice + Touch Hybrid Co-Op disarmed.")
    }

    /**
     * Zero-LLM direct voice trigger check inside JarvisConversationService when `isHybridArmed()` is true.
     * Returns true if a fast game button trigger matched and executed immediately!
     */
    suspend fun tryFastVoiceTrigger(context: Context, utterance: String): Boolean {
        if (!hybridArmed.get() || !JarvisAccessibilityService.isRunning()) return false
        val low = utterance.trim().lowercase(Locale.ROOT)
        if (low.length > 28) return false // Ignore long conversational sentences
        val matched = FAST_TRIGGER_KEYWORDS.firstOrNull { low == it || low.startsWith("$it ") || low.endsWith(" $it") }
            ?: return false
        val pt = GameHudControlMapper.getButtonCoords(context, matched) ?: return false
        return JarvisProGamingEngine.tapNormalized(context, pt.first, pt.second, holdMs = 42L)
    }

    suspend fun handleCommand(
        context: Context,
        action: String,
        comboOrButton: String
    ): JSONObject {
        val act = action.trim().lowercase(Locale.ROOT)
        return when (act) {
            "arm", "on", "enable" -> {
                hybridArmed.set(true)
                JSONObject().apply {
                    put("status", "success")
                    put("hybrid_armed", true)
                    put("message", "Voice + Touch Co-Op Hybrid Armed! Speak 'Heal', 'Nitro', 'Ultimate', 'Reload', or 'Map' anytime while playing.")
                }
            }

            "disarm", "off", "disable", "stop" -> disarm()

            "trigger", "combo", "fire", "execute" -> {
                if (!JarvisAccessibilityService.isRunning()) {
                    return JSONObject().put("status", "error").put("message", "Enable JARVIS Accessibility Service first.")
                }
                val parts = comboOrButton.split("+", ",", " then ", " ")
                    .map { it.trim().lowercase(Locale.ROOT) }
                    .filter { it.isNotEmpty() }
                var count = 0
                for (btn in parts.take(5)) {
                    val coords = GameHudControlMapper.getButtonCoords(context, btn) ?: continue
                    if (JarvisProGamingEngine.tapNormalized(context, coords.first, coords.second, holdMs = 44L)) {
                        count++
                    }
                    if (parts.size > 1) delay(85L)
                }
                JSONObject().apply {
                    put("status", if (count > 0) "success" else "error")
                    put("buttons_triggered", count)
                    put("message", if (count > 0) "Executed $count Co-Op HUD button(s) for '$comboOrButton'." else "No mapped HUD button matched '$comboOrButton'.")
                }
            }

            else -> JSONObject().put("status", "success").put("hybrid_armed", hybridArmed.get())
        }
    }
}
