package com.jarvis.assistant.security

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.sqrt

/**
 * Upgrade #63: Charger-Unplug & Pocket-Snatch Anti-Theft Guard.
 *
 * - Charger Guard: Watches `Intent.ACTION_POWER_DISCONNECTED`. If unplugged in a public space,
 *   gives a 4-second grace countdown for Owner Voice disarm before firing full Emergency Siren!
 * - Pocket Snatch Guard: Watches Proximity (covered -> uncovered) + sharp snatch acceleration spike.
 */
object AntiTheftPocketChargerGuard {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val chargerGuardActive = AtomicBoolean(false)
    private val pocketGuardActive = AtomicBoolean(false)
    private var graceCountdownJob: Job? = null

    private var powerReceiver: BroadcastReceiver? = null
    private var sensorManager: SensorManager? = null
    private var wasCoveredInPocket = false

    private val pocketListener = object : SensorEventListener {
        override fun onSensorChanged(event: SensorEvent?) {
            val ev = event ?: return
            if (!pocketGuardActive.get()) return
            when (ev.sensor.type) {
                Sensor.TYPE_PROXIMITY -> {
                    val maxRange = ev.sensor.maximumRange
                    val dist = ev.values.firstOrNull() ?: maxRange
                    val coveredNow = dist < minOf(2.5f, maxRange)
                    if (wasCoveredInPocket && !coveredNow) {
                        // Phone just pulled out of pocket!
                        wasCoveredInPocket = false
                        triggerGraceCountdown("Phone pulled out of pocket while Pocket Guard active!")
                    } else if (coveredNow) {
                        wasCoveredInPocket = true
                    }
                }
                Sensor.TYPE_ACCELEROMETER -> {
                    val ax = ev.values[0]
                    val ay = ev.values[1]
                    val az = ev.values[2]
                    val mag = sqrt(ax * ax + ay * ay + az * az)
                    if (mag > 27.5f && !wasCoveredInPocket) {
                        triggerGraceCountdown("Sudden snatch motion spike detected!")
                    }
                }
            }
        }

        override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
    }

    @Volatile
    private var appContextRef: Context? = null

    @Volatile
    private var warningSpeaker: ((String) -> Unit)? = null

    fun isAnyGuardArmed(): Boolean = chargerGuardActive.get() || pocketGuardActive.get()

    fun disarmAll(context: Context): JSONObject {
        chargerGuardActive.set(false)
        pocketGuardActive.set(false)
        wasCoveredInPocket = false
        graceCountdownJob?.cancel()
        graceCountdownJob = null
        IntruderDefenseManager.stopSiren()

        val appCtx = context.applicationContext
        try {
            powerReceiver?.let { appCtx.unregisterReceiver(it) }
        } catch (_: Exception) {}
        powerReceiver = null

        try {
            sensorManager?.unregisterListener(pocketListener)
        } catch (_: Exception) {}

        return JSONObject().apply {
            put("status", "success")
            put("charger_guard", false)
            put("pocket_guard", false)
            put("message", "Charger & Pocket Anti-Theft Guards disarmed and siren silenced.")
        }
    }

    fun handleCommand(
        context: Context,
        action: String,
        guardType: String,
        onSpeakAlert: (String) -> Unit
    ): JSONObject {
        val appCtx = context.applicationContext
        appContextRef = appCtx
        warningSpeaker = onSpeakAlert
        val act = action.trim().lowercase(Locale.ROOT)
        val gType = guardType.trim().lowercase(Locale.ROOT)

        return when (act) {
            "disarm", "off", "stop", "disable" -> disarmAll(appCtx)

            "arm", "on", "start", "enable" -> {
                if (gType.contains("charger") || gType == "both") {
                    armChargerReceiver(appCtx)
                }
                if (gType.contains("pocket") || gType.contains("snatch") || gType == "both") {
                    armPocketSensors(appCtx)
                }
                if (!chargerGuardActive.get() && !pocketGuardActive.get()) {
                    armChargerReceiver(appCtx)
                }
                JSONObject().apply {
                    put("status", "success")
                    put("charger_guard", chargerGuardActive.get())
                    put("pocket_guard", pocketGuardActive.get())
                    put("message", "Anti-Theft Guard ARMED (Charger=${chargerGuardActive.get()}, Pocket=${pocketGuardActive.get()}). Say 'Disarm guard' within 4 seconds to silence.")
                }
            }

            else -> JSONObject().apply {
                put("status", "success")
                put("charger_guard", chargerGuardActive.get())
                put("pocket_guard", pocketGuardActive.get())
            }
        }
    }

    private fun armChargerReceiver(appCtx: Context) {
        if (chargerGuardActive.getAndSet(true)) return
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) {
                if (intent?.action == Intent.ACTION_POWER_DISCONNECTED && chargerGuardActive.get()) {
                    triggerGraceCountdown("Charger cable unplugged without authorization!")
                }
            }
        }
        powerReceiver = receiver
        appCtx.registerReceiver(receiver, IntentFilter(Intent.ACTION_POWER_DISCONNECTED))
    }

    private fun armPocketSensors(appCtx: Context) {
        if (pocketGuardActive.getAndSet(true)) return
        wasCoveredInPocket = false
        val sm = appCtx.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        sensorManager = sm
        sm.getDefaultSensor(Sensor.TYPE_PROXIMITY)?.let {
            sm.registerListener(pocketListener, it, SensorManager.SENSOR_DELAY_NORMAL)
        }
        sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)?.let {
            sm.registerListener(pocketListener, it, SensorManager.SENSOR_DELAY_UI)
        }
    }

    private fun triggerGraceCountdown(reason: String) {
        if (graceCountdownJob?.isActive == true) return
        graceCountdownJob = scope.launch {
            warningSpeaker?.invoke("Security Alert! $reason Disarm within 4 seconds!")
            delay(4200L)
            if (isAnyGuardArmed()) {
                val ctx = appContextRef ?: return@launch
                IntruderDefenseManager.onIntruderDetected(ctx, reason)
            }
        }
    }
}
