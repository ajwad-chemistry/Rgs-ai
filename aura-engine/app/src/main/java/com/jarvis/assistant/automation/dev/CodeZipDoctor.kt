package com.jarvis.assistant.automation.dev

import android.os.Environment
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Locale
import java.util.zip.ZipFile

/**
 * Upgrade #36: Auto Code Bug-Scanner & APK Project Doctor.
 * Scans any local `.zip` source archive in Downloads for brace mismatches, broken XML/Manifest, or Gradle issues.
 */
object CodeZipDoctor {

    suspend fun scanZipProject(
        zipQuery: String,
        prefs: AppPreferences
    ): JSONObject = withContext(Dispatchers.IO) {
        val zipFile = locateZip(zipQuery)
            ?: return@withContext JSONObject().put("status", "error")
                .put("message", "No .zip source archive found in Downloads matching '$zipQuery'.")

        val issues = JSONArray()
        var ktCount = 0
        var xmlCount = 0
        var hasGradle = false
        var hasManifest = false

        try {
            ZipFile(zipFile).use { zf ->
                val entries = zf.entries()
                while (entries.hasMoreElements()) {
                    val e = entries.nextElement()
                    if (e.isDirectory) continue
                    val name = e.name
                    if (name.endsWith("build.gradle") || name.endsWith("build.gradle.kts")) hasGradle = true
                    if (name.endsWith("AndroidManifest.xml")) hasManifest = true

                    if (name.endsWith(".kt") || name.endsWith(".java")) {
                        ktCount++
                        val text = zf.getInputStream(e).bufferedReader().readText()
                        val openBraces = text.count { it == '{' }
                        val closeBraces = text.count { it == '}' }
                        if (openBraces != closeBraces) {
                            issues.put("Unbalanced braces in $name ({=$openBraces vs }=$closeBraces)")
                        }
                    } else if (name.endsWith(".xml")) {
                        xmlCount++
                    }
                }
            }
        } catch (e: Exception) {
            return@withContext JSONObject().put("status", "error").put("message", "Corrupt or unreadable zip: ${e.message}")
        }

        if (!hasGradle) issues.put("Missing build.gradle / build.gradle.kts")
        if (!hasManifest) issues.put("Missing AndroidManifest.xml")

        val diagSummary = "Archive: ${zipFile.name}, Code files: $ktCount, XML files: $xmlCount, Issues (${issues.length()}): $issues"
        val aiAdvice = MultiProviderAiRouter.simpleTextCompletion(
            systemPrompt = "You are JARVIS APK & Source Code Doctor. Give concise fix steps for any detected issues.",
            userPrompt = diagSummary,
            prefs = prefs
        )

        JSONObject().apply {
            put("status", "success")
            put("archive", zipFile.name)
            put("code_files", ktCount)
            put("xml_files", xmlCount)
            put("issues_found", issues)
            put("doctor_advice", if (aiAdvice.success) aiAdvice.replyText else diagSummary)
        }
    }

    private fun locateZip(query: String): File? {
        val dl = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
        val zips = dl.listFiles()?.filter { it.isFile && it.extension.equals("zip", true) }.orEmpty()
        if (zips.isEmpty()) return null
        val q = query.trim().lowercase(Locale.ROOT)
        return if (q.isEmpty() || q.contains("latest")) {
            zips.maxByOrNull { it.lastModified() }
        } else {
            zips.filter { it.name.lowercase(Locale.ROOT).contains(q) }.maxByOrNull { it.lastModified() }
                ?: zips.maxByOrNull { it.lastModified() }
        }
    }
}
