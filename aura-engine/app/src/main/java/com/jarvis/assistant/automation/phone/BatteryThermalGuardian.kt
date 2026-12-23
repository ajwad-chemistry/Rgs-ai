package com.jarvis.assistant.automation.phone

import android.content.Intent
import android.os.BatteryManager
import com.jarvis.assistant.data.preferences.AppPreferences
import org.json.JSONObject
import java.util.Locale

/**
 * Upgrade #26: Battery 100% Overcharge & 43°C Thermal Overheat Guardian.
 */
object BatteryThermalGuardian {
    private var lastFullAlertMs = 0L
    private var lastHeatAlertMs = 0L

    fun evaluateLiveBatteryEvent(intent: Intent, prefs: AppPreferences): String? {
        if (!prefs.isBatteryGuardianEnabled) return null
        val level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, 100).coerceAtLeast(1)
        val pct = (level * 100) / scale
        val status = intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
        val isCharging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
        val tempC = intent.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) / 10.0
        val now = System.currentTimeMillis()

        if (tempC >= 43.0 && (now - lastHeatAlertMs) > 15 * 60_000L) {
            lastHeatAlertMs = now
            return "Warning Sir, phone temperature has reached $tempC degrees Celsius. Consider unplugging or pausing heavy apps."
        }
        if (pct >= 100 && isCharging && (now - lastFullAlertMs) > 30 * 60_000L) {
            lastFullAlertMs = now
            return "Sir, battery is 100 percent charged. You may unplug the charger to protect battery health."
        }
        return null
    }

    fun configure(action: String, prefs: AppPreferences): JSONObject {
        return when (action.trim().lowercase(Locale.ROOT)) {
            "on", "enable" -> {
                prefs.isBatteryGuardianEnabled = true
                JSONObject().put("status", "success").put("message", "Battery 100% & Overheat Guardian enabled.")
            }
            "off", "disable" -> {
                prefs.isBatteryGuardianEnabled = false
                JSONObject().put("status", "success").put("message", "Battery & Thermal Guardian disabled.")
            }
            else -> JSONObject().put("status", "success")
                .put("enabled", prefs.isBatteryGuardianEnabled)
                .put("message", "Battery Guardian is ${if (prefs.isBatteryGuardianEnabled) "ON" else "OFF"}.")
        }
    }
}
