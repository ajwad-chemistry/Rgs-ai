package com.jarvis.assistant.automation.routines

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Calendar
import java.util.Locale
import java.util.UUID

data class ScheduledRoutine(
    val id: String = UUID.randomUUID().toString().take(8),
    val title: String,
    val triggerType: String, // "daily_time", "battery_low", "charger_connected"
    val hour: Int = 7,
    val minute: Int = 0,
    val batteryThreshold: Int = 15,
    val promptCommand: String,
    val enabled: Boolean = true
)

/**
 * Scheduled Autonomous Routines & Device Trigger Automation Engine!
 * Supports:
 *  - Daily Time Routines (e.g. 07:00 AM morning briefing: news, weather, WhatsApp, gold/crypto)
 *  - Event Triggers (`battery_low` <= threshold, `charger_connected`)
 */
object JarvisRoutineManager {
    private const val TAG = "JarvisRoutines"
    private const val FILE_NAME = "jarvis_scheduled_routines.json"
    const val ACTION_FIRE_ROUTINE = "com.jarvis.assistant.ACTION_FIRE_ROUTINE"
    const val EXTRA_ROUTINE_ID = "extra_routine_id"

    private var lastBatteryTriggerMs = 0L
    private var lastChargerTriggerMs = 0L

    @Synchronized
    fun loadRoutines(context: Context): MutableList<ScheduledRoutine> {
        val f = File(context.filesDir, FILE_NAME)
        if (!f.exists()) return mutableListOf()
        return try {
            val arr = JSONArray(f.readText())
            val list = ArrayList<ScheduledRoutine>(arr.length())
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                list.add(
                    ScheduledRoutine(
                        id = o.optString("id", UUID.randomUUID().toString().take(8)),
                        title = o.optString("title", "JARVIS Routine"),
                        triggerType = o.optString("triggerType", "daily_time"),
                        hour = o.optInt("hour", 7).coerceIn(0, 23),
                        minute = o.optInt("minute", 0).coerceIn(0, 59),
                        batteryThreshold = o.optInt("batteryThreshold", 15).coerceIn(5, 95),
                        promptCommand = o.optString("promptCommand", ""),
                        enabled = o.optBoolean("enabled", true)
                    )
                )
            }
            list.filter { it.promptCommand.isNotBlank() }.toMutableList()
        } catch (e: Exception) {
            Log.w(TAG, "Failed reading routines: ${e.message}")
            mutableListOf()
        }
    }

    @Synchronized
    fun saveRoutines(context: Context, routines: List<ScheduledRoutine>) {
        val arr = JSONArray()
        for (r in routines) {
            arr.put(
                JSONObject().apply {
                    put("id", r.id)
                    put("title", r.title)
                    put("triggerType", r.triggerType)
                    put("hour", r.hour)
                    put("minute", r.minute)
                    put("batteryThreshold", r.batteryThreshold)
                    put("promptCommand", r.promptCommand)
                    put("enabled", r.enabled)
                }
            )
        }
        File(context.filesDir, FILE_NAME).writeText(arr.toString())
    }

    fun manageRoutines(
        context: Context,
        action: String,
        title: String = "Routine",
        triggerType: String = "daily_time",
        hour: Int = 7,
        minute: Int = 0,
        batteryThreshold: Int = 15,
        promptCommand: String = "",
        routineIdOrTitle: String = ""
    ): JSONObject {
        val act = action.trim().lowercase(Locale.ROOT)
        val list = loadRoutines(context)

        return when (act) {
            "add", "create", "schedule" -> {
                if (promptCommand.isBlank()) {
                    return JSONObject().put("status", "error").put("message", "prompt_command cannot be empty.")
                }
                val normTrigger = when {
                    triggerType.contains("battery", ignoreCase = true) -> "battery_low"
                    triggerType.contains("charg", ignoreCase = true) -> "charger_connected"
                    else -> "daily_time"
                }
                val routine = ScheduledRoutine(
                    title = title.ifBlank { "JARVIS Routine" },
                    triggerType = normTrigger,
                    hour = hour.coerceIn(0, 23),
                    minute = minute.coerceIn(0, 59),
                    batteryThreshold = batteryThreshold.coerceIn(5, 95),
                    promptCommand = promptCommand.trim(),
                    enabled = true
                )
                list.add(routine)
                saveRoutines(context, list)
                if (normTrigger == "daily_time") {
                    scheduleNextDailyAlarm(context, routine)
                }
                val timeStr = String.format(Locale.US, "%02d:%02d", routine.hour, routine.minute)
                JSONObject().apply {
                    put("status", "success")
                    put("routine_id", routine.id)
                    put("trigger", normTrigger)
                    put(
                        "message",
                        when (normTrigger) {
                            "battery_low" -> "Scheduled battery trigger (<=${routine.batteryThreshold}%): '${routine.title}'."
                            "charger_connected" -> "Scheduled charger-connected trigger: '${routine.title}'."
                            else -> "Scheduled daily autonomous routine '${routine.title}' at $timeStr."
                        }
                    )
                }
            }
            "list", "get" -> {
                val arr = JSONArray()
                list.forEach { r ->
                    arr.put(
                        JSONObject().apply {
                            put("id", r.id)
                            put("title", r.title)
                            put("trigger", r.triggerType)
                            put("time", String.format(Locale.US, "%02d:%02d", r.hour, r.minute))
                            put("battery_threshold", r.batteryThreshold)
                            put("command", r.promptCommand)
                            put("enabled", r.enabled)
                        }
                    )
                }
                JSONObject().put("status", "success").put("count", list.size).put("routines", arr)
            }
            "delete", "remove" -> {
                val q = routineIdOrTitle.trim().lowercase(Locale.ROOT)
                val toRemove = list.filter {
                    it.id.equals(q, true) || (q.isNotEmpty() && it.title.lowercase(Locale.ROOT).contains(q))
                }
                toRemove.forEach { cancelAlarm(context, it) }
                list.removeAll(toRemove.toSet())
                saveRoutines(context, list)
                JSONObject().put("status", "success").put("removed", toRemove.size)
                    .put("message", "Removed ${toRemove.size} routine(s).")
            }
            "clear" -> {
                list.forEach { cancelAlarm(context, it) }
                saveRoutines(context, emptyList())
                JSONObject().put("status", "success").put("message", "Cleared all scheduled routines.")
            }
            else -> JSONObject().put("status", "error").put("message", "Use action='add', 'list', 'delete', or 'clear'.")
        }
    }

    fun rescheduleAllDailyRoutines(context: Context) {
        val list = loadRoutines(context)
        for (r in list) {
            if (r.enabled && r.triggerType == "daily_time") {
                scheduleNextDailyAlarm(context, r)
            }
        }
    }

    fun scheduleNextDailyAlarm(context: Context, routine: ScheduledRoutine) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val cal = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, routine.hour)
            set(Calendar.MINUTE, routine.minute)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
            if (timeInMillis <= System.currentTimeMillis() + 5_000L) {
                add(Calendar.DAY_OF_YEAR, 1)
            }
        }
        val pi = buildPendingIntent(context, routine)
        try {
            val canExact = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) am.canScheduleExactAlarms() else true
            if (canExact) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, cal.timeInMillis, pi)
            } else {
                am.setWindow(AlarmManager.RTC_WAKEUP, cal.timeInMillis, 5 * 60_000L, pi)
            }
            Log.i(TAG, "Scheduled routine '${routine.title}' for ${cal.time}")
        } catch (e: Exception) {
            Log.w(TAG, "Alarm schedule fallback for '${routine.title}': ${e.message}")
            try { am.set(AlarmManager.RTC_WAKEUP, cal.timeInMillis, pi) } catch (_: Exception) {}
        }
    }

    private fun cancelAlarm(context: Context, routine: ScheduledRoutine) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        try {
            am.cancel(buildPendingIntent(context, routine))
        } catch (_: Exception) {}
    }

    private fun buildPendingIntent(context: Context, routine: ScheduledRoutine): PendingIntent {
        val intent = Intent(context, JarvisRoutineReceiver::class.java).apply {
            action = ACTION_FIRE_ROUTINE
            putExtra(EXTRA_ROUTINE_ID, routine.id)
        }
        val reqCode = (routine.id.hashCode() and 0x7FFFFFFF)
        return PendingIntent.getBroadcast(
            context,
            reqCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    fun checkDeviceTriggers(context: Context, batteryPct: Int, isCharging: Boolean): ScheduledRoutine? {
        val now = System.currentTimeMillis()
        val routines = loadRoutines(context).filter { it.enabled }
        if (routines.isEmpty()) return null

        if (!isCharging && batteryPct in 1..99 && now - lastBatteryTriggerMs > 30 * 60_000L) {
            val hit = routines.firstOrNull { it.triggerType == "battery_low" && batteryPct <= it.batteryThreshold }
            if (hit != null) {
                lastBatteryTriggerMs = now
                return hit
            }
        }

        if (isCharging && now - lastChargerTriggerMs > 30 * 60_000L) {
            val hit = routines.firstOrNull { it.triggerType == "charger_connected" }
            if (hit != null) {
                lastChargerTriggerMs = now
                return hit
            }
        }
        return null
    }
}
