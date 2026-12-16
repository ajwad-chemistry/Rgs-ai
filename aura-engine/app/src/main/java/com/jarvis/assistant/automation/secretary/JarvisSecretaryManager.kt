package com.jarvis.assistant.automation.secretary

import android.app.Notification
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.service.notification.StatusBarNotification
import android.util.Log
import com.jarvis.assistant.JarvisApp
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

/**
 * WhatsApp / Telegram / Instagram / SMS & Call Auto-Secretary Mode!
 * When enabled ("Jarvis Secretary Mode on karo"), JARVIS:
 *  1. Automatically sends a polite, non-spamming smart reply (with 10-min per-sender cooldown)
 *     to incoming 1-on-1 DMs via Android [android.app.RemoteInput] in the background!
 *  2. Logs all incoming messages & missed/incoming calls into `secretary_logs.json`
 *     so the owner can ask "Mere piche kis ka message ya call aaya?" anytime.
 */
object JarvisSecretaryManager {
    private const val TAG = "JarvisSecretary"
    private const val LOG_FILE = "jarvis_secretary_logs.json"
    private const val SENDER_COOLDOWN_MS = 10 * 60 * 1000L // 10 minutes anti-loop cooldown per sender

    private val messagingPackages = setOf(
        "com.whatsapp",
        "com.whatsapp.w4b",
        "org.telegram.messenger",
        "com.instagram.android",
        "com.facebook.orca",
        "com.google.android.apps.messaging",
        "com.samsung.android.messaging"
    )

    private val callPackages = setOf(
        "com.android.server.telecom",
        "com.google.android.dialer",
        "com.samsung.android.incallui",
        "com.samsung.android.dialer",
        "com.android.incallui"
    )

    private val senderLastRepliedMs = ConcurrentHashMap<String, Long>()
    private val otpGuardRegex = Regex("(?i)\\b(otp|verification|passcode|security code|\\d{4,8})\\b")

    fun manageSecretaryMode(
        context: Context,
        action: String,
        statusReason: String = ""
    ): JSONObject {
        val prefs = JarvisApp.instance.preferences
        return when (action.trim().lowercase(Locale.ROOT)) {
            "on", "enable", "start" -> {
                prefs.isSecretaryModeEnabled = true
                if (statusReason.isNotBlank()) {
                    prefs.secretaryCustomStatus = statusReason.trim()
                }
                JSONObject().apply {
                    put("status", "success")
                    put("secretary_enabled", true)
                    put("busy_reason", prefs.secretaryCustomStatus)
                    put(
                        "message",
                        "Secretary Mode ON (Reason: '${prefs.secretaryCustomStatus}'). Incoming WhatsApp/Telegram/SMS messages will receive a polite auto-reply and be logged for your briefing."
                    )
                }
            }
            "off", "disable", "stop" -> {
                prefs.isSecretaryModeEnabled = false
                val summary = readLogsSummary(context, limit = 10)
                JSONObject().apply {
                    put("status", "success")
                    put("secretary_enabled", false)
                    put("summary_while_away", summary)
                    put("message", "Secretary Mode turned OFF. Summary while you were away: $summary")
                }
            }
            "logs", "summary", "get_logs", "status" -> {
                JSONObject().apply {
                    put("status", "success")
                    put("secretary_enabled", prefs.isSecretaryModeEnabled)
                    put("busy_reason", prefs.secretaryCustomStatus)
                    put("logged_items_count", getLoggedCount(context))
                    put("briefing", readLogsSummary(context, limit = 15))
                }
            }
            "clear", "clear_logs" -> {
                clearLogs(context)
                senderLastRepliedMs.clear()
                JSONObject().put("status", "success").put("message", "Cleared Secretary Mode logs.")
            }
            else -> JSONObject().put("status", "error").put("message", "Use action='on', 'off', 'summary', or 'clear'.")
        }
    }

