package com.jarvis.assistant.automation.triggers

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import com.jarvis.assistant.data.preferences.AppPreferences
import org.json.JSONObject
import java.util.Locale
import kotlin.math.sqrt

/**
 * Upgrade #40: Silent Double-Shake Gesture Trigger (wakes JARVIS or halts active Gaming/Coach mode).
 */
class GestureShortcutTriggerManager(
    context: Context,
    private val prefs: AppPreferences,
    private val onDoubleShakeTriggered: (customCommand: String) -> Unit
) : SensorEventListener {

    private val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private var registered = false
    private var firstShakeMs = 0L
    private var lastTriggerMs = 0L

    fun syncRegistration() {
        if (prefs.isShakeTriggerEnabled) start() else stop()
    }

    fun start() {
        if (registered) return
        val accel = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) ?: return
        sensorManager.registerListener(this, accel, SensorManager.SENSOR_DELAY_UI)
        registered = true
    }

    fun stop() {
        if (!registered) return
        try {
            sensorManager.unregisterListener(this)
        } catch (_: Exception) {}
        registered = false
    }

    override fun onSensorChanged(event: SensorEvent?) {
        event ?: return
        if (!prefs.isShakeTriggerEnabled) return
        val gx = event.values[0] / SensorManager.GRAVITY_EARTH
        val gy = event.values[1] / SensorManager.GRAVITY_EARTH
        val gz = event.values[2] / SensorManager.GRAVITY_EARTH
        val gForce = sqrt(gx * gx + gy * gy + gz * gz)
        if (gForce > 2.65f) {
            val now = System.currentTimeMillis()
            if (now - lastTriggerMs < 2500L) return
            if (now - firstShakeMs in 180L..900L) {
                lastTriggerMs = now
                firstShakeMs = 0L
                onDoubleShakeTriggered(prefs.shakeCustomCommand)
            } else {
                firstShakeMs = now
            }
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}

    companion object {
        fun configure(action: String, customCommand: String, prefs: AppPreferences): JSONObject {
            return when (action.trim().lowercase(Locale.ROOT)) {
                "on", "enable" -> {
                    prefs.isShakeTriggerEnabled = true
                    if (customCommand.isNotBlank()) prefs.shakeCustomCommand = customCommand
                    JSONObject().put("status", "success").put("message", "Double-Shake Gesture Trigger enabled.")
                }
                "off", "disable" -> {
                    prefs.isShakeTriggerEnabled = false
                    JSONObject().put("status", "success").put("message", "Double-Shake Gesture Trigger disabled.")
                }
                else -> JSONObject().apply {
                    put("status", "success")
                    put("enabled", prefs.isShakeTriggerEnabled)
                    put("custom_command", prefs.shakeCustomCommand)
                }
            }
        }
    }
}
