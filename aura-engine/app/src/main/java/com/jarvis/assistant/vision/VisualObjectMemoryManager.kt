package com.jarvis.assistant.vision

import android.content.Context
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Upgrade #38: Visual Object & Place Memory ("Yaad rakhna meri chabi / dawai kahan rakhi hai").
 */
object VisualObjectMemoryManager {
    private const val MEMORY_FILE = "jarvis_visual_object_memory.json"

    suspend fun handleCommand(
        context: Context,
        action: String,
        itemName: String,
        prefs: AppPreferences
    ): JSONObject {
        val act = action.trim().lowercase(Locale.ROOT)
        return when (act) {
            "remember", "save", "capture" -> {
                val jpeg = LiveCameraVisionManager.captureCameraJpeg(context, useFrontCamera = false)
                    ?: return JSONObject().put("status", "error").put("message", "Could not capture back camera photo.")
                val prompt = "Describe the exact location, surface, nearby landmarks, and objects around '${itemName.ifBlank { "this item" }}' in 1-2 crystal-clear sentences so the user can find it later."
                val res = MultiProviderAiRouter.analyzeVisionImage(jpeg, prompt, prefs)
                val desc = if (res.success && res.replyText.isNotBlank()) res.replyText.trim() else "Saved visual snapshot."
                saveEntry(context, itemName.ifBlank { "item" }, desc)
                JSONObject().apply {
                    put("status", "success")
                    put("item", itemName)
                    put("location_description", desc)
                    put("message", "Remembered location for '$itemName': $desc")
                }
            }

            "find", "recall", "where", "list" -> {
                val arr = loadEntries(context)
                val q = itemName.trim().lowercase(Locale.ROOT)
                val matches = JSONArray()
                for (i in (arr.length() - 1) downTo 0) {
                    val o = arr.getJSONObject(i)
                    if (q.isEmpty() ||
                        o.optString("item").lowercase(Locale.ROOT).contains(q) ||
                        o.optString("description").lowercase(Locale.ROOT).contains(q)
                    ) {
                        matches.put(o)
                    }
                }
                JSONObject().apply {
                    put("status", "success")
                    put("matches", matches)
                    put("message", if (matches.length() > 0) matches.getJSONObject(0).optString("description") else "No saved visual memory found for '$itemName'.")
                }
            }

            "clear" -> {
                try { File(context.filesDir, MEMORY_FILE).delete() } catch (_: Exception) {}
                JSONObject().put("status", "success").put("message", "Cleared visual object memories.")
            }

            else -> JSONObject().put("status", "error").put("message", "Use action: remember, find, or clear.")
        }
    }

    @Synchronized
    private fun saveEntry(context: Context, item: String, desc: String) {
        val arr = loadEntries(context)
        val fmt = SimpleDateFormat("dd MMM hh:mm a", Locale.getDefault())
        arr.put(JSONObject().apply {
            put("time", fmt.format(Date()))
            put("item", item)
            put("description", desc)
        })
        File(context.filesDir, MEMORY_FILE).writeText(arr.toString())
    }

    private fun loadEntries(context: Context): JSONArray {
        return try {
            val f = File(context.filesDir, MEMORY_FILE)
            if (!f.exists()) JSONArray() else JSONArray(f.readText())
        } catch (_: Exception) {
            JSONArray()
        }
    }
}
