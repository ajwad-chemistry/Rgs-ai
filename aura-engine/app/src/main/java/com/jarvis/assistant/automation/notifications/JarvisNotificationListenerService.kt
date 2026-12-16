package com.jarvis.assistant.automation.notifications

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import com.jarvis.assistant.automation.accessibility.JarvisAccessibilityService
import com.jarvis.assistant.automation.secretary.JarvisSecretaryManager
import com.jarvis.assistant.util.ActivityLauncherHelper
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.CopyOnWriteArrayList

data class CapturedNotificationItem(
    val key: String,
    val packageName: String,
    val appLabel: String,
    val title: String,
    val text: String,
    val timestamp: Long
)

/**
 * Live Notification & OTP Intelligence Listener ported from Classic JARVIS InboxService.
 * Captures incoming WhatsApp, Telegram, Instagram, Gmail, and SMS notifications in real time
 * and automatically extracts 4–8 digit verification OTPs for autonomous signup/login flows.
 */
class JarvisNotificationListenerService : NotificationListenerService() {

    companion object {
        private const val TAG = "JarvisNotifListener"
        private const val MAX_ITEMS = 45

        @Volatile
        private var connected = false

        @Volatile
        var instance: JarvisNotificationListenerService? = null
            private set

        fun getActiveStatusBarNotifications(): List<StatusBarNotification> {
            return try {
                instance?.activeNotifications?.toList().orEmpty()
            } catch (_: Exception) {
                emptyList()
            }
        }

        private val recentItems = CopyOnWriteArrayList<CapturedNotificationItem>()
        private val otpRegex = Regex("\\b(\\d{4,8})\\b")
        private val otpContextRegex = Regex(
            "(?i)\\b(otp|code|verification|verify|passcode|pin|login|sign\\s*in|sign\\s*up|security\\s*code)\\b"
        )

        fun isListenerEnabled(context: Context): Boolean {
            if (connected) return true
            val flat = Settings.Secure.getString(
                context.contentResolver,
                "enabled_notification_listeners"
            ) ?: return false
            val cn = ComponentName(context, JarvisNotificationListenerService::class.java).flattenToString()
            return flat.contains(cn)
        }

        fun openNotificationAccessSettings(context: Context): Boolean {
            return try {
                val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                ActivityLauncherHelper.startActivitySafely(context, intent)
            } catch (e: Exception) {
                false
            }
        }

        fun getLatestNotifications(filterApp: String? = null, limit: Int = 8): List<CapturedNotificationItem> {
            val q = filterApp?.trim()?.lowercase(Locale.ROOT).orEmpty()
            return recentItems
                .filter { item ->
                    q.isEmpty() ||
                        item.appLabel.lowercase(Locale.ROOT).contains(q) ||
                        item.packageName.lowercase(Locale.ROOT).contains(q) ||
                        item.title.lowercase(Locale.ROOT).contains(q)
                }
                .take(limit.coerceIn(1, 25))
        }

        fun formatNotificationsSummary(context: Context, filterApp: String? = null, otpOnly: Boolean = false): String {
            if (otpOnly) {
                val otp = JarvisAccessibilityService.getRecentOtp()
                if (otp != null) {
                    return "Latest verification OTP code detected: $otp"
                }
                val matchItem = recentItems.firstOrNull {
                    otpContextRegex.containsMatchIn("${it.title} ${it.text}") && otpRegex.containsMatchIn(it.text)
                }
                if (matchItem != null) {
                    val code = otpRegex.find(matchItem.text)?.groupValues?.getOrNull(1)
                    if (!code.isNullOrBlank()) {
                        return "OTP code from ${matchItem.appLabel} (${matchItem.title}): $code"
                    }
                }
                return if (isListenerEnabled(context)) {
                    "No recent OTP verification code found in notifications."
                } else {
                    "Notification Access is not enabled yet. Enable Notification Access for JARVIS to read SMS/app OTPs automatically."
                }
            }

            if (!isListenerEnabled(context) && recentItems.isEmpty()) {
                return "Notification Access permission is not enabled yet. Ask the user if they want to open Notification Access settings."
            }

            val items = getLatestNotifications(filterApp, limit = 8)
            if (items.isEmpty()) {
                return if (filterApp.isNullOrBlank()) {
                    "No unread notifications right now."
                } else {
                    "No recent notifications found for '$filterApp'."
                }
            }
            val fmt = SimpleDateFormat("HH:mm", Locale.getDefault())
            return items.joinToString("\n") { n ->
                "[${fmt.format(Date(n.timestamp))}] ${n.appLabel} — ${n.title}: ${n.text}"
            }
        }
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        instance = this
        connected = true
        try {
            activeNotifications?.forEach { ingestNotification(it, isLivePost = false) }
        } catch (e: Exception) {
            Log.w(TAG, "Initial activeNotifications scan failed: ${e.message}")
        }
    }

    override fun onListenerDisconnected() {
        connected = false
        instance = null
        super.onListenerDisconnected()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn != null) ingestNotification(sbn, isLivePost = true)
    }

    private fun ingestNotification(sbn: StatusBarNotification, isLivePost: Boolean) {
        try {
            val pkg = sbn.packageName ?: return
            if (pkg == packageName || pkg == "android" || pkg == "com.android.systemui") return

            val extras = sbn.notification?.extras ?: return
            val title = (extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)
                ?: extras.getCharSequence(Notification.EXTRA_TITLE))?.toString()?.trim().orEmpty()
            val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT)
                ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString()?.trim().orEmpty()
            if (title.isEmpty() && text.isEmpty()) return

            val appLabel = try {
                val ai = packageManager.getApplicationInfo(pkg, 0)
                packageManager.getApplicationLabel(ai).toString()
            } catch (_: Exception) {
                pkg.substringAfterLast('.')
            }

            if (isLivePost) {
                JarvisSecretaryManager.onNotificationReceived(applicationContext, sbn, appLabel, title, text)
                com.jarvis.assistant.intelligence.PersonalExpenseAccountant.onBankNotificationCandidate(
                    applicationContext,
                    pkg,
                    title,
                    text
                )
            }

            if (sbn.isOngoing) return

            // Auto-extract OTP for seamless website/app signup & verification!
            val combined = "$title $text"
            if (otpContextRegex.containsMatchIn(combined)) {
                val otpMatch = otpRegex.find(text) ?: otpRegex.find(combined)
                val code = otpMatch?.groupValues?.getOrNull(1)
                if (!code.isNullOrBlank()) {
                    JarvisAccessibilityService.latestExtractedOtp =
                        JarvisAccessibilityService.ExtractedOtp(code, System.currentTimeMillis(), pkg)
                    Log.i(TAG, "Captured live OTP code from $appLabel")
                }
            }

            recentItems.removeAll { it.title == title && it.text == text && it.packageName == pkg }
            recentItems.add(
                0,
                CapturedNotificationItem(
                    key = sbn.key ?: "$pkg:${sbn.postTime}",
                    packageName = pkg,
                    appLabel = appLabel,
                    title = title,
                    text = text.take(280),
                    timestamp = if (sbn.postTime > 0) sbn.postTime else System.currentTimeMillis()
                )
            )
            while (recentItems.size > MAX_ITEMS) {
                recentItems.removeAt(recentItems.lastIndex)
            }
        } catch (e: Exception) {
            Log.w(TAG, "ingestNotification error: ${e.message}")
        }
    }
}