    fun onNotificationReceived(context: Context, sbn: StatusBarNotification, appLabel: String, title: String, text: String) {
        val prefs = try { JarvisApp.instance.preferences } catch (_: Exception) { return }
        if (!prefs.isSecretaryModeEnabled) return

        val pkg = sbn.packageName ?: return
        val notif = sbn.notification ?: return
        if ((notif.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return

        // 1. Log Incoming / Missed Calls while Secretary Mode is ON
        if (pkg in callPackages || text.contains("Incoming voice call", ignoreCase = true) || text.contains("Missed call", ignoreCase = true)) {
            if ((notif.flags and Notification.FLAG_ONGOING_EVENT) == 0 || text.contains("Missed", ignoreCase = true)) {
                appendLog(
                    context = context,
                    app = appLabel,
                    sender = title,
                    message = text,
                    autoReply = "(Call logged while busy)"
                )
            }
            return
        }

        if (pkg !in messagingPackages) return
        if ((notif.flags and Notification.FLAG_ONGOING_EVENT) != 0) return

        // Skip group chats (usually "Group Name: Sender" or isGroupConversation extra)
        val isGroup = notif.extras?.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION, false) == true ||
            title.contains(" messages", ignoreCase = true)
        if (isGroup) return

        // Skip self messages & OTP codes
        if (title.equals("You", ignoreCase = true) || otpGuardRegex.containsMatchIn(text)) return

        val senderKey = "$pkg|${title.lowercase(Locale.ROOT)}"
        val now = System.currentTimeMillis()
        val lastSent = senderLastRepliedMs[senderKey] ?: 0L
        if (now - lastSent < SENDER_COOLDOWN_MS) {
            // Still log the follow-up message without sending a repetitive auto-reply
            appendLog(context, appLabel, title, text, autoReply = "(Logged silently — reply already sent recently)")
            return
        }

        // Locate RemoteInput direct-reply action
        val replyAction = notif.actions?.firstOrNull { act ->
            act.actionIntent != null && !act.remoteInputs.isNullOrEmpty()
        } ?: return

        val owner = prefs.userName.ifBlank { "Sir" }
        val reason = prefs.secretaryCustomStatus.ifBlank { "busy right now" }
        val replyText = "Assalam-o-Alaikum! $owner is $reason — JARVIS AI Secretary here. Your message has been noted and will be shared shortly. Please mention if it's urgent."

        val sent = sendRemoteInputReply(context, replyAction, replyText)
        if (sent) {
            senderLastRepliedMs[senderKey] = now
            Log.i(TAG, "Secretary auto-replied to '$title' on $appLabel")
        }
        appendLog(
            context = context,
            app = appLabel,
            sender = title,
            message = text,
            autoReply = if (sent) replyText else "(Logged — direct reply unavailable)"
        )
    }

    private fun sendRemoteInputReply(context: Context, action: Notification.Action, replyMessage: String): Boolean {
        return try {
            val remoteInputs = action.remoteInputs ?: return false
            val fillIntent = Intent().addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
            val bundle = Bundle()
            for (ri in remoteInputs) {
                bundle.putCharSequence(ri.resultKey, replyMessage)
            }
            android.app.RemoteInput.addResultsToIntent(remoteInputs, fillIntent, bundle)
            action.actionIntent.send(context, 0, fillIntent)
            true
        } catch (e: PendingIntent.CanceledException) {
            false
        } catch (e: Exception) {
            Log.w(TAG, "Secretary RemoteInput send failed: ${e.message}")
            false
        }
    }

    @Synchronized
    private fun appendLog(context: Context, app: String, sender: String, message: String, autoReply: String) {
        try {
            val file = File(context.filesDir, LOG_FILE)
            val arr = if (file.exists()) JSONArray(file.readText()) else JSONArray()
            val fmt = SimpleDateFormat("HH:mm", Locale.getDefault())
            val entry = JSONObject().apply {
                put("time", fmt.format(Date()))
                put("app", app)
                put("sender", sender)
                put("message", message.take(300))
                put("auto_reply", autoReply.take(200))
            }
            val updated = JSONArray()
            val start = (arr.length() - 39).coerceAtLeast(0)
            for (i in start until arr.length()) {
                updated.put(arr.getJSONObject(i))
            }
            updated.put(entry)
            file.writeText(updated.toString())
        } catch (e: Exception) {
            Log.w(TAG, "Secretary log write error: ${e.message}")
        }
    }

    @Synchronized
    fun readLogsSummary(context: Context, limit: Int = 12): String {
        return try {
            val file = File(context.filesDir, LOG_FILE)
            if (!file.exists()) return "No messages or calls arrived while Secretary Mode was active."
            val arr = JSONArray(file.readText())
            if (arr.length() == 0) return "No messages or calls arrived while Secretary Mode was active."
            val start = (arr.length() - limit).coerceAtLeast(0)
            val lines = mutableListOf<String>()
            for (i in start until arr.length()) {
                val o = arr.getJSONObject(i)
                lines.add("[${o.optString("time")}] ${o.optString("app")} - ${o.optString("sender")}: \"${o.optString("message")}\"")
            }
            lines.joinToString("\n")
        } catch (_: Exception) {
            "No secretary logs available."
        }
    }

    @Synchronized
    fun getLoggedCount(context: Context): Int {
        return try {
            val file = File(context.filesDir, LOG_FILE)
            if (!file.exists()) 0 else JSONArray(file.readText()).length()
        } catch (_: Exception) {
            0
        }
    }

    @Synchronized
    private fun clearLogs(context: Context) {
        try {
            File(context.filesDir, LOG_FILE).delete()
        } catch (_: Exception) {}
    }
}
