package ai.nayra.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.os.Build
import androidx.core.content.ContextCompat

internal object IrisPcmAudio {
    private const val SAMPLE_RATE_HZ = 16_000
    @Volatile private var activeTrack: AudioTrack? = null
    @Volatile private var playbackThread: Thread? = null

    fun play(bytes: ByteArray, volume: Float): Boolean {
        if (bytes.isEmpty() || bytes.size % 2 != 0 || bytes.size > 1_000_000) return false
        stop()
        val minimum = AudioTrack.getMinBufferSize(
            SAMPLE_RATE_HZ,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
        )
        if (minimum <= 0) return false
        val track = try {
            AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANT)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build(),
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(SAMPLE_RATE_HZ)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build(),
                )
                .setBufferSizeInBytes(maxOf(minimum, bytes.size))
                .setTransferMode(AudioTrack.MODE_STATIC)
                .build()
        } catch (_: Exception) {
            return false
        }
        activeTrack = track
        track.setVolume(volume.coerceIn(0f, 1f))
        playbackThread = Thread({
            try {
                val written = track.write(bytes, 0, bytes.size, AudioTrack.WRITE_BLOCKING)
                if (written > 0 && activeTrack === track) {
                    track.play()
                    val durationMs = (bytes.size / 2L * 1000L / SAMPLE_RATE_HZ).coerceAtMost(35_000L)
                    Thread.sleep(durationMs + 100L)
                }
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
            } catch (_: Exception) {
                // AudioTrack may be released by stop() while a clip is playing.
            } finally {
                if (activeTrack === track) {
                    activeTrack = null
                    runCatching { track.stop() }
                    runCatching { track.release() }
                }
            }
        }, "AuraPcmPlayback").apply { isDaemon = true; start() }
        return true
    }

    fun stop() {
        val priorThread = playbackThread
        playbackThread = null
        priorThread?.interrupt()
        val priorTrack = activeTrack
        activeTrack = null
        if (priorTrack != null) {
            runCatching { priorTrack.pause() }
            runCatching { priorTrack.flush() }
            runCatching { priorTrack.stop() }
            runCatching { priorTrack.release() }
        }
    }

    @SuppressLint("MissingPermission")
    fun route(context: Context, requested: String): Pair<Boolean, String> {
        val route = requested.trim().lowercase()
        if (route !in setOf("earpiece", "speaker", "bluetooth")) return false to "Route must be earpiece, speaker, or bluetooth."
        val manager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            ?: return false to "Audio service is unavailable."
        return try {
            manager.mode = AudioManager.MODE_IN_COMMUNICATION
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                if (route == "bluetooth" && ContextCompat.checkSelfPermission(
                        context,
                        Manifest.permission.BLUETOOTH_CONNECT,
                    ) != PackageManager.PERMISSION_GRANTED
                ) return false to "Bluetooth Connect permission is required for this route."

                val desiredType = when (route) {
                    "earpiece" -> AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
                    "speaker" -> AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                    else -> null
                }
                val device = manager.availableCommunicationDevices.firstOrNull { candidate ->
                    if (desiredType != null) candidate.type == desiredType
                    else candidate.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                        candidate.type == AudioDeviceInfo.TYPE_BLE_HEADSET
                } ?: return false to "Requested audio output is not available."
                val applied = manager.setCommunicationDevice(device)
                applied to if (applied) "Audio routed to $route." else "Android rejected the requested audio route."
            } else {
                when (route) {
                    "speaker" -> {
                        manager.stopBluetoothSco()
                        manager.isBluetoothScoOn = false
                        manager.isSpeakerphoneOn = true
                        true to "Audio routed to speaker."
                    }
                    "earpiece" -> {
                        manager.stopBluetoothSco()
                        manager.isBluetoothScoOn = false
                        manager.isSpeakerphoneOn = false
                        true to "Audio routed to earpiece."
                    }
                    else -> {
                        val hasBluetoothOutput = manager.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any {
                            it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO
                        }
                        if (!hasBluetoothOutput) return false to "No Bluetooth audio device is connected."
                        manager.startBluetoothSco()
                        manager.isBluetoothScoOn = true
                        manager.isSpeakerphoneOn = false
                        true to "Bluetooth audio route requested."
                    }
                }
            }
        } catch (_: SecurityException) {
            false to "Bluetooth permission was denied."
        } catch (_: Exception) {
            false to "Android could not change the audio route."
        }
    }

    fun resetRoute(context: Context) {
        val manager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) manager.clearCommunicationDevice()
            @Suppress("DEPRECATION")
            manager.isBluetoothScoOn = false
            @Suppress("DEPRECATION")
            manager.isSpeakerphoneOn = false
            manager.mode = AudioManager.MODE_NORMAL
        }
    }
}
