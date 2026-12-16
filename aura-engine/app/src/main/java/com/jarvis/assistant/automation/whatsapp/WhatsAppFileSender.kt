package com.jarvis.assistant.automation.whatsapp

import android.content.Context
import android.content.Intent
import android.os.Environment
import android.webkit.MimeTypeMap
import com.jarvis.assistant.automation.accessibility.JarvisAccessibilityService
import com.jarvis.assistant.automation.contacts.ContactResolver
import com.jarvis.assistant.util.JarvisShareFileProvider
import org.json.JSONObject
import java.io.File
import java.util.Locale

/**
 * Upgrade #21: Direct File / PDF / Photo / APK Sender on WhatsApp.
 */
object WhatsAppFileSender {

    fun sendFile(
        context: Context,
        recipient: String,
        fileQuery: String,
        caption: String
    ): JSONObject {
        val file = findMatchingFile(fileQuery)
            ?: return JSONObject().put("status", "error")
                .put("message", "Could not find local file matching '$fileQuery' in Downloads, Documents, or Pictures.")

        return try {
            val uri = JarvisShareFileProvider.stageFileForSharing(context, file)
            val ext = file.extension.lowercase(Locale.ROOT)
            val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "*/*"
            val contact = ContactResolver(context).findBestContact(recipient)
            val rawDigits = (contact?.phoneNumber ?: recipient).filter { it.isDigit() }

            val intent = Intent(Intent.ACTION_SEND).apply {
                type = mime
                putExtra(Intent.EXTRA_STREAM, uri)
                if (caption.isNotBlank()) putExtra(Intent.EXTRA_TEXT, caption.trim())
                setPackage("com.whatsapp")
                if (rawDigits.length >= 10) {
                    putExtra("jid", "$rawDigits@s.whatsapp.net")
                }
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            JarvisAccessibilityService.triggerWhatsAppSend(caption.ifBlank { null })
            context.startActivity(intent)
            JSONObject().apply {
                put("status", "success")
                put("file_name", file.name)
                put("recipient", contact?.name ?: recipient)
                put("message", "Attached '${file.name}' in WhatsApp for ${contact?.name ?: recipient} and armed auto-send.")
            }
        } catch (e: Exception) {
            JSONObject().put("status", "error").put("message", "WhatsApp file share failed: ${e.message}")
        }
    }

    private fun findMatchingFile(query: String): File? {
        val q = query.trim().lowercase(Locale.ROOT)
        val dirs = listOf(
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS),
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES),
            File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DCIM), "Camera")
        )
        val files = dirs.filter { it.exists() }
            .flatMap { it.walkTopDown().maxDepth(2).filter { f -> f.isFile }.toList() }
        if (files.isEmpty()) return null

        return when {
            q.contains("pdf") -> files.filter { it.extension.equals("pdf", true) }.maxByOrNull { it.lastModified() }
            q.contains("photo") || q.contains("image") || q.contains("pic") ->
                files.filter { it.extension.lowercase(Locale.ROOT) in setOf("jpg", "jpeg", "png", "webp") }
                    .maxByOrNull { it.lastModified() }
            q.contains("apk") -> files.filter { it.extension.equals("apk", true) }.maxByOrNull { it.lastModified() }
            q.isEmpty() || q.contains("latest") || q.contains("recent") -> files.maxByOrNull { it.lastModified() }
            else -> files.filter { it.name.lowercase(Locale.ROOT).contains(q) }.maxByOrNull { it.lastModified() }
        }
    }
}
