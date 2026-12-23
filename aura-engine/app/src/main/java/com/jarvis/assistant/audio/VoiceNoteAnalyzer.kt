package com.jarvis.assistant.audio

import android.content.Context
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.os.Environment
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Locale

/**
 * Upgrade #20: WhatsApp Voice-Note & Local Audio Decoder + Whisper/AI Summarizer.
 * Uses Android hardware MediaExtractor + MediaCodec to decode .opus/.ogg/.m4a/.mp3/.wav to 16kHz mono PCM.
 */
object VoiceNoteAnalyzer {

    suspend fun transcribeAndAnalyze(
        context: Context,
        fileQuery: String,
        question: String,
        prefs: AppPreferences
    ): JSONObject = withContext(Dispatchers.IO) {
        val target = locateAudioFile(fileQuery)
            ?: return@withContext JSONObject().put("status", "error")
                .put("message", "Could not find a matching WhatsApp voice note or audio file in storage.")

        val pcm16k = decodeAudioTo16kMonoPcm(target, maxSeconds = 75)
            ?: return@withContext JSONObject().put("status", "error")
                .put("message", "Could not decode audio file '${target.name}'.")

        val transcript = MultiProviderAiRouter.transcribePcm16k(pcm16k, prefs).orEmpty()
        if (transcript.isBlank()) {
            return@withContext JSONObject().put("status", "error")
                .put("message", "Transcription returned empty. Ensure a Groq or OpenAI Whisper key is saved in API Settings.")
        }

        val q = question.ifBlank { "Summarize what the speaker said and translate if needed." }
        val summaryRes = MultiProviderAiRouter.simpleTextCompletion(
            systemPrompt = "You are JARVIS Voice-Note Analyst. Provide the exact transcript summary and answer clearly.",
            userPrompt = "Task: $q\nAudio File: ${target.name}\nTranscript:\n$transcript",
            prefs = prefs
        )
        JSONObject().apply {
            put("status", "success")
            put("file_name", target.name)
            put("transcript", transcript)
            put("analysis", if (summaryRes.success) summaryRes.replyText else transcript)
        }
    }

    private fun locateAudioFile(query: String): File? {
        val extRoot = Environment.getExternalStorageDirectory()
        val candidateDirs = listOf(
            File(extRoot, "Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Voice Notes"),
            File(extRoot, "WhatsApp/Media/WhatsApp Voice Notes"),
            File(extRoot, "Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Audio"),
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC)
        )
        val audioExts = setOf("opus", "ogg", "m4a", "mp3", "wav", "aac", "amr")
        val all = ArrayList<File>()
        for (dir in candidateDirs) {
            if (!dir.exists()) continue
            dir.walkTopDown().maxDepth(3).forEach { f ->
                if (f.isFile && f.extension.lowercase(Locale.ROOT) in audioExts) {
                    all.add(f)
                }
            }
        }
        if (all.isEmpty()) return null
        val q = query.trim().lowercase(Locale.ROOT)
        return if (q.isEmpty() || q.contains("latest") || q.contains("last") || q.contains("recent")) {
            all.maxByOrNull { it.lastModified() }
        } else {
            all.filter { it.name.lowercase(Locale.ROOT).contains(q) }.maxByOrNull { it.lastModified() }
                ?: all.maxByOrNull { it.lastModified() }
        }
    }

    private fun decodeAudioTo16kMonoPcm(file: File, maxSeconds: Int): ByteArray? {
        val extractor = MediaExtractor()
        var codec: MediaCodec? = null
        return try {
            extractor.setDataSource(file.absolutePath)
            var trackIndex = -1
            var format: MediaFormat? = null
            for (i in 0 until extractor.trackCount) {
                val fmt = extractor.getTrackFormat(i)
                val mime = fmt.getString(MediaFormat.KEY_MIME).orEmpty()
                if (mime.startsWith("audio/")) {
                    trackIndex = i
                    format = fmt
                    break
                }
            }
            if (trackIndex < 0 || format == null) return null
            extractor.selectTrack(trackIndex)
            val mime = format.getString(MediaFormat.KEY_MIME) ?: return null
            val sampleRate = if (format.containsKey(MediaFormat.KEY_SAMPLE_RATE)) format.getInteger(MediaFormat.KEY_SAMPLE_RATE) else 48000
            val channels = if (format.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) format.getInteger(MediaFormat.KEY_CHANNEL_COUNT) else 1

            codec = MediaCodec.createDecoderByType(mime)
            codec.configure(format, null, null, 0)
            codec.start()

            val outStream = ByteArrayOutputStream()
            val maxOutBytes = maxSeconds * 16000 * 2
            val info = MediaCodec.BufferInfo()
            var inputDone = false
            var outputDone = false
            val decimateStep = (sampleRate / 16000.0).coerceAtLeast(1.0)
            var sampleCursor = 0.0

            while (!outputDone && outStream.size() < maxOutBytes) {
                if (!inputDone) {
                    val inIdx = codec.dequeueInputBuffer(10_000L)
                    if (inIdx >= 0) {
                        val inBuf = codec.getInputBuffer(inIdx)!!
                        val read = extractor.readSampleData(inBuf, 0)
                        if (read < 0) {
                            codec.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                            inputDone = true
                        } else {
                            codec.queueInputBuffer(inIdx, 0, read, extractor.sampleTime, 0)
                            extractor.advance()
                        }
                    }
                }
                val outIdx = codec.dequeueOutputBuffer(info, 10_000L)
                if (outIdx >= 0) {
                    val outBuf = codec.getOutputBuffer(outIdx)
                    if (outBuf != null && info.size > 0) {
                        outBuf.position(info.offset)
                        outBuf.limit(info.offset + info.size)
                        outBuf.order(ByteOrder.LITTLE_ENDIAN)
                        val shortCount = info.size / 2
                        val frameCount = shortCount / channels.coerceAtLeast(1)
                        val shorts = ShortArray(shortCount)
                        outBuf.asShortBuffer().get(shorts)
                        val mono = ByteBuffer.allocate(frameCount * 2).order(ByteOrder.LITTLE_ENDIAN)
                        while (sampleCursor.toInt() < frameCount) {
                            val idx = sampleCursor.toInt() * channels
                            if (idx < shorts.size) {
                                mono.putShort(shorts[idx])
                            }
                            sampleCursor += decimateStep
                        }
                        sampleCursor -= frameCount.toDouble()
                        if (sampleCursor < 0.0) sampleCursor = 0.0
                        outStream.write(mono.array(), 0, mono.position())
                    }
                    codec.releaseOutputBuffer(outIdx, false)
                    if ((info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                        outputDone = true
                    }
                }
            }
            outStream.toByteArray().takeIf { it.isNotEmpty() }
        } catch (_: Exception) {
            null
        } finally {
            try { codec?.stop() } catch (_: Exception) {}
            try { codec?.release() } catch (_: Exception) {}
            try { extractor.release() } catch (_: Exception) {}
        }
    }
}
