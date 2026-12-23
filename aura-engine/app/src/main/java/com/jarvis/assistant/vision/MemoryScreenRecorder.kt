package com.jarvis.assistant.vision

import android.content.Context
import android.view.accessibility.AccessibilityNodeInfo
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Upgrade #30: "Jarvis MemoryScreen ON" Continuous Screen Activity Recorder.
 *
 * - Starts when the user says "Jarvis MemoryScreen ON karo".
 * - Silently logs every foreground app, search query typed, and visible headline/content
 *   (strictly skipping `isPassword` nodes for security!).
 * - Automatically STOPS the instant the user says "Hey Jarvis" again!
 * - Recalls full activity timeline when asked "Maine kya-kya search kiya ya dekha tha?".
 */
object MemoryScreenRecorder {
    private const val LOG_FILE = "jarvis_memory_screen_timeline.json"
    private val recording = AtomicBoolean(false)
    private var lastSnapshotSignature = ""
    private var lastCaptureMs = 0L

    fun isRecording(): Boolean = recording.get()

    fun syncFromPrefs(prefs: AppPreferences) {
        recording.set(prefs.isMemoryScreenRecording)
    }

    fun startRecording(prefs: AppPreferences): JSONObject {
        recording.set(true)
        prefs.isMemoryScreenRecording = true
        lastSnapshotSignature = ""
        return JSONObject().apply {
            put("status", "success")
            put("recording", true)
            put("message", "MemoryScreen ON! Recording everything you open, search, and view until you say 'Hey Jarvis' again.")
        }
    }

    fun stopRecording(prefs: AppPreferences): JSONObject {
        val wasActive = recording.getAndSet(false)
        prefs.isMemoryScreenRecording = false
        return JSONObject().apply {
            put("status", "success")
            put("recording", false)
            put("was_recording", wasActive)
            put("message", "MemoryScreen recording stopped. Ask 'Maine kya-kya kiya tha?' anytime to recall your timeline.")
        }
    }

    @Synchronized
    fun onScreenEvent(context: Context, packageName: String, root: AccessibilityNodeInfo?) {
        if (!recording.get() || root == null) return
        if (packageName == "com.android.systemui" || packageName == "com.jarvis.assistant") return
        val now = System.currentTimeMillis()
        if (now - lastCaptureMs < 1_800L) return

        val snippets = ArrayList<String>(14)
        collectSafeVisibleSnippets(root, snippets)
        if (snippets.isEmpty()) return

        val appLabel = try {
            val pm = context.packageManager
            pm.getApplicationLabel(pm.getApplicationInfo(packageName, 0)).toString()
        } catch (_: Exception) {
            packageName.substringAfterLast('.')
        }

        val summaryLine = snippets.distinct().take(8).joinToString(" | ").take(360)
        val sig = "$packageName::$summaryLine"
        if (sig == lastSnapshotSignature) return
        lastSnapshotSignature = sig
        lastCaptureMs = now

        try {
            val file = File(context.filesDir, LOG_FILE)
            val arr = if (file.exists()) JSONArray(file.readText()) else JSONArray()
            val fmt = SimpleDateFormat("HH:mm:ss", Locale.getDefault())
            val item = JSONObject().apply {
                put("time", fmt.format(Date(now)))
                put("app", appLabel)
                put("package", packageName)
                put("details", summaryLine)
            }
            val trimmed = JSONArray()
            val start = (arr.length() - 199).coerceAtLeast(0)
            for (i in start until arr.length()) {
                trimmed.put(arr.getJSONObject(i))
            }
            trimmed.put(item)
            file.writeText(trimmed.toString())
        } catch (_: Exception) {}
    }

    private fun collectSafeVisibleSnippets(node: AccessibilityNodeInfo, out: MutableList<String>) {
        if (out.size >= 14) return
        if (node.isPassword) return // Never log password inputs!
        val text = node.text?.toString()?.trim().orEmpty()
        if (text.length in 2..120) {
            if (node.isEditable || node.isFocused) {
                out.add("Typed/Searched: \"$text\"")
            } else {
                out.add(text)
            }
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            collectSafeVisibleSnippets(child, out)
            if (out.size >= 14) break
        }
    }

    suspend fun handleCommand(
        context: Context,
        action: String,
        question: String,
        prefs: AppPreferences
    ): JSONObject {
        return when (action.trim().lowercase(Locale.ROOT)) {
            "start", "on", "record" -> startRecording(prefs)
            "stop", "off" -> stopRecording(prefs)
            "clear" -> {
                try { File(context.filesDir, LOG_FILE).delete() } catch (_: Exception) {}
                JSONObject().put("status", "success").put("message", "MemoryScreen activity history cleared.")
            }
            else -> {
                val rawTimeline = readRawTimeline(context, limit = 60)
                if (rawTimeline.isBlank()) {
                    return JSONObject().put("status", "success")
                        .put("recording", recording.get())
                        .put("summary", "MemoryScreen timeline is currently empty.")
                }
                val q = question.ifBlank { "Summarize every app I opened, what I searched, and what I viewed chronologically." }
                val ai = MultiProviderAiRouter.simpleTextCompletion(
                    systemPrompt = "You are JARVIS MemoryScreen Recall Engine. Summarize the user's recorded screen timeline accurately in clear Hinglish/English.",
                    userPrompt = "Question: $q\n\nRecorded Screen Timeline:\n$rawTimeline",
                    prefs = prefs
                )
                JSONObject().apply {
                    put("status", "success")
                    put("recording", recording.get())
                    put("summary", if (ai.success) ai.replyText else rawTimeline)
                }
            }
        }
    }

    private fun readRawTimeline(context: Context, limit: Int): String {
        return try {
            val f = File(context.filesDir, LOG_FILE)
            if (!f.exists()) return ""
            val arr = JSONArray(f.readText())
            if (arr.length() == 0) return ""
            val start = (arr.length() - limit).coerceAtLeast(0)
            buildString {
                for (i in start until arr.length()) {
                    val o = arr.getJSONObject(i)
                    append("[${o.optString("time")}] ${o.optString("app")}: ${o.optString("details")}\n")
                }
            }
        } catch (_: Exception) {
            ""
        }
    }
}
