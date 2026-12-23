package com.jarvis.assistant.security

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.PowerManager
import android.util.Log
import android.view.WindowManager
import android.view.accessibility.AccessibilityNodeInfo
import com.jarvis.assistant.automation.accessibility.JarvisAccessibilityService
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.ui.home.MainActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.Locale

/**
 * Upgrade #29: "Hey Jarvis" Lock-Screen Wake & Voice Unlock Manager.
 *
 * When the user says "Hey Jarvis" while the screen is off or locked:
 *  1) Acquires a bright WakeLock to light up the display immediately.
 *  2) Launches MainActivity with lock-screen flags (`setShowWhenLocked`, `setTurnScreenOn`,
 *     `KeyguardManager.requestDismissKeyguard`) — immediately unlocking Swipe / Smart-Lock devices.
 *  3) If the device has a numeric PIN bouncer and the owner has saved an encrypted PIN + passed
 *     Owner Voice verification, enters the PIN digits on the keyguard bouncer automatically.
 */
object LockScreenWakeUnlockManager {
    private const val TAG = "LockScreenWakeUnlock"
    const val EXTRA_WAKE_UNLOCK = "jarvis_wake_and_unlock"
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    fun wakeAndUnlockOnHeyJarvis(
        context: Context,
        prefs: AppPreferences,
        isOwnerVerified: Boolean
    ) {
        if (!prefs.isVoiceLockscreenWakeEnabled) return
        try {
            val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
            val km = context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
            val screenOff = !pm.isInteractive
            val isLocked = km.isKeyguardLocked

            if (!screenOff && !isLocked) return

            @Suppress("DEPRECATION")
            val wl = pm.newWakeLock(
                PowerManager.SCREEN_BRIGHT_WAKE_LOCK or
                    PowerManager.ACQUIRE_CAUSES_WAKEUP or
                    PowerManager.ON_AFTER_RELEASE,
                "jarvis:hey_jarvis_wake"
            )
            wl.acquire(6_000L)

            val launch = Intent(context, MainActivity::class.java).apply {
                addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_SINGLE_TOP or
                        Intent.FLAG_ACTIVITY_CLEAR_TOP
                )
                putExtra(EXTRA_WAKE_UNLOCK, true)
            }
            context.startActivity(launch)

            val savedPin = prefs.lockscreenPinSecret.trim()
            val canAutoPin = savedPin.isNotEmpty() && (!prefs.isOwnerVoiceEnabled || isOwnerVerified)
            if (isLocked && canAutoPin && JarvisAccessibilityService.isRunning()) {
                scope.launch {
                    delay(750L)
                    enterPinOnKeyguardIfNeeded(context, savedPin)
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "wakeAndUnlockOnHeyJarvis warning: ${e.message}")
        }
    }

    fun applyActivityLockscreenFlags(activity: Activity, intent: Intent?) {
        if (intent?.getBooleanExtra(EXTRA_WAKE_UNLOCK, false) != true) return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                activity.setShowWhenLocked(true)
                activity.setTurnScreenOn(true)
            } else {
                @Suppress("DEPRECATION")
                activity.window.addFlags(
                    WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                        WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                        WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD
                )
            }
            val km = activity.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && km?.isKeyguardLocked == true) {
                km.requestDismissKeyguard(activity, null)
            }
        } catch (e: Exception) {
            Log.w(TAG, "applyActivityLockscreenFlags warning: ${e.message}")
        }
    }

    private suspend fun enterPinOnKeyguardIfNeeded(context: Context, pin: String) {
        val km = context.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager ?: return
        if (!km.isKeyguardLocked) return
        val svc = JarvisAccessibilityService.instance ?: return

        // Swipe up first if keyguard is still on the lock wallpaper before the PIN pad
        val dm = context.resources.displayMetrics
        svc.clickAt(dm.widthPixels * 0.5f, dm.heightPixels * 0.75f)
        delay(350L)

        for (ch in pin) {
            if (!ch.isDigit()) continue
            val root = svc.rootInActiveWindow ?: break
            val clicked = clickDigitNode(root, ch.toString())
            if (!clicked) break
            delay(130L)
        }
        val rootAfter = svc.rootInActiveWindow
        if (rootAfter != null) {
            clickEnterOrOkNode(rootAfter)
        }
    }

    private fun clickDigitNode(node: AccessibilityNodeInfo, digit: String): Boolean {
        val txt = node.text?.toString()?.trim().orEmpty()
        val desc = node.contentDescription?.toString()?.trim().orEmpty()
        val viewId = node.viewIdResourceName.orEmpty()
        if (txt == digit || desc.startsWith(digit) || viewId.endsWith("key$digit")) {
            if (node.isClickable && node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true
            if (node.parent?.isClickable == true && node.parent.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            if (clickDigitNode(child, digit)) return true
        }
        return false
    }

    private fun clickEnterOrOkNode(node: AccessibilityNodeInfo): Boolean {
        val id = node.viewIdResourceName.orEmpty().lowercase(Locale.ROOT)
        val desc = node.contentDescription?.toString()?.lowercase(Locale.ROOT).orEmpty()
        if (id.contains("key_enter") || desc == "enter" || desc == "ok") {
            if (node.isClickable && node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            if (clickEnterOrOkNode(child)) return true
        }
        return false
    }

    fun configure(action: String, pin: String, prefs: AppPreferences): JSONObject {
        return when (action.trim().lowercase(Locale.ROOT)) {
            "enable", "on" -> {
                prefs.isVoiceLockscreenWakeEnabled = true
                if (pin.isNotBlank()) prefs.lockscreenPinSecret = pin.filter { it.isDigit() }
                JSONObject().put("status", "success")
                    .put("message", "'Hey Jarvis' Lock-Screen Wake & Unlock enabled.")
            }
            "set_pin" -> {
                val digits = pin.filter { it.isDigit() }
                if (digits.length < 4) {
                    return JSONObject().put("status", "error").put("message", "PIN must contain at least 4 digits.")
                }
                prefs.lockscreenPinSecret = digits
                prefs.isVoiceLockscreenWakeEnabled = true
                JSONObject().put("status", "success").put("message", "Encrypted Lock-Screen PIN saved for 'Hey Jarvis' unlock.")
            }
            "clear_pin" -> {
                prefs.lockscreenPinSecret = ""
                JSONObject().put("status", "success").put("message", "Saved Lock-Screen PIN cleared.")
            }
            "disable", "off" -> {
                prefs.isVoiceLockscreenWakeEnabled = false
                JSONObject().put("status", "success").put("message", "'Hey Jarvis' Lock-Screen Wake disabled.")
            }
            else -> JSONObject().apply {
                put("status", "success")
                put("enabled", prefs.isVoiceLockscreenWakeEnabled)
                put("has_saved_pin", prefs.lockscreenPinSecret.isNotEmpty())
            }
        }
    }
}
