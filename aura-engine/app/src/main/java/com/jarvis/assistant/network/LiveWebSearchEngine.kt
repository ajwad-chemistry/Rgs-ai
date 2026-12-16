package com.jarvis.assistant.network

import android.util.Log
import androidx.core.text.HtmlCompat
import com.jarvis.assistant.data.preferences.AppPreferences
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import org.xmlpull.v1.XmlPullParser
import org.xmlpull.v1.XmlPullParserFactory
import java.io.StringReader
import java.net.URLDecoder
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

/**
 * 100% Free Real-Time Web Search, Breaking News / Cricket / Crypto / Gold Feed & Webpage Reader!
 *  - Optional Tavily 3-Key rotation if configured
 *  - Zero-Key DuckDuckGo Organic Web Search + Google News Live RSS Feed
 *  - Clean Webpage Text Extractor (`readWebpageUrl`)
 */
object LiveWebSearchEngine {
    private const val TAG = "LiveWebSearch"

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .followRedirects(true)
            .build()
    }

    suspend fun searchLive(
        query: String,
        category: String = "general",
        prefs: AppPreferences
    ): JSONObject = withContext(Dispatchers.IO) {
        val cleanQuery = query.trim()
        if (cleanQuery.isEmpty()) {
            return@withContext JSONObject().put("status", "error").put("message", "Search query cannot be empty.")
        }

        // 1. Optional Tavily AI Search (rotates across up to 3 saved Tavily keys if present)
        for ((slotIdx, tKey) in prefs.getProviderKeys("tavily")) {
            try {
                val payload = JSONObject().apply {
                    put("api_key", tKey)
                    put("query", cleanQuery)
                    put("search_depth", "basic")
                    put("include_answer", true)
                    put("max_results", 6)
                }.toString()
                val req = Request.Builder()
                    .url("https://api.tavily.com/search")
                    .header("Content-Type", "application/json")
                    .post(payload.toRequestBody("application/json; charset=utf-8".toMediaType()))
                    .build()
                httpClient.newCall(req).execute().use { resp ->
                    if (resp.isSuccessful) {
                        val json = JSONObject(resp.body?.string().orEmpty())
                        val answer = json.optString("answer", "")
                        val resArr = json.optJSONArray("results") ?: JSONArray()
                        if (resArr.length() > 0 || answer.isNotBlank()) {
                            return@withContext JSONObject().apply {
                                put("status", "success")
                                put("engine", "Tavily #${slotIdx + 1}")
                                put("query", cleanQuery)
                                if (answer.isNotBlank()) put("direct_answer", answer)
                                put("results", resArr)
                            }
                        }
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "Tavily #${slotIdx + 1} failed: ${e.message}")
            }
        }

        // 2. 100% FREE Zero-Key Live Search (DuckDuckGo Organic + Google News Live RSS)
        val combinedResults = JSONArray()
        val isNewsHeavy = category.equals("news", ignoreCase = true) ||
            cleanQuery.contains(Regex("(?i)\\b(news|score|cricket|match|today|latest|price|rate|gold|bitcoin|btc|weather|pakistan|india|world)\\b"))

        if (isNewsHeavy) {
            fetchGoogleNewsRss(cleanQuery, maxItems = 5).forEach { combinedResults.put(it) }
            fetchDuckDuckGoHtml(cleanQuery, maxItems = 4).forEach { combinedResults.put(it) }
        } else {
            fetchDuckDuckGoHtml(cleanQuery, maxItems = 6).forEach { combinedResults.put(it) }
            if (combinedResults.length() < 3) {
                fetchGoogleNewsRss(cleanQuery, maxItems = 4).forEach { combinedResults.put(it) }
            }
        }

        JSONObject().apply {
            put("status", if (combinedResults.length() > 0) "success" else "empty")
            put("engine", "Free Live Web + News")
            put("query", cleanQuery)
            put("result_count", combinedResults.length())
            put("results", combinedResults)
            if (combinedResults.length() == 0) {
                put("message", "No live web results returned for '$cleanQuery'.")
            }
        }
    }

    suspend fun readWebpageUrl(url: String): JSONObject = withContext(Dispatchers.IO) {
        val cleanUrl = url.trim().let {
            if (!it.startsWith("http://") && !it.startsWith("https://")) "https://$it" else it
        }
        try {
            val req = Request.Builder()
                .url(cleanUrl)
                .header(
                    "User-Agent",
                    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
                )
                .get()
                .build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    return@withContext JSONObject()
                        .put("status", "error")
                        .put("message", "Webpage returned HTTP ${resp.code}")
                }
                val html = resp.body?.string().orEmpty()
                val titleMatch = Regex("(?is)<title[^>]*>(.*?)</title>").find(html)
                val title = titleMatch?.groupValues?.getOrNull(1)?.let { decodeHtmlPlain(it) }.orEmpty().trim()

                val stripped = html
                    .replace(Regex("(?is)<script[^>]*>.*?</script>"), " ")
                    .replace(Regex("(?is)<style[^>]*>.*?</style>"), " ")
                    .replace(Regex("(?is)<noscript[^>]*>.*?</noscript>"), " ")
                    .replace(Regex("(?is)<svg[^>]*>.*?</svg>"), " ")
                val text = decodeHtmlPlain(stripped)
                    .replace(Regex("[ \\t\\x0B\\f\\r]+"), " ")
                    .replace(Regex("\\n{3,}"), "\n\n")
                    .trim()
                    .take(9000)

                JSONObject().apply {
                    put("status", "success")
                    put("url", cleanUrl)
                    put("title", title)
                    put("content", text)
                }
            }
        } catch (e: Exception) {
            JSONObject()
                .put("status", "error")
                .put("url", cleanUrl)
                .put("message", "Failed reading webpage: ${e.message}")
        }
    }

    private fun fetchDuckDuckGoHtml(query: String, maxItems: Int): List<JSONObject> {
        val list = mutableListOf<JSONObject>()
        try {
            val encoded = URLEncoder.encode(query, "UTF-8")
            val req = Request.Builder()
                .url("https://html.duckduckgo.com/html/?q=$encoded")
                .header(
                    "User-Agent",
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
                )
                .get()
                .build()

            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return emptyList()
                val html = resp.body?.string().orEmpty()
                val titleRegex = Regex("(?is)<a[^>]*class=\"[^\"]*result__a[^\"]*\"[^>]*href=\"([^\"]+)\"[^>]*>(.*?)</a>")
                val snippetRegex = Regex("(?is)<a[^>]*class=\"[^\"]*result__snippet[^\"]*\"[^>]*>(.*?)</a>|<div[^>]*class=\"[^\"]*result__snippet[^\"]*\"[^>]*>(.*?)</div>")

                val titles = titleRegex.findAll(html).toList()
                val snippets = snippetRegex.findAll(html).toList()

                for (i in 0 until minOf(maxItems, titles.size)) {
                    val m = titles[i]
                    val rawHref = m.groupValues[1]
                    val realUrl = unwrapDdgRedirect(rawHref)
                    val title = decodeHtmlPlain(m.groupValues[2]).trim()
                    val snipMatch = snippets.getOrNull(i)
                    val rawSnip = snipMatch?.groupValues?.getOrNull(1)?.ifEmpty { snipMatch.groupValues.getOrNull(2).orEmpty() }.orEmpty()
                    val snippet = decodeHtmlPlain(rawSnip).trim()

                    if (title.isNotEmpty()) {
                        list.add(
                            JSONObject().apply {
                                put("source", "web")
                                put("title", title)
                                put("url", realUrl)
                                put("snippet", snippet)
                            }
                        )
                    }
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "DuckDuckGo search error: ${e.message}")
        }
        return list
    }

    private fun fetchGoogleNewsRss(query: String, maxItems: Int): List<JSONObject> {
        val list = mutableListOf<JSONObject>()
        try {
            val encoded = URLEncoder.encode(query, "UTF-8")
            val rssUrl = "https://news.google.com/rss/search?q=$encoded&hl=en&gl=US&ceid=US:en"
            val req = Request.Builder()
                .url(rssUrl)
                .header("User-Agent", "Mozilla/5.0")
                .get()
                .build()

            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return emptyList()
                val xml = resp.body?.string().orEmpty()
                if (xml.isEmpty()) return emptyList()

                val factory = XmlPullParserFactory.newInstance()
                val parser = factory.newPullParser()
                parser.setInput(StringReader(xml))

                var insideItem = false
                var title = ""
                var link = ""
                var pubDate = ""
                var description = ""

                var event = parser.eventType
                while (event != XmlPullParser.END_DOCUMENT && list.size < maxItems) {
                    when (event) {
                        XmlPullParser.START_TAG -> {
                            when (parser.name.lowercase()) {
                                "item" -> {
                                    insideItem = true
                                    title = ""
                                    link = ""
                                    pubDate = ""
                                    description = ""
                                }
                                "title" -> if (insideItem) title = parser.nextText().trim()
                                "link" -> if (insideItem) link = parser.nextText().trim()
                                "pubdate" -> if (insideItem) pubDate = parser.nextText().trim()
                                "description" -> if (insideItem) description = decodeHtmlPlain(parser.nextText()).trim()
                            }
                        }
                        XmlPullParser.END_TAG -> {
                            if (parser.name.equals("item", ignoreCase = true) && insideItem) {
                                insideItem = false
                                if (title.isNotEmpty()) {
                                    list.add(
                                        JSONObject().apply {
                                            put("source", "live_news")
                                            put("title", title)
                                            put("published", pubDate)
                                            put("snippet", description.take(280))
                                            put("url", link)
                                        }
                                    )
                                }
                            }
                        }
                    }
                    event = parser.next()
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Google News RSS error: ${e.message}")
        }
        return list
    }

    private fun unwrapDdgRedirect(href: String): String {
        return try {
            val uddgIdx = href.indexOf("uddg=")
            if (uddgIdx >= 0) {
                val raw = href.substring(uddgIdx + 5).substringBefore("&")
                URLDecoder.decode(raw, "UTF-8")
            } else if (href.startsWith("//")) {
                "https:$href"
            } else {
                href
            }
        } catch (_: Exception) {
            href
        }
    }

    private fun decodeHtmlPlain(html: String): String {
        return try {
            HtmlCompat.fromHtml(html, HtmlCompat.FROM_HTML_MODE_LEGACY).toString()
        } catch (_: Exception) {
            html.replace(Regex("<[^>]+>"), " ")
        }
    }
}
