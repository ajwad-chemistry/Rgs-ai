package com.jarvis.assistant.security

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.util.Log
import com.jarvis.assistant.JarvisApp
import com.jarvis.assistant.vision.LiveCameraVisionManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Smart Intruder & Anti-Theft Guard ("Don't Touch My Phone" Security)!
 *  1. Monitors 3-axis Accelerometer after a 4-second arming grace period.
 *  2. If someone picks up or moves the phone, silently snaps a Front-Camera Intruder Photo
 *     into `filesDir/intruder_logs/` with timestamp & trigger reason.
 *  3. Optionally blasts a dual-tone emergency siren until disarmed by the owner!
 */
object IntruderDefenseManager {
    private const val TAG = "IntruderDefense"
    private const val GRACE_PERIOD_MS = 4_000L
    private const val TRIGGER_COOLDOWN_MS = 12_000L
    private const val MOTION_THRESHOLD = 3.2f // m/s^2 delta above resting gravity

    private val guardScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    @Volatile
    private var sensorManager: SensorManager? = null
    @Volatile
    private var isMonitoring = false
    @Volatile
    private var armedTimestampMs = 0L
    @Volatile
    private var lastTriggeredMs = 0L
    @Volatile
    private var baselineMag = -1f
    @Volatile
    private var sirenJob: Job? = null

    private var appContextRef: Context? = null

    private val accelListener = object : SensorEventListener {
        override fun onSensorChanged(event: SensorEvent?) {
            if (event == null || !isMonitoring) return
            val now = System.currentTimeMillis()
            if (now - armedTimestampMs < GRACE_PERIOD_MS) return

            val x = event.values[0]
            val y = event.values[1]
            val z = event.values[2]
            val mag = sqrt(x * x + y * y + z * z)

            if (baselineMag < 0f) {
                baselineMag = mag
                return
            }

            val delta = abs(mag - baselineMag)
            baselineMag = baselineMag * 0.92f + mag * 0.08f

            if (delta >= MOTION_THRESHOLD && now - lastTriggeredMs > TRIGGER_COOLDOWN_MS) {
                lastTriggeredMs = now
                val ctx = appContextRef ?: return
                onIntruderDetected(ctx, "Unauthorized phone movement/pick-up detected (delta=${"%.1f".format(delta)})")
            }
        }

        override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
    }

    fun manageSecurityGuard(
        context: Context,
        action: String,
        enableSiren: Boolean? = null
    ): JSONObject {
        val appCtx = context.applicationContext
        val prefs = JarvisApp.instance.preferences
        if (enableSiren != null) {
            prefs.isIntruderSirenEnabled = enableSiren
        }

        return when (action.trim().lowercase(Locale.ROOT)) {
            "arm", "on", "enable", "start" -> {
                startTouchGuard(appCtx)
                prefs.isIntruderGuardArmed = true
                JSONObject().apply {
                    put("status", "success")
                    put("armed", true)
                    put("siren_enabled", prefs.isIntruderSirenEnabled)
                    put(
                        "message",
                        "Anti-Theft Touch Guard ARMED (4-second grace period to place phone down). Any unauthorized touch will snap a front-camera photo${if (prefs.isIntruderSirenEnabled) " and sound the siren" else ""}."
                    )
                }
            }
            "disarm", "off", "disable", "stop", "stop_siren" -> {
                stopTouchGuard()
                stopSiren()
                prefs.isIntruderGuardArmed = false
                JSONObject().apply {
                    put("status", "success")
                    put("armed", false)
                    put("message", "Security Guard disarmed and siren stopped.")
                }
            }
            "snap_now", "capture_intruder" -> {
                guardScope.launch {
                    captureIntruderEvidence(appCtx, "Manual security snapshot requested")
                }
                JSONObject().put("status", "success").put("message", "Capturing front-camera security snapshot.")
            }
            "logs", "list", "status" -> {
                val logs = listIntruderLogs(appCtx)
                JSONObject().apply {
                    put("status", "success")
                    put("armed", isMonitoring)
                    put("siren_enabled", prefs.isIntruderSirenEnabled)
                    put("intruder_events", logs)
                    put("count", logs.length())
                }
            }
            "clear_logs", "clear" -> {
                clearIntruderLogs(appCtx)
                JSONObject().put("status", "success").put("message", "Cleared intruder photos and logs.")
            }
            else -> JSONObject().put("status", "error").put("message", "Use action='arm', 'disarm', 'logs', 'snap_now', or 'clear_logs'.")
        }
    }

