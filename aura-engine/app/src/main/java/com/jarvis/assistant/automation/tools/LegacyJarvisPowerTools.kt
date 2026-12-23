package com.jarvis.assistant.automation.tools

import android.Manifest
import android.accessibilityservice.AccessibilityService
import android.annotation.SuppressLint
import android.app.ActivityManager
import android.app.NotificationManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.provider.AlarmClock
import android.provider.Settings
import android.telecom.TelecomManager
import android.telephony.SmsManager
import android.util.Base64
import android.util.Log
import androidx.core.content.ContextCompat
import com.jarvis.assistant.automation.accessibility.JarvisAccessibilityService
import com.jarvis.assistant.automation.contacts.ContactResolutionResult
import com.jarvis.assistant.automation.contacts.ContactResolver
import com.jarvis.assistant.automation.notifications.JarvisNotificationListenerService
import com.jarvis.assistant.automation.skills.SavedSkillStep
import com.jarvis.assistant.automation.skills.SkillMemoryEngine
import com.jarvis.assistant.util.ActivityLauncherHelper
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.TimeUnit
import java.util.zip.ZipInputStream

/**
 * Unified Native Kotlin Power-Tools Engine ported from Classic JARVIS / GPT-Shift-AI.
 * Adds 15 high-power real-world tools to JARVIS v1.8.8 without altering any UI screen.
 */
object LegacyJarvisPowerTools {
    private const val TAG = "LegacyJarvisTools"
    private const val TODOS_PREF = "jarvis_power_todos_notes_v1"

