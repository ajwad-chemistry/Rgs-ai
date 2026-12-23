package ai.nayra.app

import android.Manifest
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.ContactsContract
import android.provider.Settings
import android.telephony.TelephonyManager
import org.json.JSONObject
import java.util.Locale

internal object IrisContactResolver {
    fun phoneNumbers(context: Context, query: String): List<Pair<String, String>> {
        if (!IrisPermissionChecks.has(context, Manifest.permission.READ_CONTACTS)) return emptyList()
        val cleanQuery = query.trim().take(100)
        if (cleanQuery.isEmpty()) return emptyList()
        var cursor: Cursor? = null
        return try {
            val resultCursor = context.contentResolver.query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                arrayOf(
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER,
                ),
                "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} LIKE ?",
                arrayOf("%$cleanQuery%"),
                "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} ASC",
            ) ?: return emptyList()
            cursor = resultCursor
            buildList {
                while (resultCursor.moveToNext() && size < 12) {
                    val name = resultCursor.getString(0)?.trim().orEmpty()
                    val number = resultCursor.getString(1)?.trim().orEmpty()
                    if (name.isNotEmpty() && number.isNotEmpty()) add(name.take(80) to number.take(40))
                }
            }.distinctBy { it.second }
        } catch (_: SecurityException) {
            emptyList()
        } catch (_: Exception) {
            emptyList()
        } finally {
            cursor?.close()
        }
    }

    fun displayName(context: Context, number: String?): String {
        val cleanNumber = number?.trim().orEmpty()
        if (cleanNumber.isEmpty() || !IrisPermissionChecks.has(context, Manifest.permission.READ_CONTACTS)) {
            return cleanNumber.ifEmpty { "Unknown caller" }
        }
        var cursor: Cursor? = null
        return try {
            val lookupUri = Uri.withAppendedPath(
                ContactsContract.PhoneLookup.CONTENT_FILTER_URI,
                Uri.encode(cleanNumber),
            )
            cursor = context.contentResolver.query(
                lookupUri,
                arrayOf(ContactsContract.PhoneLookup.DISPLAY_NAME),
                null,
                null,
                null,
            )
            if (cursor?.moveToFirst() == true) {
                cursor.getString(0)?.trim()?.take(80)?.takeIf { it.isNotEmpty() } ?: cleanNumber
            } else {
                cleanNumber
            }
        } catch (_: SecurityException) {
            cleanNumber
        } catch (_: Exception) {
            cleanNumber
        } finally {
            cursor?.close()
        }
    }
}

/** Session-only call state machine. It never reads or writes the call log. */
internal object IrisCallTracker {
    private data class ActiveCall(
        var number: String,
        var name: String,
        val ringingAt: Long,
        var connectedAt: Long = 0L,
        var answered: Boolean = false,
    )

    private enum class State { IDLE, RINGING, OFFHOOK }
    private var state = State.IDLE
    private var activeCall: ActiveCall? = null
    private val summaries = ArrayDeque<String>()

    @Synchronized
    fun onPhoneState(context: Context, rawState: String?, incomingNumber: String?) {
        val prefs = context.getSharedPreferences(IrisPrefs.FILE, Context.MODE_PRIVATE)
        if (!prefs.getBoolean(IrisPrefs.CALL_LISTEN_ENABLED, false)) return
        val next = when (rawState?.uppercase(Locale.ROOT)) {
            TelephonyManager.EXTRA_STATE_RINGING -> State.RINGING
            TelephonyManager.EXTRA_STATE_OFFHOOK -> State.OFFHOOK
            TelephonyManager.EXTRA_STATE_IDLE -> State.IDLE
            else -> return
        }
        val now = System.currentTimeMillis()
        val event: JSONObject
        var announcement: String? = null

        when (next) {
            State.RINGING -> {
                if (state != State.RINGING) {
                    val number = incomingNumber?.trim().orEmpty()
                    val name = IrisContactResolver.displayName(context, number)
                    activeCall = ActiveCall(number, name, now)
                    announcement = "$name calling."
                } else if (!incomingNumber.isNullOrBlank()) {
                    activeCall?.let {
                        it.number = incomingNumber.trim()
                        it.name = IrisContactResolver.displayName(context, it.number)
                    }
                }
                state = State.RINGING
                val call = activeCall
                event = JSONObject().apply {
                    put("state", "ringing")
                    put("name", call?.name ?: "Unknown caller")
                    put("number", call?.number.orEmpty())
                    put("timestamp", now)
                }
            }

            State.OFFHOOK -> {
                val call = activeCall ?: ActiveCall(
                    number = incomingNumber?.trim().orEmpty(),
                    name = IrisContactResolver.displayName(context, incomingNumber),
                    ringingAt = now,
                ).also { activeCall = it }
                if (state == State.RINGING || call.connectedAt == 0L) {
                    call.answered = true
                    call.connectedAt = now
                }
                state = State.OFFHOOK
                event = JSONObject().apply {
                    put("state", "offhook")
                    put("name", call.name)
                    put("number", call.number)
                    put("timestamp", now)
                    put("answered", call.answered)
                }
            }

            State.IDLE -> {
                val call = activeCall
                if (call == null || state == State.IDLE) {
                    state = State.IDLE
                    return
                }
                val missed = !call.answered
                val durationMs = if (call.connectedAt > 0L) (now - call.connectedAt).coerceAtLeast(0L) else 0L
                val summary = if (missed) {
                    "Missed call from ${call.name}."
                } else {
                    "Call with ${call.name} ended after ${formatDuration(durationMs)}."
                }
                summaries.addLast(summary)
                while (summaries.size > 10) summaries.removeFirst()
                event = JSONObject().apply {
                    put("state", "idle")
                    put("name", call.name)
                    put("number", call.number)
                    put("timestamp", now)
                    put("answered", call.answered)
                    put("missed", missed)
                    put("durationMs", durationMs)
                    put("summary", summary)
                }
                announcement = summary
                activeCall = null
                state = State.IDLE
            }
        }

        IrisEventBus.emit("call_state", event)
        if (prefs.getBoolean(IrisPrefs.CALL_ANNOUNCE, true)) {
            announcement?.let { IrisTtsManager.speak(context, it, interrupt = true) }
        }
        // Auto-answer is intentionally not implemented: call answering is always a separate,
        // foreground-only action that requires a native confirmation dialog.
    }

