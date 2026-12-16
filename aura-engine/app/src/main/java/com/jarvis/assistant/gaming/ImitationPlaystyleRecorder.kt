package com.jarvis.assistant.gaming

import android.content.Context
import android.graphics.Rect
import android.view.accessibility.AccessibilityEvent
import com.jarvis.assistant.automation.accessibility.JarvisAccessibilityService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Locale
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Upgrade #43: "Watch & Clone My Playstyle" — Imitation Learning & Ghost Clone Player.
 *
 * Observes the owner's live clicks, scrolls, button coordinates, and inter-move rhythm (ms)
 * during a learning window, stores a named playstyle profile per game, and replays/adapts
 * those learned combos on demand ("Ab meri style me khelo").
 */
object ImitationPlaystyleRecorder {
    private const val PROFILE_FILE = "jarvis_imitation_playstyles.json"
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    private val learning = AtomicBoolean(false)
    private val replaying = AtomicBoolean(false)
    private var replayJob: Job? = null

    @Volatile
    private var activeProfileName: String = "default"
    private var lastRecordedAtMs: Long = 0L
    private val liveBuffer = CopyOnWriteArrayList<JSONObject>()

    fun isLearning(): Boolean = learning.get()
    fun isReplaying(): Boolean = replaying.get()

    fun stopAll(): JSONObject {
        val wasLearning = learning.getAndSet(false)
        val wasReplaying = replaying.getAndSet(false)
        replayJob?.cancel()
        replayJob = null
        return JSONObject().apply {
            put("status", "success")
            put("was_learning", wasLearning)
            put("was_replaying", wasReplaying)
            put("message", "Imitation Recorder & Ghost Player stopped.")
        }
    }

    /**
     * Called directly from JarvisAccessibilityService when `isLearning()` is true.
     */
    fun onUserInteractionEvent(context: Context, event: AccessibilityEvent) {
        if (!learning.get()) return
        val pkg = event.packageName?.toString().orEmpty()
        if (pkg == "com.jarvis.assistant" || pkg == "com.android.systemui") return

        val src = event.source ?: return
        val rect = Rect()
        src.getBoundsInScreen(rect)
        if (rect.width() <= 0 || rect.height() <= 0) return

        val dm = context.resources.displayMetrics
        val sw = dm.widthPixels.coerceAtLeast(1)
        val sh = dm.heightPixels.coerceAtLeast(1)
        val nx = ((rect.centerX().toFloat() / sw) * 1000f).toInt().coerceIn(5, 995)
        val ny = ((rect.centerY().toFloat() / sh) * 1000f).toInt().coerceIn(5, 995)

        val now = System.currentTimeMillis()
        val deltaMs = if (lastRecordedAtMs == 0L) 450L else (now - lastRecordedAtMs).coerceIn(80L, 4000L)
        lastRecordedAtMs = now

        val gestureKind = if (event.eventType == AccessibilityEvent.TYPE_VIEW_SCROLLED) "scroll" else "tap"
        if (liveBuffer.size < 160) {
            liveBuffer.add(
                JSONObject().apply {
                    put("type", gestureKind)
                    put("nx", nx)
                    put("ny", ny)
                    put("delay_ms", deltaMs)
                    put("pkg", pkg)
                }
            )
        }
    }

    fun handleCommand(
        context: Context,
        action: String,
        profileName: String,
        loops: Int
    ): JSONObject {
        val act = action.trim().lowercase(Locale.ROOT)
        val pName = profileName.trim().lowercase(Locale.ROOT).ifEmpty { "default" }

        return when (act) {
            "learn", "record", "start_learning" -> {
                stopAll()
                liveBuffer.clear()
                lastRecordedAtMs = 0L
                activeProfileName = pName
                learning.set(true)
                JSONObject().apply {
                    put("status", "success")
                    put("learning", true)
                    put("profile", pName)
                    put("message", "Imitation Learning ON for '$pName'! Play your game naturally now, then say 'Save playstyle' or 'Ab meri tarah khelo'.")
                }
            }

            "save", "stop_learning" -> {
                learning.set(false)
                val savedCount = saveBufferToDisk(context, activeProfileName.ifEmpty { pName })
                JSONObject().apply {
                    put("status", "success")
                    put("profile", activeProfileName)
                    put("actions_learned", savedCount)
                    put("message", "Saved $savedCount learned moves & rhythm timings to playstyle '$activeProfileName'.")
                }
            }

            "play_clone", "replay", "clone" -> {
                if (learning.getAndSet(false) && liveBuffer.isNotEmpty()) {
                    saveBufferToDisk(context, activeProfileName)
                }
                val actions = loadProfileActions(context, pName)
                if (actions.length() == 0) {
                    return JSONObject().put("status", "error")
                        .put("message", "No saved playstyle '$pName' found. Use action='learn' first while playing for 30-60 seconds.")
                }
                val repeatCount = loops.coerceIn(1, 25)
                startCloneReplay(context.applicationContext, actions, repeatCount)
                JSONObject().apply {
                    put("status", "success")
                    put("replaying", true)
                    put("profile", pName)
                    put("moves_per_loop", actions.length())
                    put("loops", repeatCount)
                    put("message", "Ghost Clone Player started using your '$pName' playstyle (${actions.length()} moves x $repeatCount loops). Say 'Hey Jarvis' to stop.")
                }
            }

            "stop" -> stopAll()

            else -> {
                val all = readProfilesObj(context)
                val names = JSONArray()
                val it = all.keys()
                while (it.hasNext()) names.put(it.next())
                JSONObject().apply {
                    put("status", "success")
                    put("learning", learning.get())
                    put("replaying", replaying.get())
                    put("saved_profiles", names)
                }
            }
        }
    }

    private fun startCloneReplay(appContext: Context, actions: JSONArray, loops: Int) {
        replaying.set(true)
        replayJob?.cancel()
        replayJob = scope.launch {
            delay(600L)
            for (round in 0 until loops) {
                if (!isActive || !replaying.get()) break
                for (i in 0 until actions.length()) {
                    if (!isActive || !replaying.get()) break
                    val item = actions.optJSONObject(i) ?: continue
                    val waitMs = item.optLong("delay_ms", 420L).coerceIn(90L, 3500L)
                    delay(waitMs)
                    if (!replaying.get()) break
                    val nx = item.optInt("nx", 500)
                    val ny = item.optInt("ny", 500)
                    if (item.optString("type") == "scroll") {
                        JarvisProGamingEngine.swipeNormalized(appContext, nx, ny, nx, (ny - 220).coerceAtLeast(80), 140L)
                    } else {
                        JarvisProGamingEngine.tapNormalized(appContext, nx, ny, 48L)
                    }
                }
            }
            replaying.set(false)
        }
    }

    @Synchronized
    private fun saveBufferToDisk(context: Context, profile: String): Int {
        val all = readProfilesObj(context)
        val arr = JSONArray()
        for (item in liveBuffer) arr.put(item)
        all.put(profile, arr)
        try {
            File(context.filesDir, PROFILE_FILE).writeText(all.toString())
        } catch (_: Exception) {}
        return arr.length()
    }

    private fun loadProfileActions(context: Context, profile: String): JSONArray =
        readProfilesObj(context).optJSONArray(profile) ?: JSONArray()

    private fun readProfilesObj(context: Context): JSONObject {
        return try {
            val f = File(context.filesDir, PROFILE_FILE)
            if (!f.exists()) JSONObject() else JSONObject(f.readText())
        } catch (_: Exception) {
            JSONObject()
        }
    }
}
