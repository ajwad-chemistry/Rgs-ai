package com.jarvis.assistant.gaming

import android.app.ActivityManager
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.os.BatteryManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Upgrade #49: Game-Turbo Thermal, Live Ping & Zero-Distraction Performance Booster.
 *
 * Snapshots previous phone settings, activates Priority DND (if granted), sets optimal gaming
 * media volume, trims JVM caches, monitors live Ping (ms) + Battery Temp (°C) + Free RAM (MB),
 * warns on lag/thermal spikes, and cleanly restores original settings when stopped!
 */
object GameTurboOptimizer {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val turboActive = AtomicBoolean(false)
    private var monitorJob: Job? = null

    private var savedInterruptionFilter: Int = NotificationManager.INTERRUPTION_FILTER_ALL
    private var savedRingerMode: Int = AudioManager.RINGER_MODE_NORMAL
    private var savedMusicVol: Int = -1

    @Volatile
    private var latestPingMs: Long = -1L
    @Volatile
    private var latestTempC: Double = 0.0
    @Volatile
    private var latestFreeRamMb: Long = 0L

    private val pingClient = OkHttpClient.Builder()
        .connectTimeout(4, TimeUnit.SECONDS)
        .readTimeout(4, TimeUnit.SECONDS)
        .build()

    fun isTurboOn(): Boolean = turboActive.get()

    fun deactivateTurbo(context: Context): JSONObject {
        val wasActive = turboActive.getAndSet(false)
        monitorJob?.cancel()
        monitorJob = null

        if (wasActive) {
            try {
                val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                if (nm.isNotificationPolicyAccessGranted) {
                    nm.setInterruptionFilter(savedInterruptionFilter)
                }
                val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                am.ringerMode = savedRingerMode
                if (savedMusicVol >= 0) {
                    am.setStreamVolume(AudioManager.STREAM_MUSIC, savedMusicVol, 0)
                }
            } catch (_: Exception) {}
        }

        return JSONObject().apply {
            put("status", "success")
            put("turbo_active", false)
            put("message", if (wasActive) "Game-Turbo deactivated and normal phone audio/DND settings restored." else "Game-Turbo was already off.")
        }
    }

    fun handleCommand(
        context: Context,
        action: String,
        onWarningSpeak: (String) -> Unit
    ): JSONObject {
        val act = action.trim().lowercase(Locale.ROOT)
        return when (act) {
            "off", "stop", "disable", "restore" -> deactivateTurbo(context)

            "on", "start", "enable", "boost" -> {
                val appCtx = context.applicationContext
                if (!turboActive.get()) {
                    try {
                        val nm = appCtx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                        val audio = appCtx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                        savedRingerMode = audio.ringerMode
                        savedMusicVol = audio.getStreamVolume(AudioManager.STREAM_MUSIC)
                        val maxVol = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
                        audio.setStreamVolume(AudioManager.STREAM_MUSIC, ((maxVol * 80) / 100).coerceAtLeast(1), 0)
                        if (nm.isNotificationPolicyAccessGranted) {
                            savedInterruptionFilter = nm.currentInterruptionFilter
                            nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY)
                        }
                    } catch (_: Exception) {}
                }

                System.gc()
                turboActive.set(true)
                monitorJob?.cancel()
                monitorJob = scope.launch {
                    var lastWarnMs = 0L
                    while (isActive && turboActive.get()) {
                        sampleTelemetry(appCtx)
                        val now = System.currentTimeMillis()
                        if ((now - lastWarnMs) > 60_000L) {
                            if (latestTempC >= 42.5) {
                                lastWarnMs = now
                                onWarningSpeak("Game-Turbo alert: phone temperature is $latestTempC degrees.")
                            } else if (latestPingMs > 190L) {
                                lastWarnMs = now
                                onWarningSpeak("Game-Turbo alert: high network ping at $latestPingMs milliseconds.")
                            }
                        }
                        delay(15_000L)
                    }
                }

                sampleTelemetry(appCtx)
                JSONObject().apply {
                    put("status", "success")
                    put("turbo_active", true)
                    put("ping_ms", latestPingMs)
                    put("temp_c", latestTempC)
                    put("free_ram_mb", latestFreeRamMb)
                    put("message", "Game-Turbo Booster ON! Distractions muted, Ping ${latestPingMs}ms, Temp ${latestTempC}°C, Free RAM ${latestFreeRamMb} MB.")
                }
            }

            else -> {
                sampleTelemetry(context)
                JSONObject().apply {
                    put("status", "success")
                    put("turbo_active", turboActive.get())
                    put("ping_ms", latestPingMs)
                    put("temp_c", latestTempC)
                    put("free_ram_mb", latestFreeRamMb)
                }
            }
        }
    }

    private fun sampleTelemetry(context: Context) {
        try {
            val t0 = System.currentTimeMillis()
            pingClient.newCall(Request.Builder().url("https://www.google.com/generate_204").build()).execute().use {
                if (it.isSuccessful || it.code == 204) {
                    latestPingMs = (System.currentTimeMillis() - t0).coerceAtLeast(1L)
                }
            }
        } catch (_: Exception) {
            latestPingMs = -1L
        }
        try {
            val batt = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            latestTempC = (batt?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) ?: 0) / 10.0
            val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            val mi = ActivityManager.MemoryInfo()
            am.getMemoryInfo(mi)
            latestFreeRamMb = mi.availMem / (1024 * 1024)
        } catch (_: Exception) {}
    }
}