    private val toolScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var reelsScrollerJob: Job? = null

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .followRedirects(true)
            .build()
    }

    // Well-known Play Store package IDs for instant direct page opening
    private val KNOWN_PLAY_STORE_PACKAGES = mapOf(
        "whatsapp" to "com.whatsapp",
        "whatsapp business" to "com.whatsapp.w4b",
        "instagram" to "com.instagram.android",
        "tiktok" to "com.zhiliaoapp.musically",
        "telegram" to "org.telegram.messenger",
        "snapchat" to "com.snapchat.android",
        "facebook" to "com.facebook.katana",
        "messenger" to "com.facebook.orca",
        "spotify" to "com.spotify.music",
        "netflix" to "com.netflix.mediaclient",
        "capcut" to "com.lemon.lvoverseas",
        "canva" to "com.canva.editor",
        "chatgpt" to "com.openai.chatgpt",
        "easypaisa" to "pk.com.telenor.phoenix",
        "jazzcash" to "com.techlogix.mobilinkcustomer",
        "daraz" to "com.daraz.android",
        "foodpanda" to "com.global.foodpanda.android",
        "inshot" to "com.camerasideas.instashot",
        "truecaller" to "com.truecaller",
        "pubg" to "com.tencent.ig",
        "free fire" to "com.dts.freefireth",
        "zoom" to "us.zoom.videomeetings",
        "linkedin" to "com.linkedin.android",
        "pinterest" to "com.pinterest",
        "threads" to "com.instagram.barcelona",
        "x" to "com.twitter.android",
        "twitter" to "com.twitter.android"
    )

    // -------------------------------------------------------------------------
    // 1. PLAY STORE SEARCH & AUTO-INSTALLER
    // -------------------------------------------------------------------------
    suspend fun installAppFromPlayStore(
        context: Context,
        appNameOrPackage: String,
        autoClickInstall: Boolean = true
    ): JSONObject = withContext(Dispatchers.Main) {
        val clean = appNameOrPackage.trim()
        if (clean.isEmpty()) {
            return@withContext errorJson("App name or package cannot be empty.")
        }

        val lower = clean.lowercase(Locale.ROOT)
        val resolvedPkg = if (clean.contains(".") && !clean.contains(" ")) {
            clean
        } else {
            KNOWN_PLAY_STORE_PACKAGES[lower]
        }

        val marketUri = if (resolvedPkg != null) {
            Uri.parse("market://details?id=$resolvedPkg")
        } else {
            Uri.parse("market://search?q=${URLEncoder.encode(clean, "UTF-8")}&c=apps")
        }
        val webFallbackUri = if (resolvedPkg != null) {
            Uri.parse("https://play.google.com/store/apps/details?id=$resolvedPkg")
        } else {
            Uri.parse("https://play.google.com/store/search?q=${URLEncoder.encode(clean, "UTF-8")}&c=apps")
        }

        val launched = try {
            val intent = Intent(Intent.ACTION_VIEW, marketUri).apply {
                setPackage("com.android.vending")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (ActivityLauncherHelper.startActivitySafely(context, intent)) {
                true
            } else {
                val webIntent = Intent(Intent.ACTION_VIEW, webFallbackUri).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                ActivityLauncherHelper.startActivitySafely(context, webIntent)
            }
        } catch (_: Exception) {
            try {
                val webIntent = Intent(Intent.ACTION_VIEW, webFallbackUri).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                ActivityLauncherHelper.startActivitySafely(context, webIntent)
            } catch (e: Exception) {
                Log.e(TAG, "Play Store launch failed: ${e.message}")
                false
            }
        }

        if (!launched) {
            return@withContext errorJson("Failed to open Google Play Store for '$clean'.")
        }

        var clickedInstall = false
        if (autoClickInstall) {
            delay(2200)
            val acc = JarvisAccessibilityService.instance
            if (acc != null) {
                if (resolvedPkg == null) {
                    // On search results page, try clicking Install button directly or opening first app
                    clickedInstall = acc.clickNodeWithText("Install")
                    if (!clickedInstall) {
                        delay(800)
                        clickedInstall = acc.clickNodeWithText("Install")
                    }
                } else {
                    clickedInstall = acc.clickNodeWithText("Install") || acc.clickNodeWithText("Update")
                }
            }
        }

        JSONObject().apply {
            put("status", "success")
            put("app", clean)
            if (resolvedPkg != null) put("resolved_package", resolvedPkg)
            put("install_button_clicked", clickedInstall)
            put(
                "message",
                if (clickedInstall) {
                    "Opened Play Store for '$clean' and tapped the Install button automatically."
                } else {
                    "Opened Play Store for '$clean'. Use inspect_screen + click_ui_element('Install') if the app card needs selection."
                }
            )
        }
    }

    // -------------------------------------------------------------------------
    // 2. UNIVERSAL IN-APP DEEP SEARCH (TikTok, Instagram, Spotify, Maps, Amazon, Play Store)
    // -------------------------------------------------------------------------
    fun searchInsideApp(context: Context, platform: String, query: String): JSONObject {
        val p = platform.trim().lowercase(Locale.ROOT)
        val q = query.trim()
        if (q.isEmpty()) return errorJson("Search query cannot be empty.")
        val encoded = URLEncoder.encode(q, "UTF-8")

        val (uriStr, pkgHint) = when {
            p.contains("spotify") -> "spotify:search:$encoded" to "com.spotify.music"
            p.contains("map") || p.contains("location") || p.contains("navigate") ->
                "geo:0,0?q=$encoded" to "com.google.android.apps.maps"
            p.contains("tiktok") -> "snssdk1233://search?keyword=$encoded" to "com.zhiliaoapp.musically"
            p.contains("insta") -> "https://www.instagram.com/explore/search/keyword/?q=$encoded" to "com.instagram.android"
            p.contains("play") || p.contains("store") -> "market://search?q=$encoded&c=apps" to "com.android.vending"
            p.contains("daraz") -> "https://www.daraz.pk/catalog/?q=$encoded" to "com.daraz.android"
            p.contains("amazon") -> "https://www.amazon.com/s?k=$encoded" to "com.amazon.mShop.android.shopping"
            p.contains("reddit") -> "https://www.reddit.com/search/?q=$encoded" to "com.reddit.frontpage"
            p.contains("x") || p.contains("twitter") -> "twitter://search?query=$encoded" to "com.twitter.android"
            p.contains("pinterest") -> "pinterest://search/pins/?q=$encoded" to "com.pinterest"
            else -> "https://www.google.com/search?q=${URLEncoder.encode("$platform $q", "UTF-8")}" to null
        }

        val opened = try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(uriStr)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                if (pkgHint != null) setPackage(pkgHint)
            }
            if (ActivityLauncherHelper.startActivitySafely(context, intent)) {
                true
            } else {
                val fallbackUrl = when {
                    p.contains("tiktok") -> "https://www.tiktok.com/search?q=$encoded"
                    p.contains("spotify") -> "https://open.spotify.com/search/$encoded"
                    p.contains("map") -> "https://www.google.com/maps/search/?api=1&query=$encoded"
                    p.contains("twitter") || p.contains("x") -> "https://x.com/search?q=$encoded"
                    else -> uriStr
                }
                ActivityLauncherHelper.startActivitySafely(
                    context,
                    Intent(Intent.ACTION_VIEW, Uri.parse(fallbackUrl)).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                )
            }
        } catch (_: Exception) {
            false
        }

        return if (opened) {
            JSONObject().apply {
                put("status", "success")
                put("platform", platform)
                put("query", q)
                put("message", "Opened '$platform' search for '$q'.")
            }
        } else {
            errorJson("Could not open '$platform' search for '$q'.")
        }
    }

    // -------------------------------------------------------------------------
    // 3. HANDS-FREE REELS / YOUTUBE SHORTS / TIKTOK AUTO-SCROLLER
    // -------------------------------------------------------------------------
    fun controlReelsScroller(
        action: String,
        intervalSeconds: Int = 10,
        maxCount: Int = 25
    ): JSONObject {
        val act = action.trim().lowercase(Locale.ROOT)
        val acc = JarvisAccessibilityService.instance
            ?: return errorJson("Accessibility Service is not active. Enable JARVIS Accessibility first.")

        return when (act) {
            "stop", "cancel", "pause", "off" -> {
                reelsScrollerJob?.cancel()
                reelsScrollerJob = null
                JSONObject().apply {
                    put("status", "success")
                    put("message", "Stopped hands-free Reels/Shorts auto-scroller.")
                }
            }
            "next", "once", "skip" -> {
                val ok = acc.performSmartScroll("down", "large")
                JSONObject().apply {
                    put("status", if (ok) "success" else "error")
                    put("message", if (ok) "Swiped to the next Reel/Short." else "Swipe gesture failed.")
                }
            }
            "previous", "prev", "back" -> {
                val ok = acc.performSmartScroll("up", "large")
                JSONObject().apply {
                    put("status", if (ok) "success" else "error")
                    put("message", if (ok) "Swiped back to the previous Reel/Short." else "Swipe gesture failed.")
                }
            }
            else -> {
                val safeInterval = intervalSeconds.coerceIn(4, 90)
                val safeCount = maxCount.coerceIn(1, 150)
                reelsScrollerJob?.cancel()
                reelsScrollerJob = toolScope.launch {
                    repeat(safeCount) {
                        if (!isActive) return@launch
                        delay(safeInterval * 1000L)
                        val service = JarvisAccessibilityService.instance ?: return@launch
                        withContext(Dispatchers.Main) {
                            service.performSmartScroll("down", "large")
                        }
                    }
                }
                JSONObject().apply {
                    put("status", "success")
                    put("interval_seconds", safeInterval)
                    put("max_swipes", safeCount)
                    put(
                        "message",
                        "Started hands-free Reels/Shorts auto-scroller (swiping every $safeInterval seconds for up to $safeCount videos). Say 'stop scrolling' anytime."
                    )
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // 4. LIVE NOTIFICATIONS & OTP CODE READER
    // -------------------------------------------------------------------------
    fun readLiveNotifications(
        context: Context,
        filterApp: String? = null,
        otpOnly: Boolean = false,
        openSettingsIfDisabled: Boolean = false
    ): JSONObject {
        if (!JarvisNotificationListenerService.isListenerEnabled(context) && openSettingsIfDisabled) {
            JarvisNotificationListenerService.openNotificationAccessSettings(context)
            return JSONObject().apply {
                put("status", "permission_needed")
                put("message", "Opened Notification Access settings so the user can enable JARVIS notification reading.")
            }
        }
        val summary = JarvisNotificationListenerService.formatNotificationsSummary(
            context = context,
            filterApp = filterApp,
            otpOnly = otpOnly
        )
        return JSONObject().apply {
            put("status", "success")
            put("listener_enabled", JarvisNotificationListenerService.isListenerEnabled(context))
            put("summary", summary)
        }
    }

    // -------------------------------------------------------------------------
    // 5. DIRECT SMS TEXT SENDER (Contact Name or Number)
    // -------------------------------------------------------------------------
    fun sendDirectSms(
        context: Context,
        recipient: String,
        message: String,
        sendDirectly: Boolean = true
    ): JSONObject {
        val target = recipient.trim()
        val body = message.trim()
        if (target.isEmpty() || body.isEmpty()) {
            return errorJson("Both recipient and SMS message text are required.")
        }

        var resolvedName = target
        val phoneNumber = if (target.any { it.isDigit() } && target.count { it.isDigit() } >= 6) {
            target.replace(Regex("[^+0-9]"), "")
        } else {
            when (val res = ContactResolver(context).resolveContact(target)) {
                is ContactResolutionResult.SingleMatch -> {
                    resolvedName = res.contact.name
                    res.contact.phoneNumber
                }
                is ContactResolutionResult.MultipleMatches -> {
                    val first = res.candidates.first()
                    resolvedName = first.name
                    first.phoneNumber
                }
                else -> return errorJson("Could not find a phone number in contacts for '$target'.")
            }
        }

        if (sendDirectly &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED
        ) {
            return try {
                val smsManager = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    context.getSystemService(SmsManager::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    SmsManager.getDefault()
                }
                val parts = smsManager.divideMessage(body)
                smsManager.sendMultipartTextMessage(phoneNumber, null, parts, null, null)
                JSONObject().apply {
                    put("status", "success")
                    put("recipient", resolvedName)
                    put("phone", phoneNumber)
                    put("message", "SMS sent directly to $resolvedName ($phoneNumber).")
                }
            } catch (e: Exception) {
                Log.w(TAG, "Direct SmsManager failed, falling back to SMS composer: ${e.message}")
                openSmsComposer(context, phoneNumber, resolvedName, body)
            }
        }
        return openSmsComposer(context, phoneNumber, resolvedName, body)
    }

    private fun openSmsComposer(context: Context, phone: String, name: String, body: String): JSONObject {
        return try {
            val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:$phone")).apply {
                putExtra("sms_body", body)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (!ActivityLauncherHelper.startActivitySafely(context, intent)) {
                return errorJson("Failed to open SMS composer for $name ($phone).")
            }
            JSONObject().apply {
                put("status", "success")
                put("recipient", name)
                put("phone", phone)
                put("message", "Opened SMS app pre-filled for $name ($phone). Tap Send or grant SEND_SMS for background sending.")
            }
        } catch (e: Exception) {
            errorJson("Failed to open SMS composer: ${e.message}")
        }
    }

    // -------------------------------------------------------------------------
    // 6. INCOMING / ACTIVE CALL CONTROLLER (Answer, Reject, End, Speakerphone)
    // -------------------------------------------------------------------------
    @SuppressLint("MissingPermission")
    fun controlIncomingCall(context: Context, action: String): JSONObject {
        val act = action.trim().lowercase(Locale.ROOT)
        val telecom = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

        return try {
            when (act) {
                "answer", "pickup", "accept" -> {
                    val hasPerm = ContextCompat.checkSelfPermission(
                        context, Manifest.permission.ANSWER_PHONE_CALLS
                    ) == PackageManager.PERMISSION_GRANTED
                    if (hasPerm && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && telecom != null) {
                        @Suppress("DEPRECATION")
                        telecom.acceptRingingCall()
                        JSONObject().put("status", "success").put("message", "Answered incoming phone call.")
                    } else {
                        val clicked = JarvisAccessibilityService.instance?.clickNodeWithText("Answer") == true ||
                            JarvisAccessibilityService.instance?.clickNodeWithText("Accept") == true
                        JSONObject().put("status", if (clicked) "success" else "error")
                            .put("message", if (clicked) "Answered call via UI." else "ANSWER_PHONE_CALLS permission required.")
                    }
                }
                "reject", "decline", "end", "hangup", "disconnect" -> {
                    val hasPerm = ContextCompat.checkSelfPermission(
                        context, Manifest.permission.ANSWER_PHONE_CALLS
                    ) == PackageManager.PERMISSION_GRANTED
                    val ended = if (hasPerm && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && telecom != null) {
                        @Suppress("DEPRECATION")
                        telecom.endCall()
                    } else {
                        JarvisAccessibilityService.instance?.clickNodeWithText("Decline") == true ||
                            JarvisAccessibilityService.instance?.clickNodeWithText("Reject") == true ||
                            JarvisAccessibilityService.instance?.clickNodeWithText("End call") == true
                    }
                    JSONObject().put("status", if (ended) "success" else "error")
                        .put("message", if (ended) "Call ended/declined." else "Could not end or reject call.")
                }
                "speaker_on", "speaker" -> {
                    @Suppress("DEPRECATION")
                    audio?.isSpeakerphoneOn = true
                    JSONObject().put("status", "success").put("message", "Speakerphone turned ON.")
                }
                "speaker_off", "earpiece" -> {
                    @Suppress("DEPRECATION")
                    audio?.isSpeakerphoneOn = false
                    JSONObject().put("status", "success").put("message", "Speakerphone turned OFF.")
                }
                else -> errorJson("Unsupported call action '$action'. Use answer, reject, end, speaker_on, or speaker_off.")
            }
        } catch (e: Exception) {
            errorJson("Call control error: ${e.message}")
        }
    }

    // -------------------------------------------------------------------------
    // 7. NATIVE ALARM & COUNTDOWN TIMER ENGINE
    // -------------------------------------------------------------------------
    fun setAlarmOrTimer(
        context: Context,
        mode: String,
        hour: Int = 7,
        minute: Int = 0,
        durationSeconds: Int = 60,
        label: String = "JARVIS Reminder"
    ): JSONObject {
        val m = mode.trim().lowercase(Locale.ROOT)
        return try {
            if (m == "timer" || m == "countdown") {
                val secs = durationSeconds.coerceAtLeast(1)
                val intent = Intent(AlarmClock.ACTION_SET_TIMER).apply {
                    putExtra(AlarmClock.EXTRA_LENGTH, secs)
                    putExtra(AlarmClock.EXTRA_MESSAGE, label)
                    putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (!ActivityLauncherHelper.startActivitySafely(context, intent)) {
                    return errorJson("No Clock app handled timer action.")
                }
                JSONObject().apply {
                    put("status", "success")
                    put("mode", "timer")
                    put("seconds", secs)
                    put("message", "Countdown timer set for $secs seconds ('$label').")
                }
            } else if (m == "show_alarms" || m == "list") {
                val intent = Intent(AlarmClock.ACTION_SHOW_ALARMS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                ActivityLauncherHelper.startActivitySafely(context, intent)
                JSONObject().put("status", "success").put("message", "Opened Clock alarms view.")
            } else {
                val h = hour.coerceIn(0, 23)
                val min = minute.coerceIn(0, 59)
                val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
                    putExtra(AlarmClock.EXTRA_HOUR, h)
                    putExtra(AlarmClock.EXTRA_MINUTES, min)
                    putExtra(AlarmClock.EXTRA_MESSAGE, label)
                    putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (!ActivityLauncherHelper.startActivitySafely(context, intent)) {
                    return errorJson("No Clock app handled alarm action.")
                }
                val formatted = String.format(Locale.US, "%02d:%02d", h, min)
                JSONObject().apply {
                    put("status", "success")
                    put("mode", "alarm")
                    put("time", formatted)
                    put("message", "Alarm set for $formatted ('$label').")
                }
            }
        } catch (e: Exception) {
            errorJson("Failed to set $mode: ${e.message}")
        }
    }

    // -------------------------------------------------------------------------
    // 8. FULL DEVICE TELEMETRY & DIAGNOSTICS (Battery, Thermal, RAM, Storage, Network)
    // -------------------------------------------------------------------------
    fun getDeviceDiagnosticsReport(context: Context): JSONObject {
        val bm = context.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
        val batteryPct = bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
        val batteryIntent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val tempTenths = batteryIntent?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) ?: 0
        val tempC = tempTenths / 10.0
        val statusInt = batteryIntent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val isCharging = statusInt == BatteryManager.BATTERY_STATUS_CHARGING ||
            statusInt == BatteryManager.BATTERY_STATUS_FULL

        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
        val memInfo = ActivityManager.MemoryInfo()
        am?.getMemoryInfo(memInfo)
        val totalRamGb = memInfo.totalMem / (1024.0 * 1024.0 * 1024.0)
        val availRamGb = memInfo.availMem / (1024.0 * 1024.0 * 1024.0)
        val usedRamGb = (totalRamGb - availRamGb).coerceAtLeast(0.0)

        val stat = StatFs(Environment.getDataDirectory().path)
        val totalStorageGb = (stat.blockCountLong * stat.blockSizeLong) / (1024.0 * 1024.0 * 1024.0)
        val freeStorageGb = (stat.availableBlocksLong * stat.blockSizeLong) / (1024.0 * 1024.0 * 1024.0)

        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        val caps = cm?.getNetworkCapabilities(cm.activeNetwork)
        val networkType = when {
            caps == null -> "Offline"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "Wi-Fi"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "Mobile Data"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "Ethernet"
            else -> "Connected"
        }

        val summary = String.format(
            Locale.US,
            "Device: %s %s (Android %s) | Battery: %d%% (%s, %.1f°C) | RAM: %.1f / %.1f GB used | Storage: %.1f GB free of %.1f GB | Network: %s",
            Build.MANUFACTURER,
            Build.MODEL,
            Build.VERSION.RELEASE,
            batteryPct,
            if (isCharging) "Charging" else "Discharging",
            tempC,
            usedRamGb,
            totalRamGb,
            freeStorageGb,
            totalStorageGb,
            networkType
        )

        return JSONObject().apply {
            put("status", "success")
            put("battery_percent", batteryPct)
            put("charging", isCharging)
            put("temperature_celsius", tempC)
            put("ram_used_gb", String.format(Locale.US, "%.2f", usedRamGb))
            put("ram_total_gb", String.format(Locale.US, "%.2f", totalRamGb))
            put("storage_free_gb", String.format(Locale.US, "%.2f", freeStorageGb))
            put("storage_total_gb", String.format(Locale.US, "%.2f", totalStorageGb))
            put("network", networkType)
            put("summary", summary)
        }
    }

    // -------------------------------------------------------------------------
    // 9. SYSTEM MODES, SCREENSHOT, CLIPBOARD, LOCK SCREEN & SETTINGS PANELS
    // -------------------------------------------------------------------------
    fun controlSystemModes(
        context: Context,
        action: String,
        value: String? = null
    ): JSONObject {
        val act = action.trim().lowercase(Locale.ROOT)
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        val acc = JarvisAccessibilityService.instance

        return try {
            when (act) {
                "screenshot", "take_screenshot" -> {
                    val ok = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && acc != null) {
                        acc.performGlobalAction(AccessibilityService.GLOBAL_ACTION_TAKE_SCREENSHOT)
                    } else false
                    JSONObject().put("status", if (ok) "success" else "error")
                        .put("message", if (ok) "Screenshot captured and saved to Gallery." else "Accessibility Service must be enabled for screenshots.")
                }
                "lock_screen", "lock" -> {
                    val ok = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && acc != null) {
                        acc.performGlobalAction(AccessibilityService.GLOBAL_ACTION_LOCK_SCREEN)
                    } else false
                    JSONObject().put("status", if (ok) "success" else "error")
                        .put("message", if (ok) "Screen locked." else "Accessibility Service required to lock screen.")
                }
                "ringer_silent", "silent", "mute_phone" -> {
                    audio?.ringerMode = AudioManager.RINGER_MODE_SILENT
                    JSONObject().put("status", "success").put("message", "Phone set to Silent mode.")
                }
                "ringer_vibrate", "vibrate" -> {
                    audio?.ringerMode = AudioManager.RINGER_MODE_VIBRATE
                    JSONObject().put("status", "success").put("message", "Phone set to Vibrate mode.")
                }
                "ringer_normal", "ring", "sound_on" -> {
                    audio?.ringerMode = AudioManager.RINGER_MODE_NORMAL
                    JSONObject().put("status", "success").put("message", "Phone set to Normal Ringing mode.")
                }
                "dnd_on", "dnd_off" -> {
                    if (nm != null && nm.isNotificationPolicyAccessGranted) {
                        nm.setInterruptionFilter(
                            if (act == "dnd_on") NotificationManager.INTERRUPTION_FILTER_NONE
                            else NotificationManager.INTERRUPTION_FILTER_ALL
                        )
                        JSONObject().put("status", "success")
                            .put("message", if (act == "dnd_on") "Do Not Disturb enabled." else "Do Not Disturb disabled.")
                    } else {
                        ActivityLauncherHelper.startActivitySafely(
                            context,
                            Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS).apply {
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            }
                        )
                        JSONObject().put("status", "permission_needed")
                            .put("message", "Opened Do Not Disturb access settings for one-time grant.")
                    }
                }
                "wifi_panel", "wifi" -> {
                    val panelIntent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        Intent(Settings.Panel.ACTION_WIFI)
                    } else {
                        Intent(Settings.ACTION_WIFI_SETTINGS)
                    }
                    panelIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    ActivityLauncherHelper.startActivitySafely(context, panelIntent)
                    JSONObject().put("status", "success").put("message", "Opened Wi-Fi control panel.")
                }
                "bluetooth_settings", "bluetooth" -> {
                    ActivityLauncherHelper.startActivitySafely(
                        context,
                        Intent(Settings.ACTION_BLUETOOTH_SETTINGS).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                    )
                    JSONObject().put("status", "success").put("message", "Opened Bluetooth settings.")
                }
                "hotspot_settings", "hotspot" -> {
                    ActivityLauncherHelper.startActivitySafely(
                        context,
                        Intent(Settings.ACTION_WIRELESS_SETTINGS).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                    )
                    JSONObject().put("status", "success").put("message", "Opened Hotspot & Wireless settings.")
                }
                "copy_clipboard", "set_clipboard" -> {
                    val cb = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                    cb?.setPrimaryClip(ClipData.newPlainText("JARVIS", value.orEmpty()))
                    JSONObject().put("status", "success").put("message", "Copied text to clipboard.")
                }
                "read_clipboard", "get_clipboard" -> {
                    val cb = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                    val clip = cb?.primaryClip
                    val clipText = if (clip != null && clip.itemCount > 0) {
                        clip.getItemAt(0)?.coerceToText(context)?.toString().orEmpty()
                    } else {
                        ""
                    }
                    JSONObject().put("status", "success").put("clipboard", clipText)
                        .put("message", if (clipText.isEmpty()) "Clipboard is empty or restricted in background." else "Clipboard: $clipText")
                }
                else -> errorJson("Unknown system mode action '$action'.")
            }
        } catch (e: Exception) {
            errorJson("System mode action failed: ${e.message}")
        }
    }

    // -------------------------------------------------------------------------
    // 10. PERSISTENT TO-DO TASKS & VOICE NOTES VAULT
    // -------------------------------------------------------------------------
    @Synchronized
    fun manageTodosAndNotes(
        context: Context,
        action: String,
        content: String = "",
        itemIndex: Int = -1
    ): JSONObject {
        val prefs = context.getSharedPreferences(TODOS_PREF, Context.MODE_PRIVATE)
        val raw = prefs.getString("items", "[]") ?: "[]"
        val arr = try { JSONArray(raw) } catch (_: Exception) { JSONArray() }
        val act = action.trim().lowercase(Locale.ROOT)

        return when (act) {
            "add", "create", "save" -> {
                if (content.isBlank()) return errorJson("Note/To-Do content cannot be empty.")
                val entry = JSONObject().apply {
                    put("text", content.trim())
                    put("done", false)
                    put("created_at", SimpleDateFormat("dd MMM HH:mm", Locale.US).format(Date()))
                }
                arr.put(entry)
                prefs.edit().putString("items", arr.toString()).apply()
                JSONObject().put("status", "success")
                    .put("total_items", arr.length())
                    .put("message", "Saved item #${arr.length()}: '${content.trim()}'.")
            }
            "complete", "done", "check" -> {
                val idx = resolveItemIndex(arr, content, itemIndex)
                if (idx !in 0 until arr.length()) return errorJson("Matching task not found.")
                val item = arr.getJSONObject(idx)
                item.put("done", true)
                prefs.edit().putString("items", arr.toString()).apply()
                JSONObject().put("status", "success")
                    .put("message", "Marked '${item.optString("text")}' as completed.")
            }
            "delete", "remove" -> {
                val idx = resolveItemIndex(arr, content, itemIndex)
                if (idx !in 0 until arr.length()) return errorJson("Matching task/note not found.")
                val removed = arr.getJSONObject(idx).optString("text")
                val updated = JSONArray()
                for (i in 0 until arr.length()) {
                    if (i != idx) updated.put(arr.getJSONObject(i))
                }
                prefs.edit().putString("items", updated.toString()).apply()
                JSONObject().put("status", "success").put("message", "Deleted '$removed'.")
            }
            "clear_all" -> {
                prefs.edit().putString("items", "[]").apply()
                JSONObject().put("status", "success").put("message", "Cleared all saved notes and to-do items.")
            }
            else -> {
                if (arr.length() == 0) {
                    JSONObject().put("status", "success").put("items", "Your JARVIS notes & to-do list is currently empty.")
                } else {
                    val lines = (0 until arr.length()).map { i ->
                        val o = arr.getJSONObject(i)
                        val mark = if (o.optBoolean("done")) "[DONE]" else "[TODO]"
                        "${i + 1}. $mark ${o.optString("text")} (${o.optString("created_at")})"
                    }.joinToString("\n")
                    JSONObject().put("status", "success").put("count", arr.length()).put("items", lines)
                }
            }
        }
    }

    private fun resolveItemIndex(arr: JSONArray, query: String, explicitOneBased: Int): Int {
        if (explicitOneBased >= 1 && explicitOneBased <= arr.length()) return explicitOneBased - 1
        val q = query.trim().lowercase(Locale.ROOT)
        if (q.isNotEmpty()) {
            for (i in 0 until arr.length()) {
                if (arr.getJSONObject(i).optString("text", "").lowercase(Locale.ROOT).contains(q)) {
                    return i
                }
            }
        }
        return -1
    }

    // -------------------------------------------------------------------------
    // 11. LIVE CRYPTO, FOREX & CURRENCY CONVERTER (PKR, USD, INR, AED, BTC, ETH, SOL)
    // -------------------------------------------------------------------------
    suspend fun getFinanceAndCurrency(
        queryType: String,
        symbolOrFrom: String,
        toCurrency: String = "PKR",
        amount: Double = 1.0
    ): JSONObject = withContext(Dispatchers.IO) {
        val mode = queryType.trim().lowercase(Locale.ROOT)
        val from = symbolOrFrom.trim().uppercase(Locale.ROOT)
        val to = toCurrency.trim().uppercase(Locale.ROOT)

        try {
            if (mode.contains("crypto") || from in setOf("BTC", "BITCOIN", "ETH", "ETHEREUM", "SOL", "SOLANA", "BNB", "XRP", "DOGE", "TON")) {
                val coinId = when (from) {
                    "BTC", "BITCOIN" -> "bitcoin"
                    "ETH", "ETHEREUM" -> "ethereum"
                    "SOL", "SOLANA" -> "solana"
                    "BNB" -> "binancecoin"
                    "XRP" -> "ripple"
                    "DOGE", "DOGECOIN" -> "dogecoin"
                    "TON" -> "the-open-network"
                    else -> symbolOrFrom.trim().lowercase(Locale.ROOT)
                }
                val vs = "${to.lowercase(Locale.ROOT)},usd"
                val url = "https://api.coingecko.com/api/v3/simple/price?ids=$coinId&vs_currencies=$vs&include_24hr_change=true"
                val body = httpGet(url) ?: return@withContext errorJson("Could not reach CoinGecko API.")
                val root = JSONObject(body)
                val coinObj = root.optJSONObject(coinId)
                    ?: return@withContext errorJson("Unknown cryptocurrency '$symbolOrFrom'.")
                val usdPrice = coinObj.optDouble("usd", 0.0)
                val localPrice = coinObj.optDouble(to.lowercase(Locale.ROOT), usdPrice)
                val change24h = coinObj.optDouble("usd_24h_change", 0.0)
                val totalVal = localPrice * amount
                JSONObject().apply {
                    put("status", "success")
                    put("asset", coinId)
                    put("price_usd", usdPrice)
                    put("price_${to.lowercase(Locale.ROOT)}", localPrice)
                    put("converted_total", String.format(Locale.US, "%.2f %s", totalVal, to))
                    put("change_24h_percent", String.format(Locale.US, "%.2f%%", change24h))
                    put(
                        "summary",
                        String.format(
                            Locale.US,
                            "%.4g %s = %,.2f %s (USD $%,.2f | 24h: %+.2f%%)",
                            amount, coinId.uppercase(Locale.US), totalVal, to, usdPrice * amount, change24h
                        )
                    )
                }
            } else {
                val url = "https://open.er-api.com/v6/latest/$from"
                val body = httpGet(url) ?: return@withContext errorJson("Could not reach live exchange-rate server.")
                val root = JSONObject(body)
                val rates = root.optJSONObject("rates")
                    ?: return@withContext errorJson("Invalid currency code '$from'.")
                val rate = rates.optDouble(to, -1.0)
                if (rate <= 0.0) return@withContext errorJson("Unsupported target currency '$to'.")
                val converted = amount * rate
                JSONObject().apply {
                    put("status", "success")
                    put("from", from)
                    put("to", to)
                    put("rate", rate)
                    put("converted", converted)
                    put(
                        "summary",
                        String.format(Locale.US, "%,.2f %s = %,.2f %s (1 %s = %.4f %s)", amount, from, converted, to, from, rate, to)
                    )
                }
            }
        } catch (e: Exception) {
            errorJson("Finance lookup error: ${e.message}")
        }
    }

    // -------------------------------------------------------------------------
    // 12. ISLAMIC NAMAZ / PRAYER TIMES & HIJRI DATE (Aladhan API - Karachi/Global)
    // -------------------------------------------------------------------------
    suspend fun getPrayerTimes(
        city: String = "Lahore",
        country: String = "Pakistan"
    ): JSONObject = withContext(Dispatchers.IO) {
        try {
            val c = URLEncoder.encode(city.ifBlank { "Lahore" }, "UTF-8")
            val co = URLEncoder.encode(country.ifBlank { "Pakistan" }, "UTF-8")
            // Method 1 = University of Islamic Sciences, Karachi
            val url = "https://api.aladhan.com/v1/timingsByCity?city=$c&country=$co&method=1"
            val body = httpGet(url) ?: return@withContext errorJson("Unable to fetch prayer timings right now.")
            val data = JSONObject(body).getJSONObject("data")
            val timings = data.getJSONObject("timings")
            val hijri = data.getJSONObject("date").getJSONObject("hijri")
            val hijriStr = "${hijri.optString("day")} ${hijri.getJSONObject("month").optString("en")} ${hijri.optString("year")} AH"

            val summary = "Prayer Times for $city, $country ($hijriStr): " +
                "Fajr ${timings.optString("Fajr")}, Sunrise ${timings.optString("Sunrise")}, " +
                "Dhuhr ${timings.optString("Dhuhr")}, Asr ${timings.optString("Asr")}, " +
                "Maghrib ${timings.optString("Maghrib")}, Isha ${timings.optString("Isha")}."

            JSONObject().apply {
                put("status", "success")
                put("city", city)
                put("hijri_date", hijriStr)
                put("fajr", timings.optString("Fajr"))
                put("dhuhr", timings.optString("Dhuhr"))
                put("asr", timings.optString("Asr"))
                put("maghrib", timings.optString("Maghrib"))
                put("isha", timings.optString("Isha"))
                put("summary", summary)
            }
        } catch (e: Exception) {
            errorJson("Prayer times lookup failed: ${e.message}")
        }
    }

    // -------------------------------------------------------------------------
    // 13. DEEP WEBSITE ARTICLE & PAGE READER (Headless Clean Text Extraction)
    // -------------------------------------------------------------------------
    suspend fun deepReadWebsite(url: String, maxChars: Int = 4500): JSONObject = withContext(Dispatchers.IO) {
        val normalizedUrl = if (url.startsWith("http://") || url.startsWith("https://")) {
            url.trim()
        } else {
            "https://${url.trim()}"
        }
        try {
            val html = httpGet(normalizedUrl)
                ?: return@withContext errorJson("Failed to fetch webpage '$normalizedUrl'.")
            val titleMatch = Regex("(?is)<title[^>]*>(.*?)</title>").find(html)
            val title = titleMatch?.groupValues?.getOrNull(1)?.replace(Regex("\\s+"), " ")?.trim().orEmpty()

            val cleaned = html
                .replace(Regex("(?is)<(script|style|noscript|svg|header|footer|nav)[^>]*>.*?</\\1>"), " ")
                .replace(Regex("(?is)<[^>]+>"), " ")
                .replace("&nbsp;", " ")
                .replace("&amp;", "&")
                .replace("&quot;", "\"")
                .replace("&#39;", "'")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace(Regex("\\s+"), " ")
                .trim()
                .take(maxChars.coerceIn(500, 9000))

            JSONObject().apply {
                put("status", "success")
                put("url", normalizedUrl)
                put("title", title)
                put("content", cleaned)
            }
        } catch (e: Exception) {
            errorJson("Webpage read failed: ${e.message}")
        }
    }

    // -------------------------------------------------------------------------
    // 14. SKILL MEMORY & LEARNED WORKFLOW MANAGER
    // -------------------------------------------------------------------------
    fun manageLearnedSkills(
        context: Context,
        action: String,
        goalOrQuery: String = "",
        stepsDescription: String = ""
    ): JSONObject {
        return when (action.trim().lowercase(Locale.ROOT)) {
            "list", "show" -> JSONObject().apply {
                put("status", "success")
                put("skills", SkillMemoryEngine.listSkillsReport(context))
            }
            "match", "find", "search" -> {
                val hint = SkillMemoryEngine.findBestSkillHint(context, goalOrQuery)
                JSONObject().apply {
                    put("status", "success")
                    put("match", hint ?: "No saved skill matched '$goalOrQuery'.")
                }
            }
            "delete", "remove", "forget" -> {
                val ok = SkillMemoryEngine.deleteSkill(context, goalOrQuery)
                JSONObject().apply {
                    put("status", if (ok) "success" else "not_found")
                    put("message", if (ok) "Deleted matching learned skill(s)." else "No matching learned skill found.")
                }
            }
            "save", "teach" -> {
                if (goalOrQuery.isBlank() || stepsDescription.isBlank()) {
                    errorJson("Provide both goalOrQuery and stepsDescription to teach a custom skill.")
                } else {
                    val steps = stepsDescription.split("->", ";", "\n")
                        .map { it.trim() }
                        .filter { it.isNotEmpty() }
                        .map { SavedSkillStep("custom_step", it) }
                    val saved = SkillMemoryEngine.saveOrUpdateSkill(context, goalOrQuery, steps)
                    JSONObject().apply {
                        put("status", "success")
                        put("message", "Learned custom skill '${saved.goal}' with ${saved.steps.size} steps.")
                    }
                }
            }
            else -> errorJson("Unsupported action '$action'. Use list, match, save, or delete.")
        }
    }

    // -------------------------------------------------------------------------
    // 15. CLOUD ANDROID / FLUTTER ZIP -> APK BUILDER (GitHub Actions API Port)
    // -------------------------------------------------------------------------
    suspend fun buildApkFromZipOnGitHub(
        context: Context,
        zipPathOrName: String,
        githubToken: String,
        repoName: String = "jarvis-cloud-apk-build"
    ): JSONObject = withContext(Dispatchers.IO) {
        val token = githubToken.trim()
        if (token.isEmpty()) {
            return@withContext errorJson("GitHub Personal Access Token (repo + workflow scope) is required to build APKs in the cloud.")
        }

        val zipFile = resolveLocalZipFile(context, zipPathOrName)
            ?: return@withContext errorJson("Could not locate .zip file '$zipPathOrName' in Downloads or storage.")

        try {
            val userJson = githubRequest("GET", "https://api.github.com/user", token, null)
                ?: return@withContext errorJson("GitHub authentication failed. Check your Personal Access Token.")
            val owner = JSONObject(userJson).optString("login")
            if (owner.isBlank()) return@withContext errorJson("Invalid GitHub user response.")

            // Create private/public build repo if not existing
            val createBody = JSONObject().apply {
                put("name", repoName)
                put("private", true)
                put("auto_init", true)
            }.toString()
            githubRequest("POST", "https://api.github.com/user/repos", token, createBody)

            val entries = mutableMapOf<String, ByteArray>()
            var isFlutter = false
            ZipInputStream(ByteArrayInputStream(zipFile.readBytes())).use { zis ->
                var entry = zis.nextEntry
                while (entry != null) {
                    if (!entry.isDirectory && !entry.name.contains("__MACOSX") && !entry.name.contains("/.git/")) {
                        val cleanName = entry.name.substringAfter("/", entry.name)
                        if (cleanName == "pubspec.yaml") isFlutter = true
                        val bytes = zis.readBytes()
                        if (bytes.size <= 3_500_000 && entries.size < 180) {
                            entries[cleanName] = bytes
                        }
                    }
                    entry = zis.nextEntry
                }
            }

            // Inject universal GitHub Actions workflow if missing
            val workflowPath = ".github/workflows/jarvis-apk-build.yml"
            if (!entries.keys.any { it.startsWith(".github/workflows/") }) {
                entries[workflowPath] = defaultApkWorkflowYaml(isFlutter).toByteArray(Charsets.UTF_8)
            }

            var uploadedCount = 0
            for ((relPath, bytes) in entries) {
                val putBody = JSONObject().apply {
                    put("message", "JARVIS Cloud APK upload: $relPath")
                    put("content", Base64.encodeToString(bytes, Base64.NO_WRAP))
                }.toString()
                val ok = githubRequest(
                    "PUT",
                    "https://api.github.com/repos/$owner/$repoName/contents/$relPath",
                    token,
                    putBody
                ) != null
                if (ok) uploadedCount++
            }

            val actionsUrl = "https://github.com/$owner/$repoName/actions"
            JSONObject().apply {
                put("status", "success")
                put("project_type", if (isFlutter) "Flutter" else "Native Android Gradle")
                put("files_uploaded", uploadedCount)
                put("actions_url", actionsUrl)
                put(
                    "message",
                    "Uploaded $uploadedCount source files from '${zipFile.name}' to $owner/$repoName and triggered GitHub Actions APK build. Track & download APK at: $actionsUrl"
                )
            }
        } catch (e: Exception) {
            errorJson("GitHub Cloud APK Builder error: ${e.message}")
        }
    }

    private fun resolveLocalZipFile(context: Context, pathOrName: String): File? {
        val direct = File(pathOrName)
        if (direct.exists() && direct.isFile) return direct
        val downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
        val inDownloads = File(downloads, pathOrName)
        if (inDownloads.exists()) return inDownloads
        return downloads.listFiles()?.firstOrNull {
            it.extension.equals("zip", ignoreCase = true) &&
                it.name.contains(pathOrName, ignoreCase = true)
        } ?: context.cacheDir.listFiles()?.firstOrNull {
            it.extension.equals("zip", ignoreCase = true) &&
                it.name.contains(pathOrName, ignoreCase = true)
        }
    }

    private fun defaultApkWorkflowYaml(isFlutter: Boolean): String {
        return if (isFlutter) {
            """
            name: JARVIS Cloud APK Build
            on: [push, workflow_dispatch]
            jobs:
              build:
                runs-on: ubuntu-latest
                steps:
                  - uses: actions/checkout@v4
                  - uses: actions/setup-java@v4
                    with:
                      distribution: 'temurin'
                      java-version: '17'
                  - uses: subosito/flutter-action@v2
                    with:
                      channel: 'stable'
                  - run: flutter pub get
                  - run: flutter build apk --release
                  - uses: actions/upload-artifact@v4
                    with:
                      name: release-apk
                      path: build/app/outputs/flutter-apk/*.apk
            """.trimIndent()
        } else {
            """
            name: JARVIS Cloud APK Build
            on: [push, workflow_dispatch]
            jobs:
              build:
                runs-on: ubuntu-latest
                steps:
                  - uses: actions/checkout@v4
                  - uses: actions/setup-java@v4
                    with:
                      distribution: 'temurin'
                      java-version: '17'
                  - uses: gradle/actions/setup-gradle@v4
                  - run: chmod +x gradlew && ./gradlew assembleDebug --no-daemon
                  - uses: actions/upload-artifact@v4
                    with:
                      name: debug-apk
                      path: app/build/outputs/apk/debug/*.apk
            """.trimIndent()
        }
    }

    private fun httpGet(url: String): String? {
        val req = Request.Builder()
            .url(url)
            .header("User-Agent", "Mozilla/5.0 (Android 14; Mobile) JarvisAssistant/1.8.8")
            .get()
            .build()
        httpClient.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) return null
            return resp.body?.string()
        }
    }

    private fun githubRequest(method: String, url: String, token: String, jsonBody: String?): String? {
        val mediaType = "application/json; charset=utf-8".toMediaType()
        val builder = Request.Builder()
            .url(url)
            .header("Authorization", "Bearer $token")
            .header("Accept", "application/vnd.github+json")
            .header("User-Agent", "Jarvis-Android-Assistant")
        when (method) {
            "POST" -> builder.post((jsonBody ?: "{}").toRequestBody(mediaType))
            "PUT" -> builder.put((jsonBody ?: "{}").toRequestBody(mediaType))
            else -> builder.get()
        }
        httpClient.newCall(builder.build()).execute().use { resp ->
            if (!resp.isSuccessful) return null
            return resp.body?.string() ?: ""
        }
    }

    private fun errorJson(msg: String): JSONObject = JSONObject().apply {
        put("status", "error")
        put("message", msg)
    }
}
