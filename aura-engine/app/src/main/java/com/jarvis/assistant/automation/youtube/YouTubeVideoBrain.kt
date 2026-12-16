package com.jarvis.assistant.automation.youtube

import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * Upgrade #13: YouTube Video Brain (Transcript Extraction & AI Summary / Q&A).
 */
object YouTubeVideoBrain {

    private val client = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .build()

    suspend fun analyzeVideo(
        videoUrlOrId: String,
        question: String,
        prefs: AppPreferences
    ): JSONObject = withContext(Dispatchers.IO) {
        val videoId = extractVideoId(videoUrlOrId)
            ?: return@withContext JSONObject().put("status", "error")
                .put("message", "Could not detect a valid 11-character YouTube video ID from '$videoUrlOrId'.")

        return@withContext try {
            val watchUrl = "https://www.youtube.com/watch?v=$videoId"
            val html = fetchText(watchUrl)
            val title = Regex("""<title>(.*?)</title>""").find(html)?.groupValues?.getOrNull(1)
                ?.replace("- YouTube", "")?.trim().orEmpty()
            val captionUrl = Regex(""""baseUrl":"(https://www\.youtube\.com/api/timedtext[^"]+)"""")
                .find(html)?.groupValues?.getOrNull(1)
                ?.replace("\\u0026", "&")?.replace("\\/", "/")

            val transcriptText = if (!captionUrl.isNullOrBlank()) {
                val xml = fetchText(captionUrl)
                Regex("""<text[^>]*>(.*?)</text>""")
                    .findAll(xml)
                    .map { decodeHtmlEntities(it.groupValues[1]) }
                    .joinToString(" ")
                    .take(12_000)
            } else {
                val desc = Regex(""""shortDescription":"(.*?)"""").find(html)?.groupValues?.getOrNull(1)
                    ?.replace("\\n", "\n").orEmpty()
                desc.take(6_000)
            }

            val q = question.ifBlank { "Summarize the key points and actionable takeaways of this video." }
            val aiRes = MultiProviderAiRouter.simpleTextCompletion(
                systemPrompt = "You are JARVIS YouTube Video Brain. Give a clear, concise, factual answer based on the video transcript/details.",
                userPrompt = "Video Title: $title\nVideo ID: $videoId\nQuestion: $q\n\nTranscript/Details:\n$transcriptText",
                prefs = prefs
            )
            JSONObject().apply {
                put("status", "success")
                put("video_id", videoId)
                put("title", title)
                put("transcript_found", !captionUrl.isNullOrBlank())
                put("summary", if (aiRes.success) aiRes.replyText else transcriptText.take(1200))
            }
        } catch (e: Exception) {
            JSONObject().put("status", "error").put("message", "YouTube analysis failed: ${e.message}")
        }
    }

    private fun extractVideoId(raw: String): String? {
        val trimmed = raw.trim()
        if (Regex("^[a-zA-Z0-9_-]{11}$").matches(trimmed)) return trimmed
        val m = Regex("""(?:v=|youtu\.be/|shorts/)([a-zA-Z0-9_-]{11})""").find(trimmed)
        return m?.groupValues?.getOrNull(1)
    }

    private fun fetchText(url: String): String {
        val req = Request.Builder()
            .url(url)
            .header("User-Agent", "Mozilla/5.0 (Linux; Android 14)")
            .build()
        client.newCall(req).execute().use { resp ->
            return resp.body?.string().orEmpty()
        }
    }

    private fun decodeHtmlEntities(s: String): String =
        s.replace("&amp;", "&")
            .replace("&#39;", "'")
            .replace("&quot;", "\"")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
}
