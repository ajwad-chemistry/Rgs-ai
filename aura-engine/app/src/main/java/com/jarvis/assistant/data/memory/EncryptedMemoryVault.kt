package com.jarvis.assistant.data.memory

import com.jarvis.assistant.data.preferences.AppPreferences
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/**
 * Upgrade #28: Permanent AES-256 Encrypted Memory Vault (backed by EncryptedSharedPreferences).
 */
object EncryptedMemoryVault {

    @Synchronized
    fun handleVaultCommand(
        action: String,
        label: String,
        secretValue: String,
        prefs: AppPreferences
    ): JSONObject {
        val vault = readVault(prefs)
        val act = action.trim().lowercase(Locale.ROOT)
        val key = label.trim().lowercase(Locale.ROOT)

        return when (act) {
            "save", "store", "set" -> {
                if (key.isBlank() || secretValue.isBlank()) {
                    return JSONObject().put("status", "error").put("message", "Both label and value are required.")
                }
                vault.put(key, secretValue.trim())
                prefs.permanentVaultEncryptedJson = vault.toString()
                JSONObject().put("status", "success").put("message", "Stored '$label' inside AES-256 Encrypted Vault.")
            }

            "get", "recall", "search" -> {
                val exact = vault.optString(key, "")
                if (exact.isNotEmpty()) {
                    return JSONObject().put("status", "success").put("label", key).put("value", exact)
                }
                val matches = JSONObject()
                val it = vault.keys()
                while (it.hasNext()) {
                    val k = it.next()
                    if (k.contains(key)) matches.put(k, vault.optString(k))
                }
                JSONObject().put("status", "success").put("matches", matches)
            }

            "delete", "remove" -> {
                vault.remove(key)
                prefs.permanentVaultEncryptedJson = vault.toString()
                JSONObject().put("status", "success").put("message", "Removed '$label' from Encrypted Vault.")
            }

            else -> {
                val labels = JSONArray()
                val it = vault.keys()
                while (it.hasNext()) labels.put(it.next())
                JSONObject().put("status", "success").put("saved_labels", labels)
            }
        }
    }

    private fun readVault(prefs: AppPreferences): JSONObject {
        val raw = prefs.permanentVaultEncryptedJson
        if (raw.isBlank()) return JSONObject()
        return try {
            JSONObject(raw)
        } catch (_: Exception) {
            JSONObject()
        }
    }
}
