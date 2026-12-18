package ai.nayra.app

import android.accessibilityservice.AccessibilityService
import android.annotation.SuppressLint
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.IBinder
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.widget.TextView
import kotlin.math.hypot

class AuraVoiceService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        return START_NOT_STICKY
    }
}

class AuraOverlayService : Service() {
    companion object {
        const val ACTION_AURA_VOICE_TAP = "ai.nayra.app.ACTION_AURA_VOICE_TAP"

        @Volatile
        var isRunning: Boolean = false
            private set
    }

    private var windowManager: WindowManager? = null
    private var orbView: View? = null
    private var layoutParams: WindowManager.LayoutParams? = null

    override fun onBind(intent: Intent?): IBinder? = null

    @SuppressLint("ClickableViewAccessibility")
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            isRunning = false
            stopSelf()
            return START_NOT_STICKY
        }
        if (orbView != null) {
            isRunning = true
            return START_STICKY
        }

        val wm = getSystemService(Context.WINDOW_SERVICE) as? WindowManager ?: run {
            isRunning = false
            stopSelf()
            return START_NOT_STICKY
        }
        windowManager = wm

        val density = resources.displayMetrics.density
        val sizePx = (56 * density).toInt()
        val overlayType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val params = WindowManager.LayoutParams(
            sizePx,
            sizePx,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = (24 * density).toInt()
            y = (220 * density).toInt()
        }
        layoutParams = params

        val bubble = TextView(this).apply {
            text = "AURA"
            textSize = 11f
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor("#C93645"))
                setStroke((2 * density).toInt(), Color.parseColor("#FCEBEC"))
            }
            elevation = 8 * density
        }

        var startX = 0
        var startY = 0
        var touchX = 0f
        var touchY = 0f

        bubble.setOnTouchListener { _, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    startX = params.x
                    startY = params.y
                    touchX = event.rawX
                    touchY = event.rawY
                    true
                }

                MotionEvent.ACTION_MOVE -> {
                    params.x = startX + (event.rawX - touchX).toInt()
                    params.y = startY + (event.rawY - touchY).toInt()
                    runCatching { wm.updateViewLayout(bubble, params) }
                    true
                }

                MotionEvent.ACTION_UP -> {
                    val moved = hypot((event.rawX - touchX).toDouble(), (event.rawY - touchY).toDouble())
                    if (moved < 16.0) {
                        val launch = Intent(this@AuraOverlayService, MainActivity::class.java).apply {
                            action = ACTION_AURA_VOICE_TAP
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                        }
                        runCatching { startActivity(launch) }
                    }
                    true
                }

                else -> false
            }
        }

        val added = runCatching {
            wm.addView(bubble, params)
            true
        }.getOrDefault(false)

        if (!added) {
            isRunning = false
            stopSelf()
            return START_NOT_STICKY
        }

        orbView = bubble
        isRunning = true
        return START_STICKY
    }

    override fun onDestroy() {
        isRunning = false
        orbView?.let { view ->
            runCatching { windowManager?.removeViewImmediate(view) }
        }
        orbView = null
        windowManager = null
        layoutParams = null
        super.onDestroy()
    }
}

class AuraNotificationListenerService : NotificationListenerService() {
    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        // Explicit user-enabled notification listener hook; passive unless queried by user.
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        // No-op when user has not requested active notification tracking.
    }
}

class AuraAccessibilityService : AccessibilityService() {
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Explicit user-enabled accessibility hook; no background action without user request.
    }

    override fun onInterrupt() {
        // Cleanly handle service interruption.
    }
}
