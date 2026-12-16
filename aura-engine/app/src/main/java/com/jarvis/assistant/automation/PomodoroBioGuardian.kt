package com.jarvis.assistant.automation

import com.jarvis.assistant.gaming.JarvisProGamingEngine
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * Upgrade #59: Study/Coding Pomodoro Sprint & 20-20-20 Eye-Strain / Hydration Bio-Guardian.
 *
 * Runs customizable Pomodoro focus sprints (e.g. 25m focus / 5m break) plus gentle eye-rest
 * & water reminders — while automatically suppressing interruptions during active Esports Clutch Mode!
 */
object PomodoroBioGuardian {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val active = AtomicBoolean(false)
    private val completedSprints = AtomicInteger(0)
    private var sprintJob: Job? = null

    @Volatile
    private var currentPhase: String = "Idle"

    fun isActive(): Boolean = active.get()

    fun stopAll(): JSONObject {
        val wasOn = active.getAndSet(false)
        sprintJob?.cancel()
        sprintJob = null
        currentPhase = "Idle"
        return JSONObject().apply {
            put("status", "success")
            put("active", false)
            put("completed_sprints", completedSprints.get())
            put("message", if (wasOn) "Pomodoro & Bio-Guardian stopped." else "Pomodoro & Bio-Guardian was already idle.")
        }
    }

    fun handleCommand(
        action: String,
        focusMinutes: Int,
        breakMinutes: Int,
        cycles: Int,
        onSpeakReminder: (String) -> Unit
    ): JSONObject {
        return when (action.trim().lowercase(Locale.ROOT)) {
            "stop", "off", "disable" -> stopAll()

            "start", "on", "sprint" -> {
                stopAll()
                val fMin = focusMinutes.coerceIn(5, 90)
                val bMin = breakMinutes.coerceIn(2, 30)
                val totalCycles = cycles.coerceIn(1, 8)
                active.set(true)

                sprintJob = scope.launch {
                    for (c in 1..totalCycles) {
                        if (!isActive || !active.get()) break
                        currentPhase = "Focus Sprint #$c ($fMin min)"
                        if (!JarvisProGamingEngine.isAnyEsportsSubsystemRunning()) {
                            onSpeakReminder("Pomodoro Sprint $c started — $fMin minutes deep focus, Sir.")
                        }
                        delay(fMin * 60_000L)
                        if (!isActive || !active.get()) break

                        completedSprints.incrementAndGet()
                        currentPhase = "Bio-Break #$c ($bMin min)"
                        if (!JarvisProGamingEngine.isAnyEsportsSubsystemRunning()) {
                            onSpeakReminder("Sprint $c complete! Take a $bMin minute break, rest your eyes 20 feet away, and drink water.")
                        }
                        delay(bMin * 60_000L)
                    }
                    active.set(false)
                    currentPhase = "Completed"
                }

                JSONObject().apply {
                    put("status", "success")
                    put("active", true)
                    put("focus_minutes", fMin)
                    put("break_minutes", bMin)
                    put("cycles", totalCycles)
                    put("message", "Started $totalCycles Pomodoro sprint(s) (${fMin}m focus / ${bMin}m eye & hydration break).")
                }
            }

            else -> JSONObject().apply {
                put("status", "success")
                put("active", active.get())
                put("phase", currentPhase)
                put("completed_sprints", completedSprints.get())
            }
        }
    }
}
