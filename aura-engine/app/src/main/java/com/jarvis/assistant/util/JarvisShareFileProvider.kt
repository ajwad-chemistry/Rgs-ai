package com.jarvis.assistant.util

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import java.io.File

/**
 * Zero-XML secure ContentProvider restricted strictly to `cacheDir/shared_outbound`
 * so `app/src/main/res/` remains 100% SHA-256 unchanged while supporting WhatsApp file sharing.
 */
class JarvisShareFileProvider : ContentProvider() {

    companion object {
        const val AUTHORITY = "com.jarvis.assistant.shareprovider"

        fun stageFileForSharing(context: Context, source: File): Uri {
            val dir = File(context.cacheDir, "shared_outbound").apply { mkdirs() }
            // Clean files older than 30 minutes
            val cutoff = System.currentTimeMillis() - 30 * 60_000L
            dir.listFiles()?.forEach { if (it.lastModified() < cutoff) it.delete() }
            val safeName = source.name.replace(Regex("[^a-zA-Z0-9._-]"), "_")
            val dest = File(dir, safeName)
            source.copyTo(dest, overwrite = true)
            return Uri.Builder()
                .scheme("content")
                .authority(AUTHORITY)
                .appendPath(safeName)
                .build()
        }
    }

    override fun onCreate(): Boolean = true

    private fun resolveSafeFile(uri: Uri): File? {
        val ctx = context ?: return null
        val name = uri.lastPathSegment ?: return null
        if (name.contains("..") || name.contains("/")) return null
        val dir = File(ctx.cacheDir, "shared_outbound")
        val target = File(dir, name)
        return if (target.exists() && target.canonicalPath.startsWith(dir.canonicalPath)) target else null
    }

    override fun query(
        uri: Uri,
        projection: Array<out String>?,
        selection: String?,
        selectionArgs: Array<out String>?,
        sortOrder: String?
    ): Cursor? {
        val file = resolveSafeFile(uri) ?: return null
        val cols = projection ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        val cursor = MatrixCursor(cols, 1)
        val row = Array<Any?>(cols.size) { i ->
            when (cols[i]) {
                OpenableColumns.DISPLAY_NAME -> file.name
                OpenableColumns.SIZE -> file.length()
                else -> null
            }
        }
        cursor.addRow(row)
        return cursor
    }

    override fun getType(uri: Uri): String {
        val file = resolveSafeFile(uri) ?: return "application/octet-stream"
        val ext = file.extension.lowercase()
        return MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
    }

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor? {
        val file = resolveSafeFile(uri) ?: return null
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    }

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0
    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0
}
