package com.jarvis.assistant.vision

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Environment
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import com.jarvis.assistant.util.JarvisShareFileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.Locale

/**
 * Upgrade #39: Auto Social-Media Caption & Viral Hashtag Studio (OOM-safe Bitmap downsampling).
 */
object SocialMediaStudio {

    suspend fun generatePostKit(
        context: Context,
        platform: String,
        tone: String,
        openShareSheet: Boolean,
        prefs: AppPreferences
    ): JSONObject = withContext(Dispatchers.IO) {
        val latestPhoto = findLatestCameraOrGalleryPhoto()
        val plat = platform.ifBlank { "Instagram" }
        val style = tone.ifBlank { "engaging & viral" }
        val prompt = "Create a $style $plat caption (in crisp English/Hinglish) plus 18 high-reach hashtags for this photo."

        val generatedText = if (latestPhoto != null) {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(latestPhoto.absolutePath, bounds)
            var sample = 1
            while ((bounds.outWidth / sample) > 1280 || (bounds.outHeight / sample) > 1280) {
                sample *= 2
            }
            val bmp = BitmapFactory.decodeFile(latestPhoto.absolutePath, BitmapFactory.Options().apply { inSampleSize = sample })
            if (bmp != null) {
                val out = ByteArrayOutputStream()
                bmp.compress(Bitmap.CompressFormat.JPEG, 82, out)
                bmp.recycle()
                val vRes = MultiProviderAiRouter.analyzeVisionImage(out.toByteArray(), prompt, prefs)
                if (vRes.success) vRes.replyText else ""
            } else ""
        } else ""

        val finalPost = generatedText.ifBlank {
            MultiProviderAiRouter.simpleTextCompletion(
                systemPrompt = "You are JARVIS Social Media Studio.",
                userPrompt = prompt,
                prefs = prefs
            ).replyText
        }

        withContext(Dispatchers.Main) {
            val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            cm?.setPrimaryClip(ClipData.newPlainText("JARVIS Post", finalPost))
            if (openShareSheet && latestPhoto != null) {
                try {
                    val uri = JarvisShareFileProvider.stageFileForSharing(context, latestPhoto)
                    val share = Intent(Intent.ACTION_SEND).apply {
                        type = "image/*"
                        putExtra(Intent.EXTRA_STREAM, uri)
                        putExtra(Intent.EXTRA_TEXT, finalPost)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    context.startActivity(Intent.createChooser(share, "Share Post").apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    })
                } catch (_: Exception) {}
            }
        }

        JSONObject().apply {
            put("status", "success")
            put("platform", plat)
            put("copied_to_clipboard", true)
            put("post_kit", finalPost)
        }
    }

    private fun findLatestCameraOrGalleryPhoto(): File? {
        val dirs = listOf(
            File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DCIM), "Camera"),
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES)
        )
        return dirs.filter { it.exists() }
            .flatMap { it.listFiles()?.toList().orEmpty() }
            .filter { it.isFile && it.extension.lowercase(Locale.ROOT) in setOf("jpg", "jpeg", "png", "webp") }
            .maxByOrNull { it.lastModified() }
    }
}
