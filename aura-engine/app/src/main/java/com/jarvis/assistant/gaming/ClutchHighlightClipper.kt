package com.jarvis.assistant.gaming

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import android.os.Environment
import com.jarvis.assistant.automation.accessibility.JarvisAccessibilityService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.ArrayDeque
import java.util.Date
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Upgrade #50: "Jarvis Clip That!" — Rolling Clutch-Moment Replay Buffer & Hardware MP4 Encoder.
 *
 * Keeps a lightweight rolling circular buffer of the last ~20 seconds of gameplay in RAM (~40 JPEG
 * frames, ~3.5 MB total — 100% OOM-safe). When the user says "Jarvis clip that / pichle 20 second
 * save karo", encodes the buffered frames into a real H.264 `.mp4` video in Movies/JARVIS_Highlights!
 */
object ClutchHighlightClipper {
    private const val MAX_BUFFER_FRAMES = 40 // 20 seconds @ 2 FPS
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val buffering = AtomicBoolean(false)
    private var bufferJob: Job? = null
    private val ringLock = Any()
    private val frameRing = ArrayDeque<ByteArray>(MAX_BUFFER_FRAMES + 2)

    fun isBuffering(): Boolean = buffering.get()

    fun stopBuffer(): JSONObject {
        val wasActive = buffering.getAndSet(false)
        bufferJob?.cancel()
        bufferJob = null
        synchronized(ringLock) { frameRing.clear() }
        return JSONObject().apply {
            put("status", "success")
            put("buffering", false)
            put("message", if (wasActive) "Clutch Highlight Rolling Buffer stopped." else "Highlight buffer was already off.")
        }
    }

    suspend fun handleCommand(action: String): JSONObject {
        return when (action.trim().lowercase(Locale.ROOT)) {
            "start", "arm", "on", "enable" -> {
                if (!JarvisAccessibilityService.isRunning()) {
                    return JSONObject().put("status", "error").put("message", "Enable JARVIS Accessibility Service first.")
                }
                if (!buffering.getAndSet(true)) {
                    bufferJob?.cancel()
                    bufferJob = scope.launch {
                        while (isActive && buffering.get()) {
                            val jpeg = JarvisAccessibilityService.captureScreenJpeg(74)
                            if (jpeg != null) {
                                synchronized(ringLock) {
                                    if (frameRing.size >= MAX_BUFFER_FRAMES) {
                                        frameRing.removeFirst()
                                    }
                                    frameRing.addLast(jpeg)
                                }
                            }
                            delay(500L) // 2 FPS smooth tactical replay
                        }
                    }
                }
                JSONObject().apply {
                    put("status", "success")
                    put("buffering", true)
                    put("message", "Rolling 20-second Clutch Highlight Buffer ARMED! Say 'Jarvis clip that' anytime after a big play.")
                }
            }

            "save", "clip", "clip_that", "export" -> {
                val snapshotFrames = synchronized(ringLock) { frameRing.toList() }
                if (snapshotFrames.isEmpty()) {
                    // Grab an immediate burst if buffer wasn't armed beforehand
                    val single = JarvisAccessibilityService.captureScreenJpeg(82)
                        ?: return JSONObject().put("status", "error")
                            .put("message", "Highlight buffer is empty. Say 'Start highlight buffer' before playing or ensure screen is accessible.")
                    return encodeJpegFramesToMp4(listOf(single, single, single, single))
                }
                encodeJpegFramesToMp4(snapshotFrames)
            }

            "stop", "off", "disable" -> stopBuffer()

            else -> {
                val count = synchronized(ringLock) { frameRing.size }
                JSONObject().apply {
                    put("status", "success")
                    put("buffering", buffering.get())
                    put("buffered_frames", count)
                    put("buffered_seconds", count / 2.0)
                }
            }
        }
    }

    private suspend fun encodeJpegFramesToMp4(jpegs: List<ByteArray>): JSONObject = withContext(Dispatchers.IO) {
        val firstBmp = BitmapFactory.decodeByteArray(jpegs[0], 0, jpegs[0].size)
            ?: return@withContext JSONObject().put("status", "error").put("message", "Failed decoding buffered frame.")
        val vidW = (firstBmp.width / 2) * 2
        val vidH = (firstBmp.height / 2) * 2
        firstBmp.recycle()

        val outDir = File(
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES),
            "JARVIS_Highlights"
        ).apply { mkdirs() }
        val stamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
        val outFile = File(outDir, "JARVIS_Clutch_$stamp.mp4")

