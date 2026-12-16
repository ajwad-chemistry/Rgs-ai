package com.jarvis.assistant.audio

import android.bluetooth.BluetoothDevice
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import com.jarvis.assistant.automation.secretary.JarvisSecretaryManager
import com.jarvis.assistant.data.preferences.AppPreferences
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Upgrade #27: Bluetooth Earbuds / Car Auto-Cockpit Welcome Briefing.
 */
class BluetoothCockpitManager(
    private val context: Context,
    private val prefs: AppPreferences,
    private val onSpeakBriefing: (String) -> Unit
) {
    private var registered = false
    private var lastAnnounceMs = 0L

    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context, intent: Intent?) {
            if (intent?.action != BluetoothDevice.ACTION_ACL_CONNECTED) return
            if (!prefs.isBluetoothCockpitEnabled) return
            val now = System.currentTimeMillis()
            if (now - lastAnnounceMs < 20_000L) return
            lastAnnounceMs = now

            val battIntent = ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            val batt = battIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
            val timeStr = SimpleDateFormat("hh:mm a", Locale.getDefault()).format(Date())
            val secCount = JarvisSecretaryManager.getLoggedCount(ctx)
            val msgNote = if (secCount > 0) " You have $secCount logged messages in Secretary Mode." else ""
            onSpeakBriefing("Bluetooth audio connected. Time is $timeStr, battery at $batt percent.$msgNote Hands-free cockpit ready, Sir.")
        }
    }

    fun start() {
        if (registered) return
        try {
            context.registerReceiver(receiver, IntentFilter(BluetoothDevice.ACTION_ACL_CONNECTED))
            registered = true
        } catch (_: Exception) {}
    }

    fun stop() {
        if (!registered) return
        try {
            context.unregisterReceiver(receiver)
        } catch (_: Exception) {}
        registered = false
    }

    companion object {
        fun configure(action: String, prefs: AppPreferences): JSONObject {
            return when (action.trim().lowercase(Locale.ROOT)) {
                "on", "enable" -> {
                    prefs.isBluetoothCockpitEnabled = true
                    JSONObject().put("status", "success").put("message", "Bluetooth Auto-Cockpit enabled.")
                }
                "off", "disable" -> {
                    prefs.isBluetoothCockpitEnabled = false
                    JSONObject().put("status", "success").put("message", "Bluetooth Auto-Cockpit disabled.")
                }
                else -> JSONObject().put("status", "success")
                    .put("enabled", prefs.isBluetoothCockpitEnabled)
            }
        }
    }
}
