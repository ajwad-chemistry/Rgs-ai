package com.jarvis.assistant.gaming

import android.content.Context
import com.jarvis.assistant.automation.accessibility.JarvisAccessibilityService
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Locale

/**
 * Upgrade #44: Auto HUD & Virtual Controller Scanner (Per-Game JSON Control Profile Mapper).
 *
 * Scans any game's HUD once with Vision AI (or lets the user register custom buttons),
 * detects normalized [0..1000] coordinates for `joystick`, `fire`, `attack`, `jump`, `crouch`,
 * `reload`, `heal`, `ultimate`, `nitro`, `brake`, and `map`, and caches them locally so
 * Hybrid Voice Co-Op & Reflex Triggers fire buttons in <30ms with zero cloud delay!
 */
object GameHudControlMapper {
    private const val HUD_FILE = "jarvis_game_hud_profiles.json"

    suspend fun handleCommand(
        context: Context,
        action: String,
        buttonName: String,
        normX: Int,
        normY: Int,
        prefs: AppPreferences
    ): JSONObject {
        val act = action.trim().lowercase(Locale.ROOT)
        val pkg = currentForegroundGamePkg()

        return when (act) {
            "auto_scan", "scan", "calibrate" -> {
                val jpeg = JarvisAccessibilityService.captureScreenJpeg(80)
                    ?: return JSONObject().put("status", "error")
                        .put("message", "Open the game screen first so JARVIS can scan its HUD controls.")

                val prompt = """
                    Scan all visible game HUD controls & virtual buttons on this Android game screen.
                    Coordinates are normalized [0..1000] from top-left (0,0) to bottom-right (1000,1000).
                    Identify any visible controls among: joystick, fire, attack, jump, crouch, reload, heal, ultimate, skill1, skill2, nitro, brake, map, pause.
                    Return STRICT JSON ONLY:
                    {
                      "controls": {
                        "joystick": {"x": 180, "y": 760},
                        "attack": {"x": 860, "y": 780},
                        "jump": {"x": 920, "y": 620},
                        "heal": {"x": 720, "y": 860}
                      }
                    }
                """.trimIndent()

                val res = MultiProviderAiRouter.analyzeVisionImage(jpeg, prompt, prefs)
                if (!res.success) {
                    return JSONObject().put("status", "error").put("message", res.errorMessage ?: "HUD Vision scan failed.")
                }
                val s = res.replyText.indexOf('{')
                val e = res.replyText.lastIndexOf('}')
                if (s < 0 || e <= s) {
                    return JSONObject().put("status", "error").put("message", "Could not parse HUD JSON.")
                }
                val controls = JSONObject(res.replyText.substring(s, e + 1)).optJSONObject("controls") ?: JSONObject()
                saveGameProfile(context, pkg, controls)
                JSONObject().apply {
                    put("status", "success")
                    put("game_package", pkg)
                    put("mapped_buttons_count", controls.length())
                    put("controls", controls)
                    put("message", "Mapped ${controls.length()} HUD controls for '$pkg'. Instant <30ms button triggers ready!")
                }
            }

            "set_button", "save_button" -> {
                val key = buttonName.trim().lowercase(Locale.ROOT)
                if (key.isBlank()) {
                    return JSONObject().put("status", "error").put("message", "Provide button_name (e.g. 'heal', 'nitro', 'ultimate').")
                }
                val all = loadAllProfiles(context)
                val gameObj = all.optJSONObject(pkg) ?: JSONObject()
                gameObj.put(key, JSONObject().put("x", normX.coerceIn(10, 990)).put("y", normY.coerceIn(10, 990)))
                all.put(pkg, gameObj)
                writeAllProfiles(context, all)
                JSONObject().put("status", "success")
                    .put("message", "Saved '$key' at ($normX, $normY) for '$pkg'.")
            }

            "clear" -> {
                writeAllProfiles(context, JSONObject())
                JSONObject().put("status", "success").put("message", "Cleared all saved HUD control profiles.")
            }

            else -> {
                val all = loadAllProfiles(context)
                val current = all.optJSONObject(pkg) ?: JSONObject()
                val games = JSONArray()
                val it = all.keys()
                while (it.hasNext()) games.put(it.next())
                JSONObject().apply {
                    put("status", "success")
                    put("active_package", pkg)
                    put("active_hud_controls", current)
                    put("saved_games", games)
                }
            }
        }
    }

    fun getButtonCoords(context: Context, buttonQuery: String): Pair<Int, Int>? {
        val pkg = currentForegroundGamePkg()
        val all = loadAllProfiles(context)
        val gameObj = all.optJSONObject(pkg) ?: all.optJSONObject("default_game")
        val q = buttonQuery.trim().lowercase(Locale.ROOT)

        if (gameObj != null) {
            val direct = gameObj.optJSONObject(q)
            if (direct != null) {
                return direct.optInt("x", 500) to direct.optInt("y", 500)
            }
            val keys = gameObj.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                if (k.contains(q) || q.contains(k)) {
                    val o = gameObj.optJSONObject(k) ?: continue
                    return o.optInt("x", 500) to o.optInt("y", 500)
                }
            }
        }

        // Smart landscape esports HUD defaults when user hasn't scanned yet
        return when {
            q.contains("heal") || q.contains("med") || q.contains("potion") -> 710 to 855
            q.contains("ult") || q.contains("super") -> 815 to 610
            q.contains("reload") -> 785 to 855
            q.contains("jump") -> 925 to 640
            q.contains("crouch") || q.contains("slide") -> 920 to 845
            q.contains("nitro") || q.contains("boost") -> 885 to 720
            q.contains("attack") || q.contains("fire") || q.contains("shoot") -> 865 to 775
            q.contains("map") -> 900 to 140
            else -> null
        }
    }

    private fun currentForegroundGamePkg(): String {
        val rootPkg = try {
            JarvisAccessibilityService.instance?.rootInActiveWindow?.packageName?.toString().orEmpty()
        } catch (_: Exception) { "" }
        return rootPkg.ifBlank { JarvisAccessibilityService.uiChanges.value.packageName.ifBlank { "default_game" } }
    }

    @Synchronized
    private fun saveGameProfile(context: Context, pkg: String, controls: JSONObject) {
        val all = loadAllProfiles(context)
        all.put(pkg.ifBlank { "default_game" }, controls)
        writeAllProfiles(context, all)
    }

    private fun loadAllProfiles(context: Context): JSONObject {
        return try {
            val f = File(context.filesDir, HUD_FILE)
            if (!f.exists()) JSONObject() else JSONObject(f.readText())
        } catch (_: Exception) {
            JSONObject()
        }
    }

    private fun writeAllProfiles(context: Context, obj: JSONObject) {
        try {
            File(context.filesDir, HUD_FILE).writeText(obj.toString())
        } catch (_: Exception) {}
    }
}
