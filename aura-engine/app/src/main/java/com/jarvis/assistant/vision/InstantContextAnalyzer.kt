package com.jarvis.assistant.vision

import android.content.ClipboardManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Environment
import com.jarvis.assistant.automation.accessibility.JarvisAccessibilityService
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.Locale

/**
 * Upgrade #17: Instant Screenshot & Clipboard Genius (OOM-safe Bitmap downsampling).
 */
object InstantContextAnalyzer {

    suspend fun analyze(
        context: Context,
        source: String,
        taskPrompt: String,
        prefs: AppPreferences
    ): JSONObject = withContext(Dispatchers.IO) {
        val src = source.trim().lowercase(Locale.ROOT)
        val question = taskPrompt.ifBlank { "Explain, translate, or solve what is shown here." }

        if (src == "clipboard") {
            val clipText = withContext(Dispatchers.Main) {
                val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                cm?.primaryClip?.getItemAt(0)?.coerceToText(context)?.toString().orEmpty()
            }
            if (clipText.isBlank()) {
                return@withContext JSONObject().put("status", "error").put("message", "Clipboard is currently empty.")
            }
            val ai = MultiProviderAiRouter.simpleTextCompletion(
                systemPrompt = "You are JARVIS Clipboard Genius. Respond concisely and accurately.",
                userPrompt = "Task: $question\n\nClipboard Content:\n${clipText.take(8000)}",
                prefs = prefs
            )
            return@withContext JSONObject().apply {
                put("status", "success")
                put("source", "clipboard")
                put("analysis", if (ai.success) ai.replyText else clipText.take(1000))
            }
        }

        val jpegBytes = findLatestScreenshotJpeg(context) ?: JarvisAccessibilityService.captureScreenJpeg(82)
            ?: return@withContext JSONObject().put("status", "error").put("message", "No screenshot or live screen available.")

        val vRes = MultiProviderAiRouter.analyzeVisionImage(jpegBytes, question, prefs)
        JSONObject().apply {
            put("status", if (vRes.success) "success" else "error")
            put("source", "screenshot")
            put("analysis", vRes.replyText)
            if (!vRes.success) put("message", vRes.errorMessage ?: "Vision analysis failed.")
        }
    }

    private fun findLatestScreenshotJpeg(context: Context): ByteArray? {
        val dirs = listOf(
            File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "Screenshots"),
            File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DCIM), "Screenshots")
        )
        val latest = dirs.filter { it.exists() }
            .flatMap { it.listFiles()?.toList().orEmpty() }
            .filter { it.isFile && it.extension.lowercase(Locale.ROOT) in setOf("png", "jpg", "jpeg", "webp") }
            .maxByOrNull { it.lastModified() } ?: return null
        return decodeScaledJpeg(latest)
    }

    private fun decodeScaledJpeg(file: File): ByteArray? {
        return try {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(file.absolutePath, bounds)
            var sample = 1
            while ((bounds.outWidth / sample) > 1600 || (bounds.outHeight / sample) > 1600) {
                sample *= 2
            }
            val raw = BitmapFactory.decodeFile(file.absolutePath, BitmapFactory.Options().apply { inSampleSize = sample })
                ?: return null
            val maxDim = maxOf(raw.width, raw.height)
            val scaled = if (maxDim > 1280) {
                val r = 1280f / maxDim.toFloat()
                Bitmap.createScaledBitmap(raw, (raw.width * r).toInt().coerceAtLeast(1), (raw.height * r).toInt().coerceAtLeast(1), true)
            } else raw
            val out = ByteArrayOutputStream()
            scaled.compress(Bitmap.CompressFormat.JPEG, 84, out)
            if (scaled !== raw) scaled.recycle()
            raw.recycle()
            out.toByteArray()
        } catch (_: Exception) {
            null
        }
    }
}
