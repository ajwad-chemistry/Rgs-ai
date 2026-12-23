package com.jarvis.assistant.network

import com.jarvis.assistant.data.preferences.AppPreferences
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import org.json.JSONArray
import org.json.JSONObject

/**
 * Upgrade #33: Multi-Step Web Price Tracker & Comparative Store Scraper.
 */
object MultiSiteWebScraper {

    suspend fun scrapeAndCompare(
        productOrQuery: String,
        urlsCsv: String,
        prefs: AppPreferences
    ): JSONObject = coroutineScope {
        val urls = urlsCsv.split(",", " ", "|")
            .map { it.trim() }
            .filter { it.startsWith("http") }
            .toMutableList()

        if (urls.isEmpty()) {
            val s = LiveWebSearchEngine.searchLive("$productOrQuery price buy specs", "general", prefs)
            val arr = s.optJSONArray("results") ?: JSONArray()
            for (i in 0 until minOf(4, arr.length())) {
                val u = arr.optJSONObject(i)?.optString("url").orEmpty()
                if (u.startsWith("http")) urls.add(u)
            }
        }

        val pages = urls.take(4).map { u ->
            async(Dispatchers.IO) {
                val content = LiveWebSearchEngine.readWebpageUrl(u).optString("content", "").take(2500)
                "STORE_URL: $u\n$content"
            }
        }.awaitAll()

        val ai = MultiProviderAiRouter.simpleTextCompletion(
            systemPrompt = "You are JARVIS Price & Spec Scraper. Extract exact prices, currency, availability, and recommend the best value deal.",
            userPrompt = "Item: $productOrQuery\n\nScraped Pages:\n${pages.joinToString("\n\n---\n\n")}",
            prefs = prefs
        )

        JSONObject().apply {
            put("status", "success")
            put("sites_scraped", urls.size)
            put("comparison", if (ai.success) ai.replyText else pages.joinToString("\n"))
        }
    }
}
