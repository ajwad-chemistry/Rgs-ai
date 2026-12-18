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
import android.os.Handler
import android.os.IBinder
import android.os.Looper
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
        const val ACTION_AURA_OPEN_CHAT = "ai.nayra.app.ACTION_AURA_OPEN_CHAT"
        private const val PREFS = "nayra_settings"
        private const val KEY_ORB_X = "orb_x"
        private const val KEY_ORB_Y = "orb_y"
        private const val KEY_ORB_ENABLED = "orb_enabled"

        @Volatile
        var isRunning: Boolean = false
            private set
    }

    private var windowManager: WindowManager? = null
    private var orbView: View? = null
    private var layoutParams: WindowManager.LayoutParams? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private var longPressRunnable: Runnable? = null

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

        val dm = resources.displayMetrics
        val density = dm.density
        val sizePx = (56 * density).toInt()
        val maxX = (dm.widthPixels - sizePx).coerceAtLeast(0)
        val maxY = (dm.heightPixels - sizePx).coerceAtLeast(0)
        val prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val savedX = prefs.getInt(KEY_ORB_X, (24 * density).toInt()).coerceIn(0, maxX)
        val savedY = prefs.getInt(KEY_ORB_Y, (220 * density).toInt()).coerceIn(0, maxY)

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
            x = savedX
            y = savedY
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
        var longPressed = false
        var dragged = false

        bubble.setOnTouchListener { _, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    startX = params.x
                    startY = params.y
                    touchX = event.rawX
                    touchY = event.rawY
                    longPressed = false
                    dragged = false
                    longPressRunnable?.let { mainHandler.removeCallbacks(it) }
                    val r = Runnable {
                        if (!dragged) {
                            longPressed = true
                            val voiceIntent = Intent(this@AuraOverlayService, MainActivity::class.java).apply {
                                action = ACTION_AURA_VOICE_TAP
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                            }
                            runCatching { startActivity(voiceIntent) }
                        }
                    }
                    longPressRunnable = r
                    mainHandler.postDelayed(r, 550L)
                    true
                }

                MotionEvent.ACTION_MOVE -> {
                    val moved = hypot((event.rawX - touchX).toDouble(), (event.rawY - touchY).toDouble())
                    if (moved >= 16.0) {
                        dragged = true
                        longPressRunnable?.let { mainHandler.removeCallbacks(it) }
                    }
                    params.x = (startX + (event.rawX - touchX).toInt()).coerceIn(0, maxX)
                    params.y = (startY + (event.rawY - touchY).toInt()).coerceIn(0, maxY)
                    runCatching { wm.updateViewLayout(bubble, params) }
                    true
                }

                MotionEvent.ACTION_UP -> {
                    longPressRunnable?.let { mainHandler.removeCallbacks(it) }
                    longPressRunnable = null
                    if (dragged) {
                        prefs.edit().putInt(KEY_ORB_X, params.x).putInt(KEY_ORB_Y, params.y).apply()
                    } else if (!longPressed) {
                        val launch = Intent(this@AuraOverlayService, MainActivity::class.java).apply {
                            action = ACTION_AURA_VOICE_TAP
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                        }
                        runCatching { startActivity(launch) }
                    }
                    true
                }

                MotionEvent.ACTION_CANCEL -> {
                    longPressRunnable?.let { mainHandler.removeCallbacks(it) }
                    longPressRunnable = null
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

    override fun onTaskRemoved(rootIntent: Intent?) {
        val prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (!prefs.getBoolean(KEY_ORB_ENABLED, false)) {
            stopSelf()
        }
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        isRunning = false
        longPressRunnable?.let { mainHandler.removeCallbacks(it) }
        longPressRunnable = null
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
    companion object {
        @Volatile
        var isConnected: Boolean = false
            private set
    }

    override fun onListenerConnected() {
        isConnected = true
        super.onListenerConnected()
    }

    override fun onListenerDisconnected() {
        isConnected = false
        super.onListenerDisconnected()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        // Explicit user-enabled notification listener hook; passive unless queried by user.
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        // No-op when user has not requested active notification tracking.
    }
}

class AuraAccessibilityService : AccessibilityService() {
    companion object {
        @Volatile
        var isConnected: Boolean = false
            private set
    }

    override fun onServiceConnected() {
        isConnected = true
        super.onServiceConnected()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Respect security boundaries: never capture or relay password fields.
        if (event?.isPassword == true) return
    }

    override fun onInterrupt() {
        // Cleanly handle service interruption without crashing.
    }

    override fun onDestroy() {
        isConnected = false
        super.onDestroy()
    }
}
