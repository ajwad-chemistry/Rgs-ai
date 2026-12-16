package com.jarvis.assistant.automation.macros

import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.provider.Settings
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Locale

/**
 * Upgrade #19: Voice Macro Chains ("Gaming Mode", "Night Protocol", "Study Mode", & custom chains).
 */
object VoiceMacroEngine {
    private const val MACRO_FILE = "jarvis_voice_macros.json"

    suspend fun handleCommand(
        context: Context,
        action: String,
        macroName: String,
        stepsCsv: String,
        stepRunner: suspend (String) -> String
    ): JSONObject {
        val act = action.trim().lowercase(Locale.ROOT)
        val nameKey = macroName.trim().lowercase(Locale.ROOT)

        return when (act) {
            "save", "create", "add" -> {
                if (nameKey.isBlank() || stepsCsv.isBlank()) {
                    return JSONObject().put("status", "error").put("message", "Macro name and steps_csv are required.")
                }
                val steps = stepsCsv.split("|", ";", ",").map { it.trim() }.filter { it.isNotEmpty() }
                val map = loadMacros(context)
                map.put(nameKey, JSONArray(steps))
                saveMacros(context, map)
                JSONObject().apply {
                    put("status", "success")
                    put("macro", nameKey)
                    put("steps_count", steps.size)
                    put("message", "Saved Voice Macro '$macroName' with ${steps.size} chained steps.")
                }
            }

            "run", "execute", "trigger" -> {
                val steps = resolveSteps(context, nameKey)
                    ?: return JSONObject().put("status", "error").put("message", "Macro '$macroName' not found.")
                val logs = JSONArray()
                for (s in steps) {
                    val outcome = executeBuiltInOrDelegate(context, s, stepRunner)
                    logs.put("$s -> $outcome")
                }
                JSONObject().apply {
                    put("status", "success")
                    put("macro", macroName)
                    put("executed_steps", logs)
                    put("message", "Executed macro '$macroName' (${steps.size} steps).")
                }
            }

            "delete", "remove" -> {
                val map = loadMacros(context)
                map.remove(nameKey)
                saveMacros(context, map)
                JSONObject().put("status", "success").put("message", "Removed macro '$macroName'.")
            }

            else -> {
                val map = loadMacros(context)
                val names = mutableListOf("gaming mode", "night protocol", "study mode")
                val keys = map.keys()
                while (keys.hasNext()) names.add(keys.next())
                JSONObject().apply {
                    put("status", "success")
                    put("available_macros", JSONArray(names.distinct()))
                }
            }
        }
    }

    private fun resolveSteps(context: Context, nameKey: String): List<String>? {
        val map = loadMacros(context)
        if (map.has(nameKey)) {
            val arr = map.getJSONArray(nameKey)
            return (0 until arr.length()).map { arr.getString(it) }
        }
        return when {
            nameKey.contains("gaming") -> listOf("volume:85", "ringer:vibrate", "brightness:210")
            nameKey.contains("night") || nameKey.contains("sleep") -> listOf("volume:20", "ringer:silent", "brightness:35")
            nameKey.contains("study") || nameKey.contains("focus") -> listOf("ringer:silent", "volume:30")
            else -> null
        }
    }

    private suspend fun executeBuiltInOrDelegate(
        context: Context,
        step: String,
        delegate: suspend (String) -> String
    ): String {
        val low = step.lowercase(Locale.ROOT)
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        return try {
            when {
                low.startsWith("volume:") -> {
                    val pct = low.substringAfter(":").toIntOrNull()?.coerceIn(0, 100) ?: 50
                    val maxVol = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
                    audio.setStreamVolume(AudioManager.STREAM_MUSIC, (maxVol * pct) / 100, 0)
                    "Music volume $pct%"
                }
                low.startsWith("ringer:") -> {
                    when (low.substringAfter(":")) {
                        "silent" -> audio.ringerMode = AudioManager.RINGER_MODE_SILENT
                        "vibrate" -> audio.ringerMode = AudioManager.RINGER_MODE_VIBRATE
                        else -> audio.ringerMode = AudioManager.RINGER_MODE_NORMAL
                    }
                    "Ringer updated"
                }
                low.startsWith("brightness:") -> {
                    val b = low.substringAfter(":").toIntOrNull()?.coerceIn(10, 255) ?: 140
                    if (Settings.System.canWrite(context)) {
                        Settings.System.putInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS, b)
                        "Brightness $b"
                    } else "Skipped brightness (Modify System Settings off)"
                }
                low.startsWith("open:") -> {
                    val q = step.substringAfter(":").trim()
                    val pm = context.packageManager
                    val app = pm.getInstalledApplications(0).firstOrNull {
                        pm.getApplicationLabel(it).toString().contains(q, ignoreCase = true)
                    }
                    if (app != null) {
                        pm.getLaunchIntentForPackage(app.packageName)?.let {
                            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            context.startActivity(it)
                        }
                        "Opened $q"
                    } else "App $q not found"
                }
                else -> delegate(step)
            }
        } catch (e: Exception) {
            "Step warning: ${e.message}"
        }
    }

    private fun loadMacros(context: Context): JSONObject {
        return try {
            val f = File(context.filesDir, MACRO_FILE)
            if (!f.exists()) JSONObject() else JSONObject(f.readText())
        } catch (_: Exception) {
            JSONObject()
        }
    }

    private fun saveMacros(context: Context, obj: JSONObject) {
        try {
            File(context.filesDir, MACRO_FILE).writeText(obj.toString())
        } catch (_: Exception) {}
    }
}
