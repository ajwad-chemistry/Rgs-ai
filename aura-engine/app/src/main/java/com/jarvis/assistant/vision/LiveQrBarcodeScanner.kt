package com.jarvis.assistant.vision

import android.content.Context
import com.jarvis.assistant.automation.accessibility.JarvisAccessibilityService
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import org.json.JSONObject
import java.util.Locale

/**
 * Upgrade #24: Live QR Code & Barcode Scanner via Camera or Screen Vision.
 */
object LiveQrBarcodeScanner {

    suspend fun scan(
        context: Context,
        source: String,
        prefs: AppPreferences
    ): JSONObject {
        val jpegBytes = if (source.lowercase(Locale.ROOT).contains("screen")) {
            JarvisAccessibilityService.captureScreenJpeg(84)
        } else {
            LiveCameraVisionManager.captureCameraJpeg(context, useFrontCamera = false)
                ?: JarvisAccessibilityService.captureScreenJpeg(84)
        } ?: return JSONObject().put("status", "error").put("message", "Could not capture camera or screen image for QR/Barcode scan.")

        val prompt = """
            Inspect this image for any QR code, barcode, Wi-Fi credential card, payment QR, or product code/label.
            Decode or read all visible payload text, URLs, numbers, or product details accurately.
            Return STRICT JSON: {"detected": true, "type": "qr|barcode|label", "value": "...", "summary": "..."}
        """.trimIndent()

        val res = MultiProviderAiRouter.analyzeVisionImage(jpegBytes, prompt, prefs)
        return JSONObject().apply {
            put("status", if (res.success) "success" else "error")
            put("scan_result", res.replyText)
            if (!res.success) put("message", res.errorMessage ?: "QR/Barcode scan failed.")
        }
    }
}
