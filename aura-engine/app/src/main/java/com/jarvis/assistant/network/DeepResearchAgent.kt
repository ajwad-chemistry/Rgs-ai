package com.jarvis.assistant.network

import com.jarvis.assistant.data.preferences.AppPreferences
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import org.json.JSONArray
import org.json.JSONObject

/**
 * Upgrade #23: Deep Multi-Site Research Agent (searches & reads up to 4 websites in parallel).
 */
object DeepResearchAgent {

    suspend fun runDeepResearch(
        topicQuery: String,
        prefs: AppPreferences
    ): JSONObject = coroutineScope {
        val searchRes = LiveWebSearchEngine.searchLive(topicQuery, "general", prefs)
        val resultsArr = searchRes.optJSONArray("results") ?: JSONArray()
        val urls = ArrayList<String>()
        for (i in 0 until minOf(4, resultsArr.length())) {
            val u = resultsArr.optJSONObject(i)?.optString("url").orEmpty()
            if (u.startsWith("http")) urls.add(u)
        }

        val pageExtracts = urls.map { u ->
            async(Dispatchers.IO) {
                val page = LiveWebSearchEngine.readWebpageUrl(u)
                "SOURCE: $u\n${page.optString("content", "").take(2500)}"
            }
        }.awaitAll()

        val corpus = if (pageExtracts.isNotEmpty()) {
            pageExtracts.joinToString("\n\n---\n\n")
        } else {
            searchRes.toString()
        }

        val synthesis = MultiProviderAiRouter.simpleTextCompletion(
            systemPrompt = "You are JARVIS Deep Research Agent. Synthesize multiple web sources into a structured, factual executive report with pros/cons and key numbers.",
            userPrompt = "Research Topic: $topicQuery\n\nMulti-Site Sources:\n$corpus",
            prefs = prefs
        )

        JSONObject().apply {
            put("status", "success")
            put("sources_read", urls.size)
            put("urls", JSONArray(urls))
            put("report", if (synthesis.success) synthesis.replyText else corpus.take(2000))
        }
    }
}
