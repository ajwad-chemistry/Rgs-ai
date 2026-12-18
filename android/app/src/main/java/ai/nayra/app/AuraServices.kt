package ai.nayra.app

import android.accessibilityservice.AccessibilityService
import android.annotation.SuppressLint
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.SweepGradient
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin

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
        val sizePx = (72 * density).toInt()
        val maxX = (dm.widthPixels - sizePx).coerceAtLeast(0)
        val maxY = (dm.heightPixels - sizePx).coerceAtLeast(0)
        val prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val savedX = prefs.getInt(KEY_ORB_X, (20 * density).toInt()).coerceIn(0, maxX)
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

        val bubble = FloatingAnimatedOrbView(this, density)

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

/**
 * Custom animated futuristic Light Red + White glass floating orb with swirling plasma ribbons
 * and orbiting luminous particles (no text label).
 */
private class FloatingAnimatedOrbView(
    context: Context,
    private val density: Float,
) : View(context) {

    private data class Particle(
        val orbitMul: Float,
        val speed: Float,
        val phase: Float,
        val radiusDp: Float,
        val tilt: Float,
        val isWhite: Boolean,
    )

    private val particles = listOf(
        Particle(1.16f, 1.45f, 0.2f, 2.3f, 0.28f, true),
        Particle(1.24f, -1.15f, 1.4f, 1.9f, -0.35f, false),
        Particle(1.10f, 1.90f, 2.5f, 1.6f, 0.45f, true),
        Particle(1.30f, 0.95f, 3.6f, 2.2f, -0.22f, false),
        Particle(1.18f, -1.65f, 4.7f, 1.7f, 0.18f, true),
        Particle(1.26f, 1.30f, 5.4f, 1.5f, -0.42f, true),
        Particle(0.76f, 2.20f, 0.9f, 1.8f, 0.50f, true),
        Particle(0.84f, -2.05f, 3.1f, 1.6f, -0.48f, false),
    )

    private val startMs = SystemClock.uptimeMillis()
    private val animHandler = Handler(Looper.getMainLooper())
    private var running = false

    private val glowPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val corePaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val swirlPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val rimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
    }
    private val specularPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val particlePaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val swirlMatrix = Matrix()
    private val arcBounds = RectF()

    private var cachedR = -1f
    private var sweepShader: SweepGradient? = null

    private val frameTick = object : Runnable {
        override fun run() {
            if (!running) return
            invalidate()
            animHandler.postDelayed(this, 22L)
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        running = true
        animHandler.removeCallbacks(frameTick)
        animHandler.post(frameTick)
    }

    override fun onDetachedFromWindow() {
        running = false
        animHandler.removeCallbacks(frameTick)
        super.onDetachedFromWindow()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        val t = (SystemClock.uptimeMillis() - startMs) / 1000f
        val cx = w * 0.5f
        val cy = h * 0.5f
        val pulse = 1f + 0.045f * sin(t * 2.6f)
        val orbR = (minOf(w, h) * 0.32f) * pulse

        // 1. Soft breathing outer aura
        val auraR = orbR * 1.48f
        glowPaint.shader = RadialGradient(
            cx,
            cy,
            auraR,
            intArrayOf(
                Color.argb(125, 255, 72, 102),
                Color.argb(58, 255, 180, 194),
                Color.TRANSPARENT,
            ),
            floatArrayOf(0.28f, 0.68f, 1f),
            Shader.TileMode.CLAMP,
        )
        canvas.drawCircle(cx, cy, auraR, glowPaint)

        // 2. Iridescent Light Red + Pearl White glass sphere core
        corePaint.shader = RadialGradient(
            cx - orbR * 0.28f,
            cy - orbR * 0.28f,
            orbR * 1.25f,
            intArrayOf(
                Color.parseColor("#FFFFFF"),
                Color.parseColor("#FFD6DE"),
                Color.parseColor("#FF5272"),
                Color.parseColor("#C93645"),
            ),
            floatArrayOf(0f, 0.34f, 0.74f, 1f),
            Shader.TileMode.CLAMP,
        )
        canvas.drawCircle(cx, cy, orbR, corePaint)

        // 3. Swirling luminous plasma ribbon inside/around sphere
        if (cachedR != orbR || sweepShader == null) {
            cachedR = orbR
            sweepShader = SweepGradient(
                cx,
                cy,
                intArrayOf(
                    Color.argb(0, 255, 255, 255),
                    Color.argb(215, 255, 255, 255),
                    Color.argb(190, 255, 118, 144),
                    Color.argb(0, 255, 255, 255),
                ),
                floatArrayOf(0f, 0.32f, 0.68f, 1f),
            )
        }
        swirlMatrix.setRotate((t * 95f) % 360f, cx, cy)
        sweepShader?.setLocalMatrix(swirlMatrix)
        swirlPaint.shader = sweepShader
        swirlPaint.strokeWidth = 2.2f * density
        arcBounds.set(cx - orbR * 0.78f, cy - orbR * 0.78f, cx + orbR * 0.78f, cy + orbR * 0.78f)
        canvas.drawArc(arcBounds, (t * 80f) % 360f, 195f, false, swirlPaint)

        swirlMatrix.setRotate((-t * 68f) % 360f, cx, cy)
        sweepShader?.setLocalMatrix(swirlMatrix)
        swirlPaint.strokeWidth = 1.6f * density
        arcBounds.set(cx - orbR * 1.08f, cy - orbR * 1.08f, cx + orbR * 1.08f, cy + orbR * 1.08f)
        canvas.drawArc(arcBounds, (-t * 62f + 110f) % 360f, 150f, false, swirlPaint)

        // 4. Glossy glass rim + top-left pearl specular highlight
        rimPaint.strokeWidth = 1.4f * density
        rimPaint.color = Color.argb(220, 255, 255, 255)
        canvas.drawCircle(cx, cy, orbR, rimPaint)

        specularPaint.shader = RadialGradient(
            cx - orbR * 0.34f,
            cy - orbR * 0.36f,
            orbR * 0.56f,
            intArrayOf(Color.argb(225, 255, 255, 255), Color.TRANSPARENT),
            floatArrayOf(0f, 1f),
            Shader.TileMode.CLAMP,
        )
        canvas.drawCircle(cx - orbR * 0.26f, cy - orbR * 0.28f, orbR * 0.52f, specularPaint)

        // 5. Orbiting glowing floating particles around & across the orb
        for (p in particles) {
            val angle = t * p.speed + p.phase
            val rx = orbR * p.orbitMul
            val ry = orbR * p.orbitMul * (0.62f + 0.18f * cos(t * 0.9f + p.phase))
            val localX = rx * cos(angle)
            val localY = ry * sin(angle)
            val px = cx + localX * cos(p.tilt) - localY * sin(p.tilt)
            val py = cy + localX * sin(p.tilt) + localY * cos(p.tilt)
            val twinkle = 0.55f + 0.45f * sin(t * 3.8f + p.phase * 2.1f)
            val pr = p.radiusDp * density * (0.85f + 0.3f * twinkle)

            particlePaint.color = if (p.isWhite) {
                Color.argb((235 * twinkle).toInt().coerceIn(70, 255), 255, 255, 255)
            } else {
                Color.argb((235 * twinkle).toInt().coerceIn(70, 255), 255, 62, 98)
            }
            canvas.drawCircle(px, py, pr, particlePaint)

            // Soft particle bloom
            particlePaint.color = if (p.isWhite) {
                Color.argb((85 * twinkle).toInt(), 255, 210, 220)
            } else {
                Color.argb((85 * twinkle).toInt(), 255, 80, 112)
            }
            canvas.drawCircle(px, py, pr * 2.1f, particlePaint)
        }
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
