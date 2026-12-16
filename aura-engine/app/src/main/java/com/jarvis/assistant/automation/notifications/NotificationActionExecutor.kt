package com.jarvis.assistant.automation.notifications

import android.app.Notification
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/**
 * Upgrade #25: Smart Notification Button Executor ("Mark as Read", "Approve", "Archive", etc.).
 */
object NotificationActionExecutor {

    fun executeButton(appOrSenderFilter: String, buttonLabelQuery: String): JSONObject {
        val sbns = JarvisNotificationListenerService.getActiveStatusBarNotifications()
        if (sbns.isEmpty()) {
            return JSONObject().put("status", "error").put("message", "No active notifications with action buttons right now.")
        }
        val appQuery = appOrSenderFilter.trim().lowercase(Locale.ROOT)
        val btnQuery = buttonLabelQuery.trim().lowercase(Locale.ROOT)
        val availableButtons = JSONArray()

        for (sbn in sbns) {
            val extras = sbn.notification?.extras
            val title = extras?.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
            val pkg = sbn.packageName.orEmpty()
            if (appQuery.isNotEmpty() &&
                !pkg.lowercase(Locale.ROOT).contains(appQuery) &&
                !title.lowercase(Locale.ROOT).contains(appQuery)
            ) continue

            val actions = sbn.notification?.actions ?: continue
            for (act in actions) {
                val label = act.title?.toString()?.trim().orEmpty()
                if (label.isNotEmpty()) {
                    availableButtons.put("$pkg ($title): [$label]")
                }
                if (btnQuery.isNotEmpty() && label.lowercase(Locale.ROOT).contains(btnQuery) && act.actionIntent != null) {
                    return try {
                        act.actionIntent.send()
                        JSONObject().apply {
                            put("status", "success")
                            put("clicked_button", label)
                            put("notification_title", title)
                            put("message", "Executed notification button '$label' on '$title'.")
                        }
                    } catch (e: Exception) {
                        JSONObject().put("status", "error").put("message", "PendingIntent failed: ${e.message}")
                    }
                }
            }
        }

        return JSONObject().apply {
            put("status", if (btnQuery.isEmpty()) "success" else "error")
            put("available_actions", availableButtons)
            put("message", if (btnQuery.isEmpty()) "Listed active notification buttons." else "No matching button '$buttonLabelQuery' found.")
        }
    }
}
