package com.jarvis.assistant.network

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Environment
import android.os.StatFs
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * Upgrade #16: Live Internet Speed Test, Ping & System X-Ray Diagnostics.
 */
object NetworkSystemDiagnostics {

    private val client = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .build()

    suspend fun runFullXray(context: Context, includeSpeedTest: Boolean = true): JSONObject = withContext(Dispatchers.IO) {
        val pingStart = System.currentTimeMillis()
        var pingMs = -1L
        try {
            val req = Request.Builder().url("https://www.google.com/generate_204").build()
            client.newCall(req).execute().use {
                if (it.isSuccessful || it.code == 204) {
                    pingMs = (System.currentTimeMillis() - pingStart).coerceAtLeast(1L)
                }
            }
        } catch (_: Exception) {}

        var speedMbps = 0.0
        if (includeSpeedTest && pingMs >= 0) {
            try {
                val t0 = System.nanoTime()
                val req = Request.Builder().url("https://speed.cloudflare.com/__down?bytes=1500000").build()
                client.newCall(req).execute().use { resp ->
                    val bytes = resp.body?.bytes()?.size ?: 0
                    val sec = ((System.nanoTime() - t0) / 1_000_000_000.0).coerceAtLeast(0.05)
                    if (bytes > 0) {
                        speedMbps = ((bytes * 8.0) / 1_000_000.0) / sec
                    }
                }
            } catch (_: Exception) {}
        }

        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val mem = ActivityManager.MemoryInfo()
        am.getMemoryInfo(mem)
        val availRamMb = mem.availMem / (1024 * 1024)
        val totalRamMb = mem.totalMem / (1024 * 1024)

        val stat = StatFs(Environment.getDataDirectory().path)
        val freeStorageGb = (stat.availableBytes / (1024.0 * 1024.0 * 1024.0))

        val batt = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = batt?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val tempC = (batt?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) ?: 0) / 10.0

        JSONObject().apply {
            put("status", "success")
            put("ping_ms", pingMs)
            put("download_mbps", String.format(java.util.Locale.US, "%.2f", speedMbps).toDouble())
            put("ram_available_mb", availRamMb)
            put("ram_total_mb", totalRamMb)
            put("free_storage_gb", String.format(java.util.Locale.US, "%.2f", freeStorageGb).toDouble())
            put("battery_percent", level)
            put("battery_temp_c", tempC)
            put(
                "message",
                "Ping: ${pingMs}ms, Speed: ${String.format(java.util.Locale.US, "%.1f", speedMbps)} Mbps, RAM Free: ${availRamMb}/${totalRamMb} MB, Storage Free: ${String.format(java.util.Locale.US, "%.1f", freeStorageGb)} GB, Battery: $level% (${tempC}°C)."
            )
        }
    }
}