        var codec: MediaCodec? = null
        var muxer: MediaMuxer? = null
        return@withContext try {
            val format = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, vidW, vidH).apply {
                setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible)
                setInteger(MediaFormat.KEY_BIT_RATE, 2_000_000)
                setInteger(MediaFormat.KEY_FRAME_RATE, 2)
                setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
            }
            codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
            codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            codec.start()

            muxer = MediaMuxer(outFile.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            var trackIndex = -1
            var muxerStarted = false
            val info = MediaCodec.BufferInfo()
            var ptsUs = 0L

            for (i in jpegs.indices) {
                val rawBmp = BitmapFactory.decodeByteArray(jpegs[i], 0, jpegs[i].size) ?: continue
                val scaled = if (rawBmp.width != vidW || rawBmp.height != vidH) {
                    Bitmap.createScaledBitmap(rawBmp, vidW, vidH, true).also { rawBmp.recycle() }
                } else rawBmp
                val yuv = bitmapToNv12(scaled, vidW, vidH)
                scaled.recycle()

                val inIdx = codec.dequeueInputBuffer(15_000L)
                if (inIdx >= 0) {
                    val inBuf = codec.getInputBuffer(inIdx)!!
                    inBuf.clear()
                    val toPut = minOf(inBuf.remaining(), yuv.size)
                    inBuf.put(yuv, 0, toPut)
                    codec.queueInputBuffer(inIdx, 0, toPut, ptsUs, 0)
                    ptsUs += 500_000L // 0.5s per frame (2 FPS)
                }

                while (true) {
                    val outIdx = codec.dequeueOutputBuffer(info, 5_000L)
                    if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                        trackIndex = muxer.addTrack(codec.outputFormat)
                        muxer.start()
                        muxerStarted = true
                    } else if (outIdx >= 0) {
                        val outBuf = codec.getOutputBuffer(outIdx)
                        if (outBuf != null && muxerStarted && info.size > 0 && (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) {
                            outBuf.position(info.offset)
                            outBuf.limit(info.offset + info.size)
                            muxer.writeSampleData(trackIndex, outBuf, info)
                        }
                        codec.releaseOutputBuffer(outIdx, false)
                    } else {
                        break
                    }
                }
            }

            val eosIn = codec.dequeueInputBuffer(10_000L)
            if (eosIn >= 0) {
                codec.queueInputBuffer(eosIn, 0, 0, ptsUs, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
            }
            while (true) {
                val outIdx = codec.dequeueOutputBuffer(info, 10_000L)
                if (outIdx >= 0) {
                    val outBuf = codec.getOutputBuffer(outIdx)
                    if (outBuf != null && muxerStarted && info.size > 0 && (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) {
                        outBuf.position(info.offset)
                        outBuf.limit(info.offset + info.size)
                        muxer.writeSampleData(trackIndex, outBuf, info)
                    }
                    codec.releaseOutputBuffer(outIdx, false)
                    if ((info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) break
                } else break
            }

            JSONObject().apply {
                put("status", "success")
                put("frames_encoded", jpegs.size)
                put("video_path", outFile.absolutePath)
                put("message", "Saved Clutch Highlight MP4 (${jpegs.size} frames) to Movies/JARVIS_Highlights/${outFile.name}!")
            }
        } catch (e: Exception) {
            JSONObject().put("status", "error").put("message", "MP4 highlight encode failed: ${e.message}")
        } finally {
            try { codec?.stop() } catch (_: Exception) {}
            try { codec?.release() } catch (_: Exception) {}
            try { muxer?.stop() } catch (_: Exception) {}
            try { muxer?.release() } catch (_: Exception) {}
        }
    }

    private fun bitmapToNv12(bmp: Bitmap, width: Int, height: Int): ByteArray {
        val argb = IntArray(width * height)
        bmp.getPixels(argb, 0, width, 0, 0, width, height)
        val yuv = ByteArray(width * height * 3 / 2)
        var yIndex = 0
        var uvIndex = width * height
        var idx = 0
        for (j in 0 until height) {
            for (i in 0 until width) {
                val c = argb[idx++]
                val r = (c shr 16) and 0xFF
                val g = (c shr 8) and 0xFF
                val b = c and 0xFF
                val y = ((66 * r + 129 * g + 25 * b + 128) shr 8) + 16
                yuv[yIndex++] = y.coerceIn(0, 255).toByte()
                if (j % 2 == 0 && i % 2 == 0 && uvIndex + 1 < yuv.size) {
                    val u = ((-38 * r - 74 * g + 112 * b + 128) shr 8) + 128
                    val v = ((112 * r - 94 * g - 18 * b + 128) shr 8) + 128
                    yuv[uvIndex++] = u.coerceIn(0, 255).toByte()
                    yuv[uvIndex++] = v.coerceIn(0, 255).toByte()
                }
            }
        }
        return yuv
    }
}
