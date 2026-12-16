package com.jarvis.assistant.vision

import android.content.Context
import com.jarvis.assistant.automation.accessibility.JarvisAccessibilityService
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.gaming.JarvisProGamingEngine
import com.jarvis.assistant.network.MultiProviderAiRouter
import org.json.JSONObject

/**
 * Upgrade #14: Vision-Click Autopilot for unlabeled icons, canvases, and WebViews.
 */
object VisionClickAutopilot {

    suspend fun findAndClickTarget(
        context: Context,
        targetDescription: String,
        prefs: AppPreferences
    ): JSONObject {
        if (!JarvisAccessibilityService.isRunning()) {
            return JSONObject().put("status", "error").put("message", "Accessibility Service is not running.")
        }
        val jpeg = JarvisAccessibilityService.captureScreenJpeg(78)
            ?: return JSONObject().put("status", "error").put("message", "Could not capture screen snapshot.")

        val prompt = """
            Locate the UI element matching: "$targetDescription" on this Android screen.
            Coordinates are normalized [0..1000] from top-left (0,0) to bottom-right (1000,1000).
            Return STRICT JSON ONLY:
            {"found": true, "x": 500, "y": 500, "label": "Matched control"}
        """.trimIndent()

        val res = MultiProviderAiRouter.analyzeVisionImage(jpeg, prompt, prefs)
        if (!res.success) {
            return JSONObject().put("status", "error").put("message", res.errorMessage ?: "Vision lookup failed.")
        }
        val start = res.replyText.indexOf('{')
        val end = res.replyText.lastIndexOf('}')
        if (start < 0 || end <= start) {
            return JSONObject().put("status", "error").put("message", "Could not parse coordinates from Vision model.")
        }
        val obj = JSONObject(res.replyText.substring(start, end + 1))
        if (!obj.optBoolean("found", false)) {
            return JSONObject().put("status", "error").put("message", "Target '$targetDescription' not visible on screen.")
        }
        val nx = obj.optInt("x", 500).coerceIn(10, 990)
        val ny = obj.optInt("y", 500).coerceIn(10, 990)
        val clicked = JarvisProGamingEngine.tapNormalized(context, nx, ny, holdMs = 55L)
        return JSONObject().apply {
            put("status", if (clicked) "success" else "error")
            put("clicked", clicked)
            put("normalized_x", nx)
            put("normalized_y", ny)
            put("message", if (clicked) "Tapped '$targetDescription' at ($nx, $ny)." else "Gesture dispatch failed.")
        }
    }
}
