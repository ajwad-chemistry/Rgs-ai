package com.jarvis.assistant.automation.whatsapp

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * Upgrade #12: Scheduled WhatsApp & Auto-Pilot SMS Messaging.
 */
object ScheduledMessageManager {
    private const val FILE_NAME = "jarvis_scheduled_messages.json"
    const val ACTION_FIRE_SCHEDULED_MSG = "com.jarvis.assistant.ACTION_FIRE_SCHEDULED_MSG"

    @Synchronized
    fun handleCommand(
        context: Context,
        action: String,
        channel: String,
        recipient: String,
        message: String,
        delayMinutes: Int,
        hour: Int,
        minute: Int
    ): JSONObject {
        return when (action.trim().lowercase(Locale.ROOT)) {
            "add", "schedule", "create" -> {
                if (recipient.isBlank() || message.isBlank()) {
                    return JSONObject().put("status", "error").put("message", "Recipient and message are required.")
                }
                val triggerAt = computeTriggerEpoch(delayMinutes, hour, minute)
                val id = (System.currentTimeMillis() % 900_000L + 10_000L).toInt()
                val ch = if (channel.lowercase(Locale.ROOT).contains("sms")) "sms" else "whatsapp"
                val arr = readAll(context)
                val item = JSONObject().apply {
                    put("id", id)
                    put("channel", ch)
                    put("recipient", recipient.trim())
                    put("message", message.trim())
                    put("trigger_at", triggerAt)
                }
                arr.put(item)
                saveAll(context, arr)
                armAlarm(context, id, triggerAt)
                val fmt = SimpleDateFormat("HH:mm", Locale.getDefault())
                JSONObject().apply {
                    put("status", "success")
                    put("scheduled_id", id)
                    put("scheduled_time", fmt.format(Date(triggerAt)))
                    put("message", "Scheduled $ch message to '${recipient.trim()}' for ${fmt.format(Date(triggerAt))}.")
                }
            }

            "list", "status" -> {
                val arr = readAll(context)
                JSONObject().apply {
                    put("status", "success")
                    put("count", arr.length())
                    put("items", arr)
                    put("message", "Total scheduled messages: ${arr.length()}.")
                }
            }

            "clear", "cancel_all" -> {
                val arr = readAll(context)
                for (i in 0 until arr.length()) {
                    cancelAlarm(context, arr.getJSONObject(i).optInt("id"))
                }
                saveAll(context, JSONArray())
                JSONObject().put("status", "success").put("message", "All scheduled messages cancelled.")
            }

            else -> JSONObject().put("status", "error").put("message", "Use action: schedule, list, or clear.")
        }
    }

    @Synchronized
    fun popDueItem(context: Context, id: Int): JSONObject? {
        val arr = readAll(context)
        val remaining = JSONArray()
        var found: JSONObject? = null
        for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            if (o.optInt("id") == id && found == null) {
                found = o
            } else {
                remaining.put(o)
            }
        }
        saveAll(context, remaining)
        return found
    }

    @Synchronized
    fun rescheduleAfterBoot(context: Context) {
        val now = System.currentTimeMillis()
        val arr = readAll(context)
        for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            val t = o.optLong("trigger_at")
            if (t > now) {
                armAlarm(context, o.optInt("id"), t)
            }
        }
    }

    private fun computeTriggerEpoch(delayMinutes: Int, hour: Int, minute: Int): Long {
        val now = System.currentTimeMillis()
        if (delayMinutes > 0) {
            return now + delayMinutes * 60_000L
        }
        if (hour in 0..23 && minute in 0..59) {
            val cal = Calendar.getInstance().apply {
                set(Calendar.HOUR_OF_DAY, hour)
                set(Calendar.MINUTE, minute)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
            }
            if (cal.timeInMillis <= now) {
                cal.add(Calendar.DAY_OF_YEAR, 1)
            }
            return cal.timeInMillis
        }
        return now + 5 * 60_000L
    }

    private fun armAlarm(context: Context, id: Int, triggerAt: Long) {
        try {
            val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val pi = buildPendingIntent(context, id)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !am.canScheduleExactAlarms()) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
            } else {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
            }
        } catch (_: Exception) {}
    }

    private fun cancelAlarm(context: Context, id: Int) {
        try {
            val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            am.cancel(buildPendingIntent(context, id))
        } catch (_: Exception) {}
    }

    private fun buildPendingIntent(context: Context, id: Int): PendingIntent {
        val intent = Intent(context, ScheduledMessageReceiver::class.java).apply {
            action = ACTION_FIRE_SCHEDULED_MSG
            putExtra("scheduled_msg_id", id)
        }
        return PendingIntent.getBroadcast(
            context,
            id,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun readAll(context: Context): JSONArray {
        return try {
            val f = File(context.filesDir, FILE_NAME)
            if (!f.exists()) JSONArray() else JSONArray(f.readText())
        } catch (_: Exception) {
            JSONArray()
        }
    }

    private fun saveAll(context: Context, arr: JSONArray) {
        try {
            File(context.filesDir, FILE_NAME).writeText(arr.toString())
        } catch (_: Exception) {}
    }
}
