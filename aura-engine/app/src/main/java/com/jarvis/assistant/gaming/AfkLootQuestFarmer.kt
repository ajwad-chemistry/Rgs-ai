package com.jarvis.assistant.gaming

import android.content.Context
import android.graphics.Rect
import android.view.accessibility.AccessibilityNodeInfo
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
import java.util.concurrent.atomic.AtomicInteger

/**
 * Upgrade #46: Smart AFK Loot Grinder, Daily-Quest & Stamina Auto-Farmer.
 *
 * Safely completes repetitive daily rewards, stage replays, quest claims, and skip-dialogue loops
 * while STRICTLY blocking real-money / gem / diamond purchase buttons and auto-stopping when Stamina runs out!
 */
object AfkLootQuestFarmer {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val farming = AtomicBoolean(false)
    private val actionsClaimed = AtomicInteger(0)
    private var farmJob: Job? = null

    private val SAFE_FARM_LABELS = listOf(
        "claim", "collect", "receive", "replay", "try again", "next stage",
        "next level", "battle", "auto", "skip", "continue", "confirm", "free"
    )
    private val PURCHASE_DANGER_WORDS = listOf(
        "buy", "purchase", "rs.", "pkr", "usd", "$", "gems", "diamonds", "top up", "recharge"
    )
    private val STAMINA_EMPTY_WORDS = listOf(
        "out of stamina", "insufficient stamina", "not enough energy", "no energy left"
    )

    fun isFarming(): Boolean = farming.get()

    fun stopFarming(reason: String = "Stopped by user"): JSONObject {
        val wasActive = farming.getAndSet(false)
        farmJob?.cancel()
        farmJob = null
        return JSONObject().apply {
            put("status", "success")
            put("farming", false)
            put("claimed_actions", actionsClaimed.get())
            put("reason", reason)
            put("message", if (wasActive) "AFK Quest Farmer stopped ($reason). Completed ${actionsClaimed.get()} actions." else "AFK Farmer was already idle.")
        }
    }

    fun handleCommand(
        context: Context,
        action: String,
        maxMinutes: Int,
        prefs: AppPreferences,
        onAlertSpeak: (String) -> Unit
    ): JSONObject {
        return when (action.trim().lowercase(Locale.ROOT)) {
            "stop", "off", "disable" -> stopFarming("Voice command stop")

            "start", "on", "farm" -> {
                if (!JarvisAccessibilityService.isRunning()) {
                    return JSONObject().put("status", "error").put("message", "Enable JARVIS Accessibility Service first.")
                }
                stopFarming("Restarting")
                actionsClaimed.set(0)
                val limitMs = maxMinutes.coerceIn(1, 60) * 60_000L
                val appCtx = context.applicationContext
                farming.set(true)

                farmJob = scope.launch {
                    val startMs = System.currentTimeMillis()
                    while (isActive && farming.get() && (System.currentTimeMillis() - startMs) < limitMs) {
                        val svc = JarvisAccessibilityService.instance
                        val root = svc?.rootInActiveWindow
                        var actedViaNode = false

                        if (root != null) {
                            val screenText = collectAllTextLower(root)
                            if (STAMINA_EMPTY_WORDS.any { screenText.contains(it) }) {
                                stopFarming("Stamina/Energy depleted")
                                onAlertSpeak("Sir, game stamina khatam ho gaya hai. AFK Farmer safely ruk gaya.")
                                break
                            }
                            val targetNode = findSafeFarmNode(root)
                            if (targetNode != null) {
                                val r = Rect()
                                targetNode.getBoundsInScreen(r)
                                if (r.width() > 0 && r.height() > 0) {
                                    svc.clickAt(r.centerX().toFloat(), r.centerY().toFloat())
                                    actionsClaimed.incrementAndGet()
                                    actedViaNode = true
                                }
                            }
                        }

                        if (!actedViaNode) {
                            // Vision fallback for pure OpenGL/Unity game canvases
                            val jpeg = JarvisAccessibilityService.captureScreenJpeg(74)
                            if (jpeg != null) {
                                val vPrompt = """
                                    You are JARVIS Safe AFK Quest Farmer.
                                    Look for FREE reward buttons: Claim, Collect, Next Stage, Replay, Battle, Continue, Skip, or Close Popup 'X'.
                                    NEVER click any real-money, Gem, or Diamond purchase button!
                                    If out of stamina/energy, return {"stamina_empty":true}.
                                    Otherwise return STRICT JSON: {"tap":true,"x":500,"y":500,"stamina_empty":false}
                                """.trimIndent()
                                val vRes = MultiProviderAiRouter.analyzeVisionImage(jpeg, vPrompt, prefs)
                                if (vRes.success) {
                                    val s = vRes.replyText.indexOf('{')
                                    val e = vRes.replyText.lastIndexOf('}')
                                    if (s >= 0 && e > s) {
                                        val o = JSONObject(vRes.replyText.substring(s, e + 1))
                                        if (o.optBoolean("stamina_empty", false)) {
                                            stopFarming("Stamina empty")
                                            onAlertSpeak("Sir, stamina khatam ho gaya hai. AFK farming complete.")
                                            break
                                        }
                                        if (o.optBoolean("tap", false)) {
                                            JarvisProGamingEngine.tapNormalized(
                                                appCtx,
                                                o.optInt("x", 500),
                                                o.optInt("y", 500),
                                                50L
                                            )
                                            actionsClaimed.incrementAndGet()
                                        }
                                    }
                                }
                            }
                        }
                        delay(2600L)
                    }
                    if (farming.get()) {
                        stopFarming("Completed ${maxMinutes}m timer")
                        onAlertSpeak("AFK Quest Farming timer complete, Sir.")
                    }
                }

                JSONObject().apply {
                    put("status", "success")
                    put("farming", true)
                    put("max_minutes", maxMinutes.coerceIn(1, 60))
                    put("message", "Safe AFK Loot & Quest Farmer started (purchase-protected). Say 'Hey Jarvis' anytime to stop.")
                }
            }

            else -> JSONObject().apply {
                put("status", "success")
                put("farming", farming.get())
                put("claimed_actions", actionsClaimed.get())
            }
        }
    }

    private fun collectAllTextLower(node: AccessibilityNodeInfo): String {
        val sb = StringBuilder()
        fun walk(n: AccessibilityNodeInfo) {
            n.text?.let { sb.append(it).append(' ') }
            n.contentDescription?.let { sb.append(it).append(' ') }
            for (i in 0 until n.childCount) {
                n.getChild(i)?.let { walk(it) }
            }
        }
        walk(node)
        return sb.toString().lowercase(Locale.ROOT)
    }

    private fun findSafeFarmNode(node: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val label = "${node.text ?: ""} ${node.contentDescription ?: ""}".trim().lowercase(Locale.ROOT)
        if (label.isNotEmpty() &&
            PURCHASE_DANGER_WORDS.none { label.contains(it) } &&
            SAFE_FARM_LABELS.any { label == it || label.startsWith("$it ") || label.endsWith(" $it") }
        ) {
            return node
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            findSafeFarmNode(child)?.let { return it }
        }
        return null
    }
}