    private fun startTouchGuard(appCtx: Context) {
        appContextRef = appCtx
        val sm = appCtx.getSystemService(Context.SENSOR_SERVICE) as? SensorManager ?: return
        val accel = sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) ?: return
        sensorManager = sm
        baselineMag = -1f
        armedTimestampMs = System.currentTimeMillis()
        if (!isMonitoring) {
            isMonitoring = true
            sm.registerListener(accelListener, accel, SensorManager.SENSOR_DELAY_NORMAL)
            Log.i(TAG, "Intruder Touch Guard ARMED")
        }
    }

    fun stopTouchGuard() {
        isMonitoring = false
        try {
            sensorManager?.unregisterListener(accelListener)
        } catch (_: Exception) {}
    }

    fun onIntruderDetected(context: Context, reason: String) {
        Log.w(TAG, "INTRUDER ALERT: $reason")
        val prefs = try { JarvisApp.instance.preferences } catch (_: Exception) { null }
        if (prefs?.isIntruderSirenEnabled == true) {
            startEmergencySiren()
        }
        guardScope.launch {
            captureIntruderEvidence(context.applicationContext, reason)
        }
    }

    private suspend fun captureIntruderEvidence(context: Context, reason: String) {
        val dir = File(context.filesDir, "intruder_logs").apply { mkdirs() }
        val ts = SimpleDateFormat("yyyy-MM-dd_HH-mm-ss", Locale.US).format(Date())
        val photoFile = File(dir, "intruder_$ts.jpg")
        val jpeg = LiveCameraVisionManager.captureCameraJpeg(context, useFrontCamera = true)
        if (jpeg != null && jpeg.isNotEmpty()) {
            try {
                photoFile.writeBytes(jpeg)
            } catch (_: Exception) {}
        }

        val logFile = File(dir, "events.json")
        synchronized(this) {
            val arr = if (logFile.exists()) try { JSONArray(logFile.readText()) } catch (_: Exception) { JSONArray() } else JSONArray()
            arr.put(
                JSONObject().apply {
                    put("timestamp", ts)
                    put("reason", reason)
                    put("photo_saved", photoFile.exists())
                    if (photoFile.exists()) put("photo_path", photoFile.absolutePath)
                }
            )
            logFile.writeText(arr.toString())
        }
    }

    private fun startEmergencySiren() {
        if (sirenJob?.isActive == true) return
        sirenJob = guardScope.launch {
            val sampleRate = 24000
            val chunkSamples = 2400 // 100ms
            val minBuf = AudioTrack.getMinBufferSize(
                sampleRate,
                AudioFormat.CHANNEL_OUT_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            ).coerceAtLeast(chunkSamples * 2)

            var track: AudioTrack? = null
            try {
                track = AudioTrack.Builder()
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ALARM)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build()
                    )
                    .setAudioFormat(
                        AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(sampleRate)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build()
                    )
                    .setBufferSizeInBytes(minBuf)
                    .setTransferMode(AudioTrack.MODE_STREAM)
                    .build()
                track.play()

                var phase = 0.0
                var tick = 0
                val pcm = ByteArray(chunkSamples * 2)
                // Siren auto-stops after 25 seconds so it doesn't run forever if owner is away
                while (isActive && tick < 250) {
                    val freq = if ((tick / 4) % 2 == 0) 880.0 else 1320.0
                    val step = 2.0 * PI * freq / sampleRate
                    for (i in 0 until chunkSamples) {
                        val s = (sin(phase) * 26000.0).toInt()
                        pcm[i * 2] = (s and 0xFF).toByte()
                        pcm[i * 2 + 1] = ((s shr 8) and 0xFF).toByte()
                        phase += step
                    }
                    track.write(pcm, 0, pcm.size)
                    tick++
                }
            } catch (e: Exception) {
                Log.w(TAG, "Siren playback error: ${e.message}")
            } finally {
                try { track?.stop() } catch (_: Exception) {}
                try { track?.release() } catch (_: Exception) {}
            }
        }
    }

    fun stopSiren() {
        sirenJob?.cancel()
        sirenJob = null
    }

    private fun listIntruderLogs(context: Context): JSONArray {
        val logFile = File(File(context.filesDir, "intruder_logs"), "events.json")
        if (!logFile.exists()) return JSONArray()
        return try { JSONArray(logFile.readText()) } catch (_: Exception) { JSONArray() }
    }

    private fun clearIntruderLogs(context: Context) {
        val dir = File(context.filesDir, "intruder_logs")
        dir.listFiles()?.forEach { try { it.delete() } catch (_: Exception) {} }
    }
}
