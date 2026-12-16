package com.jarvis.assistant.intelligence

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Upgrade #64: Personal Knowledge Graph ("JARVIS Second-Brain — People, Projects, Promises & Udhaar").
 *
 * Stores structured `(subject -> relation -> target/note)` triples locally on device and supports
 * multi-hop entity traversal so JARVIS remembers who works on what project, promises made,
 * money lent/borrowed, and key dates!
 */
object PersonalKnowledgeGraph {
    private const val GRAPH_FILE = "jarvis_knowledge_graph.json"

    @Synchronized
    fun handleCommand(
        context: Context,
        action: String,
        subject: String,
        relation: String,
        targetOrNote: String
    ): JSONObject {
        val act = action.trim().lowercase(Locale.ROOT)
        return when (act) {
            "remember", "add", "link", "upsert" -> {
                if (subject.isBlank() || targetOrNote.isBlank()) {
                    return JSONObject().put("status", "error")
                        .put("message", "Both subject and target_or_note are required.")
                }
                val rel = relation.ifBlank { "related_to" }.trim()
                val edges = loadEdges(context)
                val updated = JSONArray()
                val subKey = subject.trim()

                // Deduplicate exact same (subject, relation, target)
                for (i in 0 until edges.length()) {
                    val e = edges.getJSONObject(i)
                    val same = e.optString("subject").equals(subKey, ignoreCase = true) &&
                        e.optString("relation").equals(rel, ignoreCase = true) &&
                        e.optString("target").equals(targetOrNote.trim(), ignoreCase = true)
                    if (!same) updated.put(e)
                }

                val stamp = SimpleDateFormat("dd MMM yyyy HH:mm", Locale.getDefault()).format(Date())
                updated.put(JSONObject().apply {
                    put("subject", subKey)
                    put("relation", rel)
                    put("target", targetOrNote.trim())
                    put("updated_at", stamp)
                })
                saveEdges(context, updated)

                JSONObject().apply {
                    put("status", "success")
                    put("total_knowledge_links", updated.length())
                    put("message", "Linked in Second-Brain Graph: [$subKey] --($rel)--> [${targetOrNote.trim()}].")
                }
            }

            "query", "recall", "search" -> {
                val q = subject.ifBlank { targetOrNote }.trim().lowercase(Locale.ROOT)
                val edges = loadEdges(context)
                val direct = JSONArray()
                val relatedEntities = HashSet<String>()

                for (i in 0 until edges.length()) {
                    val e = edges.getJSONObject(i)
                    val s = e.optString("subject")
                    val r = e.optString("relation")
                    val t = e.optString("target")
                    if (q.isEmpty() ||
                        s.lowercase(Locale.ROOT).contains(q) ||
                        r.lowercase(Locale.ROOT).contains(q) ||
                        t.lowercase(Locale.ROOT).contains(q)
                    ) {
                        direct.put(e)
                        relatedEntities.add(s.lowercase(Locale.ROOT))
                        relatedEntities.add(t.lowercase(Locale.ROOT))
                    }
                }

                // 2nd-hop connected facts
                val secondHop = JSONArray()
                if (q.isNotEmpty() && relatedEntities.isNotEmpty()) {
                    for (i in 0 until edges.length()) {
                        val e = edges.getJSONObject(i)
                        val sLow = e.optString("subject").lowercase(Locale.ROOT)
                        if (sLow != q && relatedEntities.contains(sLow) && secondHop.length() < 10) {
                            secondHop.put(e)
                        }
                    }
                }

                JSONObject().apply {
                    put("status", "success")
                    put("query", q)
                    put("direct_facts", direct)
                    put("connected_2nd_hop_facts", secondHop)
                }
            }

            "remove", "forget" -> {
                val q = subject.trim().lowercase(Locale.ROOT)
                val edges = loadEdges(context)
                val kept = JSONArray()
                var removed = 0
                for (i in 0 until edges.length()) {
                    val e = edges.getJSONObject(i)
                    val match = e.optString("subject").lowercase(Locale.ROOT).contains(q) &&
                        (relation.isBlank() || e.optString("relation").equals(relation, ignoreCase = true))
                    if (match) removed++ else kept.put(e)
                }
                saveEdges(context, kept)
                JSONObject().put("status", "success").put("removed_links", removed)
            }

            else -> {
                val edges = loadEdges(context)
                JSONObject().put("status", "success").put("total_links", edges.length()).put("recent_links", edges)
            }
        }
    }

    private fun loadEdges(context: Context): JSONArray {
        return try {
            val f = File(context.filesDir, GRAPH_FILE)
            if (!f.exists()) JSONArray() else JSONArray(f.readText())
        } catch (_: Exception) {
            JSONArray()
        }
    }

    private fun saveEdges(context: Context, arr: JSONArray) {
        try {
            val trimmed = JSONArray()
            val start = (arr.length() - 999).coerceAtLeast(0)
            for (i in start until arr.length()) trimmed.put(arr.getJSONObject(i))
            File(context.filesDir, GRAPH_FILE).writeText(trimmed.toString())
        } catch (_: Exception) {}
    }
}
