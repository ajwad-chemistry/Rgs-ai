package com.jarvis.assistant.vision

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
 * Upgrade #31: Live Screen Commentator & Gaming / Trading / Coding Coach.
 * Periodically inspects the live screen and speaks ultra-concise tactical tips.
 */
object LiveScreenCoachManager {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val active = AtomicBoolean(false)
    private var job: Job? = null

    fun isCoaching(): Boolean = active.get()

    fun stopCoach(): JSONObject {
        val wasRunning = active.getAndSet(false)
        job?.cancel()
        job = null
        return JSONObject().put("status", "success")
            .put("coaching", false)
            .put("message", if (wasRunning) "Live Screen Coach stopped." else "Live Screen Coach was already off.")
    }

    fun handleCommand(
        action: String,
        focusDomain: String,
        intervalSeconds: Int,
        prefs: AppPreferences,
        onSpeakTip: (String) -> Unit
    ): JSONObject {
        return when (action.trim().lowercase(Locale.ROOT)) {
            "stop", "off", "disable" -> stopCoach()
            "start", "on", "enable" -> {
                stopCoach()
                val sec = intervalSeconds.coerceIn(8, 60)
                val domain = focusDomain.ifBlank { "gaming, trading, or coding" }
                active.set(true)
                job = scope.launch {
                    delay(1500L)
                    while (isActive && active.get()) {
                        val jpeg = JarvisAccessibilityService.captureScreenJpeg(74)
                        if (jpeg != null) {
                            val prompt = "You are JARVIS Live Coach ($domain). Give ONE ultra-short (<18 words) high-IQ tactical tip based on this live screen. No fluff."
                            val res = MultiProviderAiRouter.analyzeVisionImage(jpeg, prompt, prefs)
                            if (res.success && res.replyText.isNotBlank() && active.get()) {
                                onSpeakTip(res.replyText.trim())
                            }
                        }
                        delay(sec * 1000L)
                    }
                }
                JSONObject().apply {
                    put("status", "success")
                    put("coaching", true)
                    put("interval_seconds", sec)
                    put("message", "Live Screen Coach started ($domain, every ${sec}s). Say 'Hey Jarvis' anytime to stop.")
                }
            }
            else -> JSONObject().put("status", "success").put("coaching", active.get())
        }
    }
}
