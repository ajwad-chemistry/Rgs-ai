package com.jarvis.assistant.automation

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Bundle
import android.view.accessibility.AccessibilityNodeInfo
import com.jarvis.assistant.automation.accessibility.JarvisAccessibilityService
import com.jarvis.assistant.data.memory.EncryptedMemoryVault
import com.jarvis.assistant.data.preferences.AppPreferences
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Upgrade #54: Smart 50-Item Clipboard History Vault & 1-Command Screen Form Filler.
 *
 * - Automatically records up to 50 recent clipboard items locally with timestamps and search.
 * - Fills screen registration/checkout input fields (`name, email, phone, city, address, company`)
 *   from encrypted owner profile using `ACTION_SET_TEXT` — **strictly NEVER taps Submit / Pay!**
 */
object SmartClipboardFormFiller {
    private const val VAULT_PROFILE_KEY = "autofill_owner_profile_json"
    private const val CLIP_FILE = "jarvis_clipboard_vault.json"
    private const val MAX_CLIPS = 50

    @Volatile
    private var listenerRegistered = false

    fun ensureClipboardWatcher(context: Context) {
        if (listenerRegistered) return
        try {
            val appCtx = context.applicationContext
            val cm = appCtx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.addPrimaryClipChangedListener {
                try {
                    val text = cm.primaryClip?.getItemAt(0)?.coerceToText(appCtx)?.toString()?.trim().orEmpty()
                    if (text.length in 2..4000) {
                        recordClip(appCtx, text)
                    }
                } catch (_: Exception) {}
            }
            listenerRegistered = true
        } catch (_: Exception) {}
    }

    @Synchronized
    private fun recordClip(context: Context, text: String) {
        val existing = loadClips(context)
        if (existing.length() > 0 && existing.getJSONObject(0).optString("text") == text) return
        val updated = JSONArray()
        val stamp = SimpleDateFormat("dd MMM HH:mm:ss", Locale.getDefault()).format(Date())
        updated.put(JSONObject().put("time", stamp).put("text", text))
        for (i in 0 until existing.length()) {
            val item = existing.getJSONObject(i)
            if (item.optString("text") != text && updated.length() < MAX_CLIPS) {
                updated.put(item)
            }
        }
        try {
            java.io.File(context.filesDir, CLIP_FILE).writeText(updated.toString())
        } catch (_: Exception) {}
    }

    private fun loadClips(context: Context): JSONArray {
        return try {
            val f = java.io.File(context.filesDir, CLIP_FILE)
            if (!f.exists()) JSONArray() else JSONArray(f.readText())
        } catch (_: Exception) {
            JSONArray()
        }
    }

