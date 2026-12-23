package ai.nayra.app

import android.app.Notification
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.service.notification.StatusBarNotification
import android.media.AudioAttributes
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.Manifest
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.util.ArrayDeque
import java.util.Locale
import java.util.concurrent.CopyOnWriteArrayList

internal object IrisPrefs {
    const val FILE = "nayra_settings"
    const val AUTO_START_ON_BOOT = "iris_autostart_on_boot"
    const val CALL_LISTEN_ENABLED = "iris_call_listen_enabled"
    const val CALL_ANNOUNCE = "iris_call_announce"
    const val SOUND_OUTPUT_ENABLED = "iris_sound_output_enabled"
    const val NOTIFICATION_STREAM_ENABLED = "iris_notification_stream_enabled"
    const val NOTIFICATION_READ_ALOUD = "iris_notification_read_aloud"
    const val NOTIFICATION_FILTER = "iris_notification_filter_apps"
}

/** In-process event fanout only. Events and their payloads are never written to disk. */
internal object IrisEventBus {
    private val listeners = CopyOnWriteArrayList<(String, JSONObject) -> Unit>()

    fun subscribe(listener: (String, JSONObject) -> Unit): () -> Unit {
        listeners.add(listener)
        return { listeners.remove(listener) }
    }

    fun hasSubscribers(): Boolean = listeners.isNotEmpty()

    fun emit(name: String, payload: JSONObject = JSONObject()) {
        listeners.forEach { listener ->
            runCatching { listener(name, payload) }
        }
    }
}

internal data class IrisNotificationRecord(
    val key: String,
    val packageName: String,
    val appLabel: String,
    val title: String,
    val text: String,
    val postedAt: Long,
    val actions: List<Notification.Action>,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("key", key)
        put("packageName", packageName)
        put("appLabel", appLabel)
        put("title", title)
        put("text", text)
        put("postedAt", postedAt)
        put("canReply", actions.any { action ->
            action.actionIntent != null && action.remoteInputs.orEmpty().any { it.allowFreeFormInput }
        })
    }
}

/** Notification contents and RemoteInput handles live only in memory for the current process. */
internal object IrisSessionStore {
    private const val MAX_NOTIFICATIONS = 48
    private val records = LinkedHashMap<String, IrisNotificationRecord>(MAX_NOTIFICATIONS, 0.75f, true)
    @Volatile private var streamEnabled = false
    @Volatile private var readAloudEnabled = false
    @Volatile private var appFilter: Set<String> = emptySet()

    fun configure(enabled: Boolean, readAloud: Boolean, filterApps: Set<String>) {
        val nextReadAloud = enabled && readAloud
        val nextFilter = filterApps.map { it.trim().lowercase(Locale.ROOT) }
            .filter { it.isNotEmpty() }
            .toSet()
        val changed = streamEnabled != enabled || readAloudEnabled != nextReadAloud || appFilter != nextFilter
        streamEnabled = enabled
        readAloudEnabled = nextReadAloud
        appFilter = nextFilter
        if (!enabled || changed) clear()
    }

    fun configureFromPrefs(context: Context) {
        val prefs = context.getSharedPreferences(IrisPrefs.FILE, Context.MODE_PRIVATE)
        val filters = prefs.getStringSet(IrisPrefs.NOTIFICATION_FILTER, emptySet())?.toSet().orEmpty()
        configure(
            enabled = prefs.getBoolean(IrisPrefs.NOTIFICATION_STREAM_ENABLED, false),
            readAloud = prefs.getBoolean(IrisPrefs.NOTIFICATION_READ_ALOUD, false),
            filterApps = filters,
        )
    }

    fun isReadAloudEnabled(context: Context): Boolean =
        streamEnabled && readAloudEnabled &&
            context.getSharedPreferences(IrisPrefs.FILE, Context.MODE_PRIVATE).let { prefs ->
                prefs.getBoolean(IrisPrefs.NOTIFICATION_READ_ALOUD, false) &&
                    prefs.getBoolean(IrisPrefs.SOUND_OUTPUT_ENABLED, true)
            }