    @Synchronized
    fun clearSession() {
        state = State.IDLE
        activeCall = null
        summaries.clear()
    }

    @Synchronized
    fun recentSummariesJson(): String = JSONObject().put("summaries", org.json.JSONArray().apply {
        summaries.toList().asReversed().forEach { put(it) }
    }).toString()

    private fun formatDuration(durationMs: Long): String {
        val seconds = durationMs / 1000L
        val minutes = seconds / 60L
        val remainder = seconds % 60L
        return if (minutes > 0L) "$minutes minute${if (minutes == 1L) "" else "s"}" else "$remainder seconds"
    }
}

class AuraCallStateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != TelephonyManager.ACTION_PHONE_STATE_CHANGED) return
        val state = intent.getStringExtra(TelephonyManager.EXTRA_STATE)
        val number = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER)
        IrisCallTracker.onPhoneState(context.applicationContext, state, number)
    }
}

/** Boot support is limited to restoring the user-enabled overlay; it never starts microphone capture. */
class AuraBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != Intent.ACTION_BOOT_COMPLETED) return
        val appContext = context.applicationContext
        val prefs = appContext.getSharedPreferences(IrisPrefs.FILE, Context.MODE_PRIVATE)
        if (!prefs.getBoolean(IrisPrefs.AUTO_START_ON_BOOT, false)) return
        if (!prefs.getBoolean("orb_enabled", false)) return

        // Honor the background-work battery check; no exemption is requested implicitly.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            val power = appContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
            if (power?.isIgnoringBatteryOptimizations(appContext.packageName) != true) return
            if (!Settings.canDrawOverlays(appContext)) return
        }
        runCatching {
            appContext.startService(Intent(appContext, AuraOverlayService::class.java))
        }
    }
}

internal object IrisBatterySettings {
    fun isUnrestricted(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
        val power = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return false
        return power.isIgnoringBatteryOptimizations(context.packageName)
    }

    fun recommendedIntent(context: Context, requestedOem: String): Intent {
        val manufacturer = (if (requestedOem.equals("auto", true)) Build.MANUFACTURER else requestedOem)
            .lowercase(Locale.ROOT)
        val candidates = when {
            manufacturer.contains("xiaomi") || manufacturer.contains("redmi") || manufacturer.contains("poco") -> listOf(
                Intent("miui.intent.action.OP_AUTO_START").setComponent(
                    ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")
                ),
                Intent("miui.intent.action.POWER_HIDE_MODE_APP_LIST").setPackage("com.miui.securitycenter"),
            )
            manufacturer.contains("samsung") -> listOf(
                Intent("android.settings.APP_BATTERY_SETTINGS"),
                Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
            )
            manufacturer.contains("oppo") || manufacturer.contains("oneplus") || manufacturer.contains("realme") -> listOf(
                Intent("android.settings.APPLICATION_DETAILS_SETTINGS", Uri.parse("package:${context.packageName}")),
            )
            manufacturer.contains("vivo") || manufacturer.contains("iqoo") -> listOf(
                Intent("android.settings.APPLICATION_DETAILS_SETTINGS", Uri.parse("package:${context.packageName}")),
            )
            else -> listOf(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
        }
        return candidates.firstOrNull { it.resolveActivity(context.packageManager) != null }
            ?: Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
    }
}
