package com.jarvis.assistant.automation.documents

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.util.Log
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.Locale

/**
 * Local PDF, Screenshot, Electricity Bill, CV & Document Analyzer!
 * Scans Downloads, Documents, Screenshots, and WhatsApp media folders,
 * renders PDF pages natively via Android's [PdfRenderer] (zero bloatware!),
 * and runs Multi-Modal Vision / Text analysis across JARVIS's AI pool.
 */
object LocalDocumentAnalyzer {
    private const val TAG = "LocalDocAnalyzer"

    private val imageExts = setOf("jpg", "jpeg", "png", "webp")
    private val textExts = setOf("txt", "csv", "md", "json", "xml", "log", "html")
    private val allSupportedExts = setOf("pdf") + imageExts + textExts

    suspend fun analyzeDocument(
        context: Context,
        prefs: AppPreferences,
        fileQuery: String = "",
        question: String = "Summarize this document clearly, including key numbers, dates, names, or totals.",
        maxPdfPages: Int = 3
    ): JSONObject = withContext(Dispatchers.IO) {
        val targetFile = resolveTargetFile(fileQuery)
            ?: return@withContext JSONObject()
                .put("status", "error")
                .put(
                    "message",
                    if (fileQuery.isBlank() || fileQuery.equals("latest", ignoreCase = true)) {
                        "No readable PDF, image, screenshot, or text document was found in Downloads, Documents, Screenshots, or WhatsApp folders."
                    } else {
                        "Could not find any document matching '$fileQuery' in Downloads, Documents, Screenshots, or WhatsApp folders."
                    }
                )

        val ext = targetFile.extension.lowercase(Locale.ROOT)
        Log.i(TAG, "Analyzing local document: ${targetFile.absolutePath} (ext=$ext)")

        return@withContext when {
            ext == "pdf" -> analyzePdfFile(targetFile, question, maxPdfPages.coerceIn(1, 4), prefs)
            ext in imageExts -> analyzeImageFile(targetFile, question, prefs)
            ext in textExts -> analyzeTextFile(targetFile, question, prefs)
            else -> JSONObject().put("status", "error").put("message", "Unsupported file extension '.$ext'")
        }
    }

    private suspend fun analyzePdfFile(
        file: File,
        question: String,
        maxPages: Int,
        prefs: AppPreferences
    ): JSONObject {
        val pageJpegs = mutableListOf<ByteArray>()
        var totalPages = 0
        var pfd: ParcelFileDescriptor? = null
        var renderer: PdfRenderer? = null

        try {
            pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
            renderer = PdfRenderer(pfd)
            totalPages = renderer.pageCount
            val count = minOf(totalPages, maxPages)

            for (pageIdx in 0 until count) {
                renderer.openPage(pageIdx).use { page ->
                    val scale = (1440f / maxOf(page.width, page.height, 1).toFloat()).coerceIn(1.0f, 2.5f)
                    val w = (page.width * scale).toInt().coerceAtLeast(100)
                    val h = (page.height * scale).toInt().coerceAtLeast(100)
                    val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
                    Canvas(bmp).drawColor(Color.WHITE)
                    page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)

                    val out = ByteArrayOutputStream()
                    bmp.compress(Bitmap.CompressFormat.JPEG, 82, out)
                    bmp.recycle()
                    pageJpegs.add(out.toByteArray())
                }
            }
        } catch (e: Exception) {
            return JSONObject()
                .put("status", "error")
                .put("file", file.name)
                .put("message", "Failed rendering PDF '${file.name}': ${e.message}")
        } finally {
            try { renderer?.close() } catch (_: Exception) {}
            try { pfd?.close() } catch (_: Exception) {}
        }

        if (pageJpegs.isEmpty()) {
            return JSONObject().put("status", "error").put("message", "PDF '${file.name}' has 0 pages.")
        }

        val prompt = "Document file name: '${file.name}' (showing ${pageJpegs.size} of $totalPages page(s)).\n" +
            "Read all visible text, tables, amounts, dates, and details carefully and answer: $question"

