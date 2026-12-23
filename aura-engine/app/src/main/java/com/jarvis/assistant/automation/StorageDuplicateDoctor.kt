package com.jarvis.assistant.automation

import android.os.Environment
import android.os.StatFs
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.Locale

/**
 * Upgrade #60: SHA-256 Duplicate File Finder, Stale APK Scanner & Storage Space Doctor.
 *
 * Strictly READ-ONLY on `scan` — groups files first by exact byte length, then verifies true
 * byte-identical SHA-256 hashes so zero false positives ever occur. Deletes ONLY verified
 * extra copies (preserving the oldest original!) when explicitly called with `clean_confirmed_duplicates`.
 */
object StorageDuplicateDoctor {

    @Volatile
    private var lastVerifiedDuplicateCopies: List<File> = emptyList()

    suspend fun handleCommand(action: String): JSONObject = withContext(Dispatchers.IO) {
        when (action.trim().lowercase(Locale.ROOT)) {
            "scan", "analyze", "status" -> scanStorage()

            "clean_confirmed_duplicates" -> {
                val targets = lastVerifiedDuplicateCopies
                if (targets.isEmpty()) {
                    return@withContext JSONObject().put("status", "info")
                        .put("message", "Run 'scan' first or no verified duplicate copies are queued for cleanup.")
                }
                var deletedCount = 0
                var freedBytes = 0L
                for (f in targets) {
                    val len = f.length()
                    if (f.exists() && f.delete()) {
                        deletedCount++
                        freedBytes += len
                    }
                }
                lastVerifiedDuplicateCopies = emptyList()
                val freedMb = Math.round((freedBytes / (1024.0 * 1024.0)) * 100.0) / 100.0
                JSONObject().apply {
                    put("status", "success")
                    put("deleted_duplicate_copies", deletedCount)
                    put("freed_mb", freedMb)
                    put("message", "Safely removed $deletedCount exact SHA-256 duplicate file(s) (all originals kept intact), freeing $freedMb MB.")
                }
            }

            else -> scanStorage()
        }
    }

    private fun scanStorage(): JSONObject {
        val stat = StatFs(Environment.getDataDirectory().path)
        val freeGb = Math.round((stat.availableBytes / (1024.0 * 1024.0 * 1024.0)) * 100.0) / 100.0
        val totalGb = Math.round((stat.totalBytes / (1024.0 * 1024.0 * 1024.0)) * 100.0) / 100.0

        val roots = listOf(
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS),
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES),
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES)
        )

        val allFiles = ArrayList<File>()
        for (r in roots) {
            if (!r.exists()) continue
            r.walkTopDown().maxDepth(4).filter { it.isFile && it.length() >= 32 * 1024L }
                .take(800)
                .forEach { allFiles.add(it) }
        }

        // Group by exact byte size first (fast O(N) pre-filter), then SHA-256 hash collisions
        val bySize = allFiles.groupBy { it.length() }.filter { it.value.size > 1 }
        val duplicateCopies = ArrayList<File>()
        val dupSamples = JSONArray()

        for ((_, candidates) in bySize) {
            val byHash = candidates.groupBy { sha256File(it) }.filter { it.key.isNotEmpty() && it.value.size > 1 }
            for ((_, identicalGroup) in byHash) {
                val sorted = identicalGroup.sortedBy { it.lastModified() }
                val original = sorted.first()
                val copies = sorted.drop(1)
                duplicateCopies.addAll(copies)
                if (dupSamples.length() < 12) {
                    dupSamples.put(JSONObject().apply {
                        put("original_kept", original.name)
                        put("duplicate_copies", copies.map { it.name })
                        put("wasted_mb", Math.round((copies.sumOf { it.length() } / (1024.0 * 1024.0)) * 100.0) / 100.0)
                    })
                }
            }
        }
        lastVerifiedDuplicateCopies = duplicateCopies

        val apkFiles = allFiles.filter { it.extension.equals("apk", ignoreCase = true) }
        val largestFiles = JSONArray()
        allFiles.sortedByDescending { it.length() }.take(8).forEach { f ->
            largestFiles.put(JSONObject().apply {
                put("name", f.name)
                put("size_mb", Math.round((f.length() / (1024.0 * 1024.0)) * 100.0) / 100.0)
            })
        }

        val reclaimableMb = Math.round((duplicateCopies.sumOf { it.length() } / (1024.0 * 1024.0)) * 100.0) / 100.0
        return JSONObject().apply {
            put("status", "success")
            put("device_free_gb", freeGb)
            put("device_total_gb", totalGb)
            put("scanned_files_count", allFiles.size)
            put("exact_duplicate_copies_found", duplicateCopies.size)
            put("reclaimable_duplicate_mb", reclaimableMb)
            put("apk_installers_found", apkFiles.size)
            put("duplicate_groups_preview", dupSamples)
            put("largest_files", largestFiles)
            put("safety_note", "Read-only scan complete. Ask for 'clean_confirmed_duplicates' ONLY if you want extra copies deleted.")
        }
    }

    private fun sha256File(file: File): String {
        return try {
            val md = MessageDigest.getInstance("SHA-256")
            file.inputStream().use { fis ->
                val buf = ByteArray(16_384)
                while (true) {
                    val r = fis.read(buf)
                    if (r <= 0) break
                    md.update(buf, 0, r)
                }
            }
            md.digest().joinToString("") { "%02x".format(it) }
        } catch (_: Exception) {
            ""
        }
    }
}
