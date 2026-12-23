package com.jarvis.assistant.security

import com.jarvis.assistant.automation.accessibility.JarvisAccessibilityService
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import org.json.JSONArray
import org.json.JSONObject
import java.net.URI
import java.util.Locale

/**
 * Upgrade #53: Cyber-Shield — Scam SMS, Phishing URL & Fake Payment Screenshot Detector.
 *
 * Combines local zero-latency fraud heuristics (typosquatted domains, raw IP URLs, OTP/PIN theft
 * lures, fake prize/parcel/account-blocked urgency) with Multimodal Vision forensics for fake
 * JazzCash / EasyPaisa / SadaPay / NayaPay / Bank transfer screenshots!
 */
object CyberShieldScamGuard {

    private val SUSPICIOUS_TLDS = setOf(".xyz", ".top", ".buzz", ".click", ".gq", ".tk", ".ml", ".cf", ".work", ".loan", ".vip")
    private val SHORTENERS = setOf("bit.ly", "tinyurl.com", "cutt.ly", "t.co", "rb.gy", "is.gd", "shorturl.at")
    private val URGENCY_RED_FLAGS = listOf(
        "account will be blocked", "sim band", "bisp", "ehsaas", "jeeto pakistan",
        "share your otp", "otp bataen", "pin code", "verify immediately",
        "click link to claim", "lottery", "customs parcel held", "kyc expired"
    )

    suspend fun handleCommand(
        mode: String,
        suspiciousTextOrUrl: String,
        prefs: AppPreferences
    ): JSONObject {
        val m = mode.trim().lowercase(Locale.ROOT)
        return when (m) {
            "scan_payment_screen", "payment_screenshot", "screen" -> scanScreenForScamOrFakePayment(prefs, suspiciousTextOrUrl)
            else -> analyzeTextOrUrl(suspiciousTextOrUrl, prefs)
        }
    }

    private suspend fun analyzeTextOrUrl(input: String, prefs: AppPreferences): JSONObject {
        val text = input.trim().ifBlank {
            extractVisibleScreenText(JarvisAccessibilityService.instance?.rootInActiveWindow)
        }
        if (text.isBlank()) {
            return JSONObject().put("status", "error").put("message", "No SMS, URL, or screen text found to inspect.")
        }

        val flags = JSONArray()
        var riskScore = 0
        val low = text.lowercase(Locale.ROOT)

        for (kw in URGENCY_RED_FLAGS) {
            if (low.contains(kw)) {
                riskScore += 28
                flags.put("Scam social-engineering phrase detected: '$kw'")
            }
        }

        val urlRegex = Regex("""https?://[^\s)>"]+""", RegexOption.IGNORE_CASE)
        for (match in urlRegex.findAll(text)) {
            val urlStr = match.value
            try {
                val host = (URI(urlStr).host ?: "").lowercase(Locale.ROOT)
                if (host.matches(Regex("""\d+\.\d+\.\d+\.\d+"""))) {
                    riskScore += 45
                    flags.put("Raw IP address link ($host) — classic phishing server!")
                }
                if (SHORTENERS.any { host == it || host.endsWith(".$it") }) {
                    riskScore += 20
                    flags.put("Masked URL shortener ($host) hiding real destination.")
                }
                if (SUSPICIOUS_TLDS.any { host.endsWith(it) }) {
                    riskScore += 30
                    flags.put("High-risk scam domain extension ($host).")
                }
                if (urlStr.startsWith("http://")) {
                    riskScore += 15
                    flags.put("Unencrypted HTTP link ($urlStr).")
                }
            } catch (_: Exception) {
                riskScore += 15
                flags.put("Malformed obfuscated URL: $urlStr")
            }
        }

        val aiPrompt = """
            You are JARVIS Cyber-Security & Anti-Fraud Analyst.
            Inspect this SMS / WhatsApp message / URL for phishing, OTP theft, bank impersonation, or financial scam:
            ---
            ${text.take(2000)}
            ---
            Local heuristic risk score: ${riskScore.coerceAtMost(100)}/100.
            Give a crisp 3-line verdict: SAFE, SUSPICIOUS, or HIGH-RISK SCAM, and exact advice for the user.
        """.trimIndent()
        val aiVerdict = MultiProviderAiRouter.simpleTextCompletion(aiPrompt, prefs).trim()
        val boundedScore = riskScore.coerceIn(0, 100)

        return JSONObject().apply {
            put("status", "success")
            put("heuristic_risk_score", boundedScore)
            put("red_flags", flags)
            put("cyber_verdict", aiVerdict)
        }
    }

    private suspend fun scanScreenForScamOrFakePayment(prefs: AppPreferences, contextHint: String): JSONObject {
        val jpeg = JarvisAccessibilityService.captureScreenJpeg(86)
            ?: return analyzeTextOrUrl(contextHint, prefs)

        val prompt = """
            You are JARVIS Forensic Fraud & Fake-Payment Inspector.
            Carefully examine this mobile screenshot (e.g., JazzCash, EasyPaisa, SadaPay, NayaPay, HBL, Meezan, bank receipt, or chat link):
            1. Check font alignment, mismatched font weights/colors on Amount / TID / Date-Time, edited pixel artifacts, fake status bar, or missing Transaction ID (TID).
            2. State clearly: LIKELY GENUINE, SUSPICIOUS — VERIFY IN OWN BANK APP, or LIKELY EDITED/FAKE SCREENSHOT.
            3. Remind the user: always verify actual wallet/bank balance inside your official app before handing over goods/cash!
            Extra hint: $contextHint
        """.trimIndent()
        val vRes = MultiProviderAiRouter.analyzeVisionImage(jpeg, prompt, prefs)
        return JSONObject().apply {
            put("status", if (vRes.success) "success" else "error")
            put("forensic_report", vRes.replyText)
        }
    }

    private fun extractVisibleScreenText(root: android.view.accessibility.AccessibilityNodeInfo?): String {
        if (root == null) return ""
        val sb = StringBuilder()
        fun walk(node: android.view.accessibility.AccessibilityNodeInfo?) {
            if (node == null || sb.length > 3500) return
            node.text?.toString()?.trim()?.takeIf { it.isNotEmpty() }?.let { sb.append(it).append('\n') }
            for (i in 0 until node.childCount) walk(node.getChild(i))
        }
        walk(root)
        return sb.toString().trim()
    }
}