    fun handleCommand(
        context: Context,
        action: String,
        queryOrText: String,
        profileJson: String,
        prefs: AppPreferences
    ): JSONObject {
        ensureClipboardWatcher(context)
        val act = action.trim().lowercase(Locale.ROOT)

        return when (act) {
            "list_clips", "history", "search_clips" -> {
                val all = loadClips(context)
                val q = queryOrText.trim().lowercase(Locale.ROOT)
                val matched = JSONArray()
                for (i in 0 until all.length()) {
                    val obj = all.getJSONObject(i)
                    if (q.isEmpty() || obj.optString("text").lowercase(Locale.ROOT).contains(q)) {
                        matched.put(obj)
                        if (matched.length() >= 15) break
                    }
                }
                JSONObject().apply {
                    put("status", "success")
                    put("total_saved_clips", all.length())
                    put("clips", matched)
                }
            }

            "copy_clip" -> {
                if (queryOrText.isBlank()) {
                    return JSONObject().put("status", "error").put("message", "Text to copy is empty.")
                }
                val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("JARVIS", queryOrText))
                recordClip(context, queryOrText)
                JSONObject().put("status", "success").put("message", "Copied to clipboard and saved in vault.")
            }

            "save_profile" -> {
                if (profileJson.isBlank()) {
                    return JSONObject().put("status", "error")
                        .put("message", "Pass profile_json with keys like full_name, email, phone, city, address, company.")
                }
                val parsed = try { JSONObject(profileJson) } catch (_: Exception) {
                    return JSONObject().put("status", "error").put("message", "Invalid JSON in profile_json.")
                }
                EncryptedMemoryVault.handleVaultCommand("save", VAULT_PROFILE_KEY, parsed.toString(), prefs)
                JSONObject().put("status", "success").put("message", "Encrypted autofill profile saved securely.")
            }

            "autofill_screen", "fill_form" -> autofillActiveScreen(context, prefs)

            "clear_clips" -> {
                try { java.io.File(context.filesDir, CLIP_FILE).delete() } catch (_: Exception) {}
                JSONObject().put("status", "success").put("message", "Cleared clipboard vault.")
            }

            else -> JSONObject().put("status", "error")
                .put("message", "Supported actions: list_clips, search_clips, copy_clip, save_profile, autofill_screen, clear_clips.")
        }
    }

    private fun autofillActiveScreen(context: Context, prefs: AppPreferences): JSONObject {
        val svc = JarvisAccessibilityService.instance
            ?: return JSONObject().put("status", "error").put("message", "Enable JARVIS Accessibility Service first.")
        val root = svc.rootInActiveWindow
            ?: return JSONObject().put("status", "error").put("message", "No active form window detected.")

        val recallRes = EncryptedMemoryVault.handleVaultCommand("recall", VAULT_PROFILE_KEY, "", prefs)
        val savedJsonStr = recallRes.optString("value", "")
        val profile = try {
            if (savedJsonStr.isNotBlank()) JSONObject(savedJsonStr) else JSONObject()
        } catch (_: Exception) { JSONObject() }

        val fullName = profile.optString("full_name").ifBlank { prefs.userName }
        val email = profile.optString("email")
        val phone = profile.optString("phone")
        val city = profile.optString("city")
        val address = profile.optString("address")
        val company = profile.optString("company")

        val filledFields = ArrayList<String>()
        fun traverse(node: AccessibilityNodeInfo?) {
            if (node == null) return
            if (node.isEditable) {
                val label = listOfNotNull(
                    node.hintText?.toString(),
                    node.text?.toString(),
                    node.contentDescription?.toString(),
                    node.viewIdResourceName
                ).joinToString(" ").lowercase(Locale.ROOT)

                // Never touch password/OTP/card/CVV fields!
                val isSensitive = label.contains("password") || label.contains("cvv") || label.contains("otp") || label.contains("pin")
                if (!isSensitive) {
                    val valueToSet = when {
                        (label.contains("email") || label.contains("e-mail")) && email.isNotBlank() -> email
                        (label.contains("phone") || label.contains("mobile") || label.contains("contact") || label.contains("whatsapp")) && phone.isNotBlank() -> phone
                        (label.contains("address") || label.contains("street")) && address.isNotBlank() -> address
                        label.contains("city") && city.isNotBlank() -> city
                        (label.contains("company") || label.contains("organization")) && company.isNotBlank() -> company
                        (label.contains("name") || label.contains("user")) && fullName.isNotBlank() -> fullName
                        else -> ""
                    }
                    if (valueToSet.isNotBlank()) {
                        val args = Bundle().apply {
                            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, valueToSet)
                        }
                        if (node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) {
                            filledFields.add(label.take(28).trim())
                        }
                    }
                }
            }
            for (i in 0 until node.childCount) {
                traverse(node.getChild(i))
            }
        }
        traverse(root)

        return JSONObject().apply {
            put("status", if (filledFields.isNotEmpty()) "success" else "info")
            put("fields_filled_count", filledFields.size)
            put("filled_fields", JSONArray(filledFields))
            put("safety_lock", "Submit/Pay buttons were intentionally NOT clicked — please review and submit manually.")
            put("message", if (filledFields.isNotEmpty()) {
                "Filled ${filledFields.size} form field(s) safely without clicking Submit."
            } else {
                "No matching empty editable fields found (or save your autofill profile first via save_profile)."
            })
        }
    }
}
