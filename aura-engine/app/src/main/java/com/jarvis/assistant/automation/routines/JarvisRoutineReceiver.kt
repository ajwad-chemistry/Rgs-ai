package com.jarvis.assistant.automation.routines

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.content.ContextCompat
import com.jarvis.assistant.background.JarvisConversationService

/**
 * Receives scheduled daily routine alarms and device reboot broadcasts,
 * reschedules the next day's alarm, and wakes [JarvisConversationService] to execute the routine.
 */
class JarvisRoutineReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action == Intent.ACTION_BOOT_COMPLETED) {
            JarvisRoutineManager.rescheduleAllDailyRoutines(context)
            return
        }

        if (action == JarvisRoutineManager.ACTION_FIRE_ROUTINE) {
            val routineId = intent.getStringExtra(JarvisRoutineManager.EXTRA_ROUTINE_ID).orEmpty()
            val routine = JarvisRoutineManager.loadRoutines(context).firstOrNull { it.id == routineId && it.enabled }
                ?: return

            // Schedule tomorrow's alarm immediately
            if (routine.triggerType == "daily_time") {
                JarvisRoutineManager.scheduleNextDailyAlarm(context, routine)
            }

            Log.i("JarvisRoutineReceiver", "Firing autonomous routine '${routine.title}': ${routine.promptCommand}")
            val svcIntent = Intent(context, JarvisConversationService::class.java).apply {
                this.action = JarvisConversationService.ACTION_EXECUTE_ROUTINE
                putExtra(JarvisConversationService.EXTRA_ROUTINE_PROMPT, routine.promptCommand)
                putExtra(JarvisConversationService.EXTRA_ROUTINE_TITLE, routine.title)
            }
            try {
                ContextCompat.startForegroundService(context, svcIntent)
            } catch (e: Exception) {
                Log.e("JarvisRoutineReceiver", "Failed starting service for routine: ${e.message}")
            }
        }
    }
}
