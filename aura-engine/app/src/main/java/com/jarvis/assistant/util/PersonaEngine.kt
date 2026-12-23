package com.jarvis.assistant.util

import com.jarvis.assistant.data.preferences.AppPreferences
import org.json.JSONObject
import java.util.Locale

/**
 * Upgrade #35: Custom Persona & Neural Voice Switch (JARVIS, FRIDAY, Desi Dost, Detective, Senior Architect).
 */
object PersonaEngine {

    fun switchPersona(personaName: String, prefs: AppPreferences): JSONObject {
        val norm = when (val low = personaName.trim().lowercase(Locale.ROOT)) {
            "friday", "f.r.i.d.a.y" -> {
                prefs.edgeTtsVoice = "en-GB-SoniaNeural"
                "friday"
            }
            "desi", "desi_dost", "dost", "bhai" -> {
                prefs.edgeTtsVoice = "ur-PK-AsadNeural"
                "desi_dost"
            }
            "detective", "sherlock" -> {
                prefs.edgeTtsVoice = "en-GB-RyanNeural"
                "detective"
            }
            "architect", "coder", "developer" -> {
                prefs.edgeTtsVoice = "en-US-GuyNeural"
                "architect"
            }
            else -> {
                if (low == "status") {
                    return JSONObject().put("status", "success").put("active_persona", prefs.activePersonaId)
                }
                prefs.edgeTtsVoice = "auto"
                "jarvis"
            }
        }
        prefs.activePersonaId = norm
        return JSONObject().apply {
            put("status", "success")
            put("active_persona", norm)
            put("edge_voice", prefs.edgeTtsVoice)
            put("message", "Switched active persona to '${norm.uppercase(Locale.ROOT)}'.")
        }
    }

    fun getActiveDirective(prefs: AppPreferences): String {
        return when (prefs.activePersonaId) {
            "friday" -> "\n[ACTIVE PERSONA: F.R.I.D.A.Y. — crisp, witty Stark tactical female AI assistant. Address user as Boss/Sir.]\n"
            "desi_dost" -> "\n[ACTIVE PERSONA: Desi Dost — warm, energetic Urdu/Hindi Hinglish best friend ('Bhai / Dost' vibe), witty yet super helpful.]\n"
            "detective" -> "\n[ACTIVE PERSONA: Master Detective — razor-sharp deductive reasoning, observant, calm analytical tone.]\n"
            "architect" -> "\n[ACTIVE PERSONA: Principal Software Architect — ultra-precise engineering rigor, zero fluff, clean technical solutions.]\n"
            else -> ""
        }
    }
}
