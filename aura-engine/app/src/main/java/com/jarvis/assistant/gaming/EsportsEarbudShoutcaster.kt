package com.jarvis.assistant.gaming

import com.jarvis.assistant.automation.accessibility.JarvisAccessibilityService
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Upgrade #47: Live Esports Earbud Co-Pilot ("Backseat Pro Callout Mode").
 *
 * Strictly hands-off (never touches the screen while the owner plays!) — watches live match
 * frames and whispers <12-word pro tactical callouts into the owner's earbuds!
 */
object EsportsEarbudShoutcaster {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val active = AtomicBoolean(false)
    private var job: Job? = null

    fun isActive(): Boolean = active.get()

    fun stopCopilot(): JSONObject {
        val wasRunning = active.getAndSet(false)
        job?.cancel()
        job = null
        return JSONObject().apply {
            put("status", "success")
            put("active", false)
            put("message", if (wasRunning) "Esports Earbud Callout Co-Pilot stopped." else "Esports Co-Pilot was already off.")
        }
    }

    fun handleCommand(
        action: String,
        gameTitle: String,
        intervalSeconds: Int,
        prefs: AppPreferences,
        onSpeakCallout: (String) -> Unit
    ): JSONObject {
        return when (action.trim().lowercase(Locale.ROOT)) {
            "stop", "off", "disable" -> stopCopilot()

            "start", "on", "enable" -> {
                stopCopilot()
                val sec = intervalSeconds.coerceIn(7, 45)
                val title = gameTitle.ifBlank { "competitive game" }
                active.set(true)

                job = scope.launch {
                    var lastCallout = ""
                    delay(1200L)
                    while (isActive && active.get()) {
                        val jpeg = JarvisAccessibilityService.captureScreenJpeg(74)
                        if (jpeg != null) {
                            val prompt = """
                                You are JARVIS Esports Pro Earbud Co-Pilot watching the owner play $title.
                                Give ONE ultra-crisp (<12 words) tactical callout (danger, map/zone, HP/ammo, opponent blunder, or best immediate play).
                                Speak like an elite esports IGL in punchy English/Hinglish. No filler!
                            """.trimIndent()
                            val res = MultiProviderAiRouter.analyzeVisionImage(jpeg, prompt, prefs)
                            val tip = res.replyText.trim()
                            if (res.success && tip.isNotBlank() && tip != lastCallout && active.get()) {
                                lastCallout = tip
                                onSpeakCallout(tip)
                            }
                        }
                        delay(sec * 1000L)
                    }
                }

                JSONObject().apply {
                    put("status", "success")
                    put("active", true)
                    put("game", title)
                    put("interval_seconds", sec)
                    put("message", "Esports Earbud Callout Co-Pilot active ($title, every ${sec}s, zero touch interference).")
                }
            }

            else -> JSONObject().put("status", "success").put("active", active.get())
        }
    }
}
