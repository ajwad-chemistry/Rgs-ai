package com.jarvis.assistant.automation.dev

import com.jarvis.assistant.data.preferences.AppPreferences
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.TimeUnit

/**
 * Upgrade #22: GitHub & Cloud Developer Commander (repos, commits, Actions runs, rerun/dispatch).
 */
object GitHubDevCommander {

    private val client = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .build()

    suspend fun execute(
        action: String,
        repoFullName: String,
        workflowOrRunId: String,
        prefs: AppPreferences
    ): JSONObject = withContext(Dispatchers.IO) {
        val token = prefs.getProviderKeys("github_models").firstOrNull()?.second.orEmpty()
        if (token.isBlank()) {
            return@withContext JSONObject().put("status", "error")
                .put("message", "Add a GitHub Personal Access Token in API Settings (GitHub Models slot) first.")
        }
        val act = action.trim().lowercase(Locale.ROOT)
        return@withContext try {
            when (act) {
                "list_repos" -> {
                    val raw = ghGet("https://api.github.com/user/repos?sort=updated&per_page=10", token)
                    val arr = JSONArray(raw)
                    val names = JSONArray()
                    for (i in 0 until arr.length()) {
                        names.put(arr.getJSONObject(i).optString("full_name"))
                    }
                    JSONObject().put("status", "success").put("repos", names)
                }

                "latest_commits" -> {
                    val raw = ghGet("https://api.github.com/repos/${repoFullName.trim()}/commits?per_page=5", token)
                    val arr = JSONArray(raw)
                    val out = JSONArray()
                    for (i in 0 until arr.length()) {
                        val c = arr.getJSONObject(i)
                        out.put("${c.optString("sha").take(7)}: ${c.optJSONObject("commit")?.optString("message")?.lines()?.firstOrNull().orEmpty()}")
                    }
                    JSONObject().put("status", "success").put("commits", out)
                }

                "workflow_runs", "actions_status" -> {
                    val raw = ghGet("https://api.github.com/repos/${repoFullName.trim()}/actions/runs?per_page=5", token)
                    val runs = JSONObject(raw).optJSONArray("workflow_runs") ?: JSONArray()
                    val out = JSONArray()
                    for (i in 0 until runs.length()) {
                        val r = runs.getJSONObject(i)
                        out.put("#${r.optLong("id")} ${r.optString("name")} -> ${r.optString("status")}/${r.optString("conclusion")}")
                    }
                    JSONObject().put("status", "success").put("workflow_runs", out)
                }

                "rerun_workflow" -> {
                    val code = ghPost("https://api.github.com/repos/${repoFullName.trim()}/actions/runs/${workflowOrRunId.trim()}/rerun", token, "{}")
                    JSONObject().put("status", if (code in 200..299) "success" else "error")
                        .put("message", "GitHub Actions rerun HTTP status: $code")
                }

                else -> JSONObject().put("status", "error")
                    .put("message", "Supported actions: list_repos, latest_commits, workflow_runs, rerun_workflow.")
            }
        } catch (e: Exception) {
            JSONObject().put("status", "error").put("message", "GitHub API error: ${e.message}")
        }
    }

    private fun ghGet(url: String, token: String): String {
        val req = Request.Builder()
            .url(url)
            .header("Authorization", "Bearer $token")
            .header("Accept", "application/vnd.github+json")
            .build()
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw IllegalStateException("HTTP ${resp.code}")
            return resp.body?.string().orEmpty()
        }
    }

    private fun ghPost(url: String, token: String, bodyJson: String): Int {
        val req = Request.Builder()
            .url(url)
            .header("Authorization", "Bearer $token")
            .header("Accept", "application/vnd.github+json")
            .post(bodyJson.toRequestBody("application/json".toMediaType()))
            .build()
        client.newCall(req).execute().use { return it.code }
    }
}
