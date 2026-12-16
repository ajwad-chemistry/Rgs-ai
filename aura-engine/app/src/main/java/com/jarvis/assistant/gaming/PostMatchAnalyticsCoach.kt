package com.jarvis.assistant.gaming

import android.content.Context
import com.jarvis.assistant.automation.accessibility.JarvisAccessibilityService
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Upgrade #51: Post-Match Pro Esports Coach Scorecard, APM & Blunder Analyzer.
 *
 * Analyzes the final match screen + `JarvisProGamingEngine` session telemetry (moves, APM,
 * decision speed) to produce a structured Pro Coach Breakdown & persistent Win-Rate history!
 */
object PostMatchAnalyticsCoach {
    private const val HISTORY_FILE = "jarvis_esports_match_history.json"

    suspend fun handleCommand(
        context: Context,
        action: String,
        gameName: String,
        matchOutcome: String,
        prefs: AppPreferences
    ): JSONObject {
        val act = action.trim().lowercase(Locale.ROOT)

        return when (act) {
            "analyze", "report", "scorecard" -> {
                val engineStatus = JarvisProGamingEngine.getSessionTelemetry()
                val moves = engineStatus.optInt("moves_executed", 0)
                val avgMs = engineStatus.optLong("avg_decision_ms", 0L)
                val durationMin = ((engineStatus.optLong("session_elapsed_sec", 60L)).coerceAtLeast(15L)) / 60.0
                val apm = (moves / durationMin).toInt()

                val jpeg = JarvisAccessibilityService.captureScreenJpeg(80)
                val coachReport = if (jpeg != null) {
                    val prompt = """
                        You are JARVIS Chief Esports Analyst.
                        Examine this post-match / board / game screen along with telemetry:
                        - Game: ${gameName.ifBlank { engineStatus.optString("locked_package", "Mobile Game") }}
                        - Match Outcome Hint: ${matchOutcome.ifBlank { "detect from screen" }}
                        - Moves Executed: $moves | Estimated APM: $apm | Avg Decision Time: ${avgMs}ms
                        Deliver a crisp Esports Post-Match Scorecard:
                        1) Match Result & Pro Rating (/10)
                        2) Best Tactical Play / Strength
                        3) Key Blunder / Area to Improve Next Match
                    """.trimIndent()
                    val vRes = MultiProviderAiRouter.analyzeVisionImage(jpeg, prompt, prefs)
                    if (vRes.success) vRes.replyText else "Moves: $moves, APM: $apm, Avg Decision: ${avgMs}ms."
                } else {
                    "Telemetry Scorecard — Moves: $moves, Estimated APM: $apm, Avg Decision Speed: ${avgMs}ms."
                }

                val recorded = recordMatchEntry(
                    context = context,
                    game = gameName.ifBlank { engineStatus.optString("locked_package", "Game") },
                    outcome = matchOutcome.ifBlank { "analyzed" },
                    moves = moves,
                    apm = apm,
                    avgMs = avgMs
                )

                JSONObject().apply {
                    put("status", "success")
                    put("moves_executed", moves)
                    put("estimated_apm", apm)
                    put("avg_decision_ms", avgMs)
                    put("total_matches_logged", recorded.length())
                    put("coach_report", coachReport)
                }
            }

            "history", "stats", "winrate" -> {
                val arr = loadHistory(context)
                var wins = 0
                var losses = 0
                for (i in 0 until arr.length()) {
                    val res = arr.getJSONObject(i).optString("outcome").lowercase(Locale.ROOT)
                    if (res.contains("win") || res.contains("victory")) wins++
                    else if (res.contains("loss") || res.contains("defeat")) losses++
                }
                val decided = (wins + losses).coerceAtLeast(1)
                val winRatePct = if (wins + losses > 0) (wins * 100) / decided else 0
                JSONObject().apply {
                    put("status", "success")
                    put("total_matches", arr.length())
                    put("wins", wins)
                    put("losses", losses)
                    put("win_rate_percent", winRatePct)
                    put("recent_matches", arr)
                }
            }

            "clear" -> {
                try { File(context.filesDir, HISTORY_FILE).delete() } catch (_: Exception) {}
                JSONObject().put("status", "success").put("message", "Cleared esports match history.")
            }

            else -> JSONObject().put("status", "error").put("message", "Supported actions: analyze, history, clear.")
        }
    }

    @Synchronized
    private fun recordMatchEntry(
        context: Context,
        game: String,
        outcome: String,
        moves: Int,
        apm: Int,
        avgMs: Long
    ): JSONArray {
        val arr = loadHistory(context)
        val fmt = SimpleDateFormat("dd MMM HH:mm", Locale.getDefault())
        val trimmed = JSONArray()
        val start = (arr.length() - 49).coerceAtLeast(0)
        for (i in start until arr.length()) trimmed.put(arr.getJSONObject(i))
        trimmed.put(JSONObject().apply {
            put("time", fmt.format(Date()))
            put("game", game)
            put("outcome", outcome)
            put("moves", moves)
            put("apm", apm)
            put("avg_ms", avgMs)
        })
        try {
            File(context.filesDir, HISTORY_FILE).writeText(trimmed.toString())
        } catch (_: Exception) {}
        return trimmed
    }

    private fun loadHistory(context: Context): JSONArray {
        return try {
            val f = File(context.filesDir, HISTORY_FILE)
            if (!f.exists()) JSONArray() else JSONArray(f.readText())
        } catch (_: Exception) {
            JSONArray()
        }
    }
}