    fun ingest(context: Context, sbn: StatusBarNotification, emitEvent: Boolean = true): Boolean {
        if (!streamEnabled) return false
        val packageName = sbn.packageName ?: return false
        if (packageName == context.packageName || packageName == "android" || packageName == "com.android.systemui") return false
        val notification = sbn.notification ?: return false
        if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return false

        val extras = notification.extras ?: Bundle.EMPTY
        val title = (extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)
            ?: extras.getCharSequence(Notification.EXTRA_TITLE))?.toString()?.trim().orEmpty().take(160)
        val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT)
            ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString()?.trim().orEmpty().take(600)
        if (title.isBlank() && text.isBlank()) return false

        val appLabel = runCatching {
            val info = context.packageManager.getApplicationInfo(packageName, 0)
            context.packageManager.getApplicationLabel(info).toString().take(100)
        }.getOrDefault(packageName.substringAfterLast('.').take(100))
        val filters = appFilter
        if (filters.isNotEmpty() && filters.none { token ->
                packageName.lowercase(Locale.ROOT).contains(token) || appLabel.lowercase(Locale.ROOT).contains(token)
            }
        ) return false

        val key = sbn.key ?: "$packageName:${sbn.postTime}"
        val actions = notification.actions?.take(6)?.toList().orEmpty()
        val record = IrisNotificationRecord(
            key = key,
            packageName = packageName,
            appLabel = appLabel,
            title = title,
            text = text,
            postedAt = sbn.postTime.takeIf { it > 0L } ?: System.currentTimeMillis(),
            actions = actions,
        )
        synchronized(records) {
            records[key] = record
            while (records.size > MAX_NOTIFICATIONS) {
                val oldestKey = records.entries.iterator().let { if (it.hasNext()) it.next().key else null }
                if (oldestKey == null) break
                records.remove(oldestKey)
            }
        }
        if (emitEvent) IrisEventBus.emit("notification_posted", record.toJson())
        return true
    }

    fun remove(key: String) {
        synchronized(records) { records.remove(key) }
        IrisEventBus.emit("notification_removed", JSONObject().put("key", key))
    }

    fun snapshot(filterApps: Set<String> = emptySet()): JSONArray {
        val filters = filterApps.map { it.trim().lowercase(Locale.ROOT) }.filter { it.isNotEmpty() }
        val copy = synchronized(records) { records.values.toList() }
        return JSONArray().apply {
            copy.asReversed().filter { record ->
                filters.isEmpty() || filters.any { token ->
                    record.packageName.lowercase(Locale.ROOT).contains(token) || record.appLabel.lowercase(Locale.ROOT).contains(token)
                }
            }.forEach { put(it.toJson()) }
        }
    }

    fun find(key: String): IrisNotificationRecord? = synchronized(records) { records[key] }

    fun sendReply(context: Context, key: String, replyText: String): Boolean {
        val record = find(key) ?: return false
        val text = replyText.trim().take(2000)
        if (text.isBlank()) return false
        val action = record.actions.firstOrNull { candidate ->
            candidate.actionIntent != null && candidate.remoteInputs.orEmpty().any { it.allowFreeFormInput }
        } ?: return false
        val remoteInput = action.remoteInputs?.firstOrNull { it.allowFreeFormInput } ?: return false
        val remoteInputs = arrayOf(remoteInput)
        return try {
            val fillInIntent = Intent().addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
            val results = Bundle().apply { putCharSequence(remoteInput.resultKey, text) }
            RemoteInput.addResultsToIntent(remoteInputs, fillInIntent, results)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                RemoteInput.setResultsSource(fillInIntent, RemoteInput.SOURCE_FREE_FORM_INPUT)
            }
            action.actionIntent.send(context, 0, fillInIntent)
            true
        } catch (_: PendingIntent.CanceledException) {
            false
        } catch (_: Exception) {
            false
        }
    }

    fun clear() {
        synchronized(records) { records.clear() }
    }
}

/** System TTS for explicitly enabled call and notification announcements. */
internal object IrisTtsManager {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val pending = ArrayDeque<Pair<String, Boolean>>()
    private var engine: TextToSpeech? = null
    private var ready = false
    private var initializing = false
    private var utteranceSequence = 0L

    fun speak(context: Context, text: String, interrupt: Boolean = false) {
        val clean = text.trim().take(480)
        if (clean.isEmpty()) return
        if (!context.getSharedPreferences(IrisPrefs.FILE, Context.MODE_PRIVATE)
                .getBoolean(IrisPrefs.SOUND_OUTPUT_ENABLED, true)
        ) return
        mainHandler.post {
            if (engine == null && !initializing) initialize(context.applicationContext)
            if (ready) {
                speakNow(clean, interrupt)
            } else if (pending.size < 6) {
                if (interrupt) pending.clear()
                pending.addLast(clean to interrupt)
            }
        }
    }

    fun stop() {
        mainHandler.post {
            pending.clear()
            runCatching { engine?.stop() }
        }
    }

    private fun initialize(context: Context) {
        initializing = true
        try {
            engine = TextToSpeech(context) { status ->
                mainHandler.post {
                    initializing = false
                    ready = status == TextToSpeech.SUCCESS
                    if (!ready) {
                        pending.clear()
                        return@post
                    }
                    engine?.setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ASSISTANT)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
                    )
                    val requested = Locale.getDefault()
                    val languageResult = engine?.setLanguage(requested)
                    if (languageResult == TextToSpeech.LANG_MISSING_DATA || languageResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                        engine?.setLanguage(Locale("en", "IN"))
                    }
                    engine?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(utteranceId: String?) = Unit
                        override fun onDone(utteranceId: String?) = Unit
                        @Deprecated("Deprecated in Java")
                        override fun onError(utteranceId: String?) = Unit
                        override fun onError(utteranceId: String?, errorCode: Int) = Unit
                    })
                    while (pending.isNotEmpty()) {
                        val (queuedText, queuedInterrupt) = pending.removeFirst()
                        speakNow(queuedText, queuedInterrupt)
                    }
                }
            }
        } catch (_: Exception) {
            initializing = false
            ready = false
            engine = null
            pending.clear()
        }
    }

    private fun speakNow(text: String, interrupt: Boolean) {
        val utteranceId = "iris_${++utteranceSequence}"
        val queueMode = if (interrupt) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD
        runCatching { engine?.speak(text, queueMode, Bundle(), utteranceId) }
    }

    fun shutdown() {
        mainHandler.post {
            pending.clear()
            ready = false
            initializing = false
            runCatching { engine?.stop(); engine?.shutdown() }
            engine = null
        }
    }
}

internal object IrisPermissionChecks {
    fun has(context: Context, permission: String): Boolean =
        ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

    fun hasCallState(context: Context): Boolean = has(context, Manifest.permission.READ_PHONE_STATE)
}
