package com.jarvis.assistant.audio

import android.content.Context
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Upgrade #37: Smart Live Conversation & Call Note-Taker + Action-Item Summarizer.
 */
object ConversationNoteTaker {
    private const val NOTES_FILE = "jarvis_live_meeting_notes.txt"
    private val active = AtomicBoolean(false)

    fun isNoteTaking(): Boolean = active.get()

    @Synchronized
    fun appendUtteranceIfActive(context: Context, speaker: String, text: String) {
        if (!active.get() || text.isBlank()) return
        try {
            val fmt = SimpleDateFormat("HH:mm:ss", Locale.getDefault())
            File(context.filesDir, NOTES_FILE).appendText("[${fmt.format(Date())}] $speaker: ${text.trim()}\n")
        } catch (_: Exception) {}
    }

    suspend fun handleCommand(
        context: Context,
        action: String,
        prefs: AppPreferences
    ): JSONObject {
        return when (action.trim().lowercase(Locale.ROOT)) {
            "start", "on", "record" -> {
                active.set(true)
                JSONObject().put("status", "success").put("recording", true)
                    .put("message", "Live Conversation Note-Taker started.")
            }

            "stop", "summarize", "summary" -> {
                if (action.lowercase(Locale.ROOT) == "stop") active.set(false)
                val raw = try {
                    val f = File(context.filesDir, NOTES_FILE)
                    if (f.exists()) f.readText() else ""
                } catch (_: Exception) { "" }

                if (raw.isBlank()) {
                    return JSONObject().put("status", "success").put("summary", "No conversation transcript recorded yet.")
                }
                val ai = MultiProviderAiRouter.simpleTextCompletion(
                    systemPrompt = "You are JARVIS Executive Note-Taker. Produce Key Points, Decisions, and Action Items.",
                    userPrompt = raw.takeLast(10_000),
                    prefs = prefs
                )
                JSONObject().apply {
                    put("status", "success")
                    put("recording", active.get())
                    put("summary", if (ai.success) ai.replyText else raw.takeLast(1500))
                }
            }

            "clear" -> {
                active.set(false)
                try { File(context.filesDir, NOTES_FILE).delete() } catch (_: Exception) {}
                JSONObject().put("status", "success").put("message", "Cleared recorded conversation notes.")
            }

            else -> JSONObject().put("status", "success").put("recording", active.get())
        }
    }
}
