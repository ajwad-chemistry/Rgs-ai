package com.jarvis.assistant.audio

import android.annotation.SuppressLint
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import android.os.Environment
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.nio.ByteBuffer
import java.util.Locale

/**
 * Upgrade #34: On-Device Hardware Lossless Video & Audio Editor (MediaExtractor + MediaMuxer).
 * Supports `extract_audio` (.m4a), `trim` (start..end seconds), and `mute_video` (strip audio track).
 */
object OnDeviceMediaEditor {

    @SuppressLint("WrongConstant")
    suspend fun editMedia(
        operation: String,
        fileQuery: String,
        startSec: Double,
        endSec: Double
    ): JSONObject = withContext(Dispatchers.IO) {
        val src = findVideoOrAudioFile(fileQuery)
            ?: return@withContext JSONObject().put("status", "error")
                .put("message", "Could not find matching video/audio file in Movies, DCIM, or Downloads.")

        val op = operation.trim().lowercase(Locale.ROOT)
        val outDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS).apply { mkdirs() }
        val stamp = System.currentTimeMillis() % 100_000
        val outExt = if (op == "extract_audio") "m4a" else "mp4"
        val outFile = File(outDir, "JARVIS_${op}_$stamp.$outExt")

        val extractor = MediaExtractor()
        var muxer: MediaMuxer? = null
        return@withContext try {
            extractor.setDataSource(src.absolutePath)
            muxer = MediaMuxer(outFile.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)

            val trackMap = HashMap<Int, Int>()
            for (i in 0 until extractor.trackCount) {
                val fmt = extractor.getTrackFormat(i)
                val mime = fmt.getString(MediaFormat.KEY_MIME).orEmpty()
                val keep = when (op) {
                    "extract_audio" -> mime.startsWith("audio/")
                    "mute_video" -> mime.startsWith("video/")
                    else -> mime.startsWith("video/") || mime.startsWith("audio/")
                }
                if (keep) {
                    extractor.selectTrack(i)
                    trackMap[i] = muxer.addTrack(fmt)
                }
            }
            if (trackMap.isEmpty()) {
                return@withContext JSONObject().put("status", "error").put("message", "No compatible media tracks found in '${src.name}'.")
            }

            muxer.start()
            val startUs = (startSec.coerceAtLeast(0.0) * 1_000_000L).toLong()
            val endUs = if (endSec > startSec) (endSec * 1_000_000L).toLong() else Long.MAX_VALUE
            if (startUs > 0L) {
                extractor.seekTo(startUs, MediaExtractor.SEEK_TO_CLOSEST_SYNC)
            }

            val buf = ByteBuffer.allocate(1024 * 1024)
            val info = MediaCodec.BufferInfo()
            while (true) {
                val trackIdx = extractor.sampleTrackIndex
                if (trackIdx < 0) break
                val pts = extractor.sampleTime
                if (pts > endUs) break
                val size = extractor.readSampleData(buf, 0)
                if (size < 0) break
                val dstTrack = trackMap[trackIdx]
                if (dstTrack != null && pts >= startUs) {
                    info.offset = 0
                    info.size = size
                    info.presentationTimeUs = (pts - startUs).coerceAtLeast(0L)
                    info.flags = extractor.sampleFlags
                    muxer.writeSampleData(dstTrack, buf, info)
                }
                extractor.advance()
            }

            JSONObject().apply {
                put("status", "success")
                put("source_file", src.name)
                put("output_path", outFile.absolutePath)
                put("message", "Saved edited media to Downloads/${outFile.name}.")
            }
        } catch (e: Exception) {
            JSONObject().put("status", "error").put("message", "On-device media edit failed: ${e.message}")
        } finally {
            try { muxer?.stop() } catch (_: Exception) {}
            try { muxer?.release() } catch (_: Exception) {}
            try { extractor.release() } catch (_: Exception) {}
        }
    }

    private fun findVideoOrAudioFile(query: String): File? {
        val dirs = listOf(
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES),
            File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DCIM), "Camera"),
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
        )
        val exts = setOf("mp4", "mkv", "mov", "3gp", "m4a")
        val all = dirs.filter { it.exists() }
            .flatMap { it.walkTopDown().maxDepth(2).filter { f -> f.isFile && f.extension.lowercase(Locale.ROOT) in exts }.toList() }
        if (all.isEmpty()) return null
        val q = query.trim().lowercase(Locale.ROOT)
        return if (q.isEmpty() || q.contains("latest") || q.contains("recent")) {
            all.maxByOrNull { it.lastModified() }
        } else {
            all.filter { it.name.lowercase(Locale.ROOT).contains(q) }.maxByOrNull { it.lastModified() }
                ?: all.maxByOrNull { it.lastModified() }
        }
    }
}