        val visionRes = MultiProviderAiRouter.analyzeImageWithFailover(pageJpegs, prompt, prefs)
        return if (visionRes.success) {
            JSONObject().apply {
                put("status", "success")
                put("file_name", file.name)
                put("file_path", file.absolutePath)
                put("total_pages", totalPages)
                put("pages_analyzed", pageJpegs.size)
                put("provider", visionRes.providerUsed)
                put("analysis", visionRes.replyText)
            }
        } else {
            JSONObject()
                .put("status", "error")
                .put("file_name", file.name)
                .put("message", visionRes.errorMessage ?: "Vision analysis failed.")
        }
    }

    private suspend fun analyzeImageFile(file: File, question: String, prefs: AppPreferences): JSONObject {
        val jpegBytes = try {
            val rawBmp = BitmapFactory.decodeFile(file.absolutePath)
                ?: return JSONObject().put("status", "error").put("message", "Unable to decode image '${file.name}'.")
            val maxDim = maxOf(rawBmp.width, rawBmp.height)
            val scaled = if (maxDim > 1440) {
                val ratio = 1440f / maxDim.toFloat()
                Bitmap.createScaledBitmap(
                    rawBmp,
                    (rawBmp.width * ratio).toInt().coerceAtLeast(1),
                    (rawBmp.height * ratio).toInt().coerceAtLeast(1),
                    true
                )
            } else {
                rawBmp
            }
            val out = ByteArrayOutputStream()
            scaled.compress(Bitmap.CompressFormat.JPEG, 84, out)
            if (scaled !== rawBmp) scaled.recycle()
            rawBmp.recycle()
            out.toByteArray()
        } catch (e: Exception) {
            return JSONObject().put("status", "error").put("message", "Image read error: ${e.message}")
        }

        val prompt = "File '${file.name}' (image / screenshot / bill / document photo). Answer accurately: $question"
        val res = MultiProviderAiRouter.analyzeImageWithFailover(listOf(jpegBytes), prompt, prefs)
        return if (res.success) {
            JSONObject().apply {
                put("status", "success")
                put("file_name", file.name)
                put("provider", res.providerUsed)
                put("analysis", res.replyText)
            }
        } else {
            JSONObject().put("status", "error").put("message", res.errorMessage ?: "Image analysis failed.")
        }
    }

    private fun analyzeTextFile(file: File, question: String, @Suppress("UNUSED_PARAMETER") prefs: AppPreferences): JSONObject {
        return try {
            val content = file.readText(Charsets.UTF_8).take(12_000)
            JSONObject().apply {
                put("status", "success")
                put("file_name", file.name)
                put("user_question", question)
                put("text_content", content)
            }
        } catch (e: Exception) {
            JSONObject().put("status", "error").put("message", "Failed reading '${file.name}': ${e.message}")
        }
    }

    private fun resolveTargetFile(rawQuery: String): File? {
        val q = rawQuery.trim()
        if (q.startsWith("/")) {
            val direct = File(q)
            if (direct.exists() && direct.isFile) return direct
        }

        val extRoot = Environment.getExternalStorageDirectory()
        val candidateDirs = listOfNotNull(
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS),
            File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "Screenshots"),
            File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DCIM), "Screenshots"),
            File(extRoot, "Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Documents"),
            File(extRoot, "WhatsApp/Media/WhatsApp Documents"),
            File(extRoot, "Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Images")
        )

        val allFiles = mutableListOf<File>()
        for (dir in candidateDirs) {
            if (dir.exists() && dir.isDirectory) {
                dir.listFiles()?.forEach { f ->
                    if (f.isFile && f.extension.lowercase(Locale.ROOT) in allSupportedExts) {
                        allFiles.add(f)
                    }
                }
            }
        }
        if (allFiles.isEmpty()) return null

        val sortedNewest = allFiles.sortedByDescending { it.lastModified() }
        val lowerQ = q.lowercase(Locale.ROOT)
        return when {
            lowerQ.isEmpty() || lowerQ in setOf("latest", "recent", "newest", "last") -> sortedNewest.first()
            lowerQ in setOf("latest pdf", "pdf") -> sortedNewest.firstOrNull { it.extension.equals("pdf", true) }
            lowerQ in setOf("screenshot", "latest screenshot", "image", "bill") ->
                sortedNewest.firstOrNull { it.extension.lowercase(Locale.ROOT) in imageExts } ?: sortedNewest.first()
            else -> sortedNewest.firstOrNull { it.name.lowercase(Locale.ROOT).contains(lowerQ) }
        }
    }
}
