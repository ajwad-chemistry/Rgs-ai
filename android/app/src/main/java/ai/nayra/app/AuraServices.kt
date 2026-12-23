package ai.nayra.app

import android.accessibilityservice.AccessibilityService
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.SweepGradient
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.view.Choreographer
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.util.Base64
import android.view.accessibility.AccessibilityEvent
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin

class AuraVoiceService : Service() {
    companion object {
        const val ACTION_START_PCM_STREAM = "ai.nayra.app.ACTION_START_PCM_STREAM"
        const val ACTION_STOP_PCM_STREAM = "ai.nayra.app.ACTION_STOP_PCM_STREAM"
        private const val CHANNEL_ID = "aura_audio_stream"
        private const val NOTIFICATION_ID = 4301
        private const val SAMPLE_RATE_HZ = 16_000
        private const val CHUNK_BYTES = 3_200 // 100 ms, mono PCM s16le
    }

    @Volatile private var capturing = false
    private var recorder: AudioRecord? = null
    private var captureThread: Thread? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START_PCM_STREAM -> startPcmStream()
            ACTION_STOP_PCM_STREAM -> stopPcmStream(stopService = true)
            else -> stopSelf(startId)
        }
        // Audio capture is opt-in and session-scoped; the service is never restored after process death.
        return START_NOT_STICKY
    }

    @SuppressLint("ForegroundServiceType")
    private fun startPcmStream() {
        if (capturing) return
        if (androidx.core.content.ContextCompat.checkSelfPermission(
                this,
                android.Manifest.permission.RECORD_AUDIO,
            ) != android.content.pm.PackageManager.PERMISSION_GRANTED
        ) {
            IrisEventBus.emit("audio_stream_error", JSONObject().put("error", "Microphone permission is not granted."))
            stopSelf()
            return
        }

        createNotificationChannel()
        val stopIntent = PendingIntent.getService(
            this,
            4302,
            Intent(this, AuraVoiceService::class.java).setAction(ACTION_STOP_PCM_STREAM),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("AURA audio stream active")
            .setContentText("16 kHz microphone stream · session only")
            .setCategory(Notification.CATEGORY_SERVICE)
            .setOngoing(true)
            .addAction(android.R.drawable.ic_media_pause, "Stop", stopIntent)
            .build()
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (_: Exception) {
            IrisEventBus.emit("audio_stream_error", JSONObject().put("error", "Android could not start the microphone foreground service."))
            stopSelf()
            return
        }

        val minimum = AudioRecord.getMinBufferSize(
            SAMPLE_RATE_HZ,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
        )
        if (minimum <= 0) {
            IrisEventBus.emit("audio_stream_error", JSONObject().put("error", "16 kHz microphone capture is unavailable on this device."))
            stopPcmStream(stopService = true)
            return
        }
        val bufferSize = maxOf(minimum, CHUNK_BYTES * 2)
        val audioRecord = try {
            AudioRecord(
                MediaRecorder.AudioSource.VOICE_RECOGNITION,
                SAMPLE_RATE_HZ,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                bufferSize,
            )
        } catch (_: Exception) {
            null
        }
        if (audioRecord == null || audioRecord.state != AudioRecord.STATE_INITIALIZED) {
            runCatching { audioRecord?.release() }
            IrisEventBus.emit("audio_stream_error", JSONObject().put("error", "Could not initialize microphone capture."))
            stopPcmStream(stopService = true)
            return
        }

        try {
            audioRecord.startRecording()
        } catch (_: Exception) {
            runCatching { audioRecord.release() }
            IrisEventBus.emit("audio_stream_error", JSONObject().put("error", "Microphone capture did not start."))
            stopPcmStream(stopService = true)
            return
        }
        recorder = audioRecord
        capturing = true
        IrisEventBus.emit("audio_stream", JSONObject().put("enabled", true).put("sampleRate", SAMPLE_RATE_HZ).put("channels", 1).put("format", "PCM_S16LE"))

        captureThread = Thread({
            val buffer = ByteArray(CHUNK_BYTES)
            while (capturing && !Thread.currentThread().isInterrupted) {
                val count = try {
                    audioRecord.read(buffer, 0, buffer.size, AudioRecord.READ_BLOCKING)
                } catch (_: Exception) {
                    -1
                }
                if (count > 0 && IrisEventBus.hasSubscribers()) {
                    val chunk = if (count == buffer.size) buffer else buffer.copyOf(count)
                    IrisEventBus.emit(
                        "audio_pcm",
                        JSONObject()
                            .put("sampleRate", SAMPLE_RATE_HZ)
                            .put("channels", 1)
                            .put("format", "PCM_S16LE")
                            .put("data", Base64.encodeToString(chunk, Base64.NO_WRAP)),
                    )
                } else if (count < 0) {
                    break
                }
            }
        }, "AuraPcmCapture").apply { isDaemon = true; start() }
    }

    private fun stopPcmStream(stopService: Boolean) {
        capturing = false
        runCatching { recorder?.stop() }
        runCatching { captureThread?.join(350) }
        runCatching { recorder?.release() }
        recorder = null
        captureThread = null
        IrisEventBus.emit("audio_stream", JSONObject().put("enabled", false))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        if (stopService) stopSelf()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "AURA audio streaming", NotificationManager.IMPORTANCE_LOW)
                .apply { description = "Visible while a user-started microphone PCM stream is active." },
        )
    }

    override fun onDestroy() {
        stopPcmStream(stopService = false)
        super.onDestroy()
    }
}

class AuraOverlayService : Service() {
    companion object {
        const val ACTION_AURA_VOICE_TAP = "ai.nayra.app.ACTION_AURA_VOICE_TAP"
        const val ACTION_AURA_OPEN_CHAT = "ai.nayra.app.ACTION_AURA_OPEN_CHAT"
        const val ACTION_AURA_ORB_STATE = "ai.nayra.app.ACTION_AURA_ORB_STATE"
        const val EXTRA_ORB_STATE = "orb_state"
        private const val PREFS = "nayra_settings"
        private const val KEY_ORB_X = "orb_x"
        private const val KEY_ORB_Y = "orb_y"
        private const val KEY_ORB_ENABLED = "orb_enabled"

        @Volatile
        var isRunning: Boolean = false
            private set

        @Volatile
        var currentOrbState: String = "idle"
            private set
    }

    private var windowManager: WindowManager? = null
    private var orbView: FloatingAnimatedOrbView? = null
    private var layoutParams: WindowManager.LayoutParams? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private var longPressRunnable: Runnable? = null
    private var edgeSnapRunnable: Runnable? = null

    override fun onBind(intent: Intent?): IBinder? = null

    @SuppressLint("ClickableViewAccessibility")
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_AURA_ORB_STATE) {
            val nextState = intent.getStringExtra(EXTRA_ORB_STATE)?.trim()?.lowercase().orEmpty()
            if (nextState.isNotEmpty()) {
                currentOrbState = nextState
                orbView?.setOrbState(nextState)
            }
            if (orbView != null) {
                isRunning = true
                return START_STICKY
            }
        }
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
        val edgeMarginPx = (10 * density).toInt()
        val maxX = (dm.widthPixels - sizePx).coerceAtLeast(0)
        val maxY = (dm.heightPixels - sizePx).coerceAtLeast(0)
        val prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val savedX = prefs.getInt(KEY_ORB_X, (16 * density).toInt()).coerceIn(0, maxX)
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

        val bubble = FloatingAnimatedOrbView(this, density).apply {
            setOrbState(currentOrbState)
        }

        var startX = 0
        var startY = 0
        var touchX = 0f
        var touchY = 0f
        var longPressed = false
        var dragged = false

        fun cancelEdgeSnap() {
            edgeSnapRunnable?.let { mainHandler.removeCallbacks(it) }
            edgeSnapRunnable = null
        }

        fun springSnapToNearestEdge() {
            cancelEdgeSnap()
            val targetX = if (params.x + sizePx / 2 < dm.widthPixels / 2) {
                edgeMarginPx.coerceAtMost(maxX)
            } else {
                (maxX - edgeMarginPx).coerceAtLeast(0)
            }
            var posX = params.x.toFloat()
            var velX = 0f
            val runner = object : Runnable {
                override fun run() {
                    val dt = 0.016f
                    val accel = (targetX - posX) * 260f - velX * 24f
                    velX += accel * dt
                    posX += velX * dt
                    params.x = posX.toInt().coerceIn(0, maxX)
                    runCatching { wm.updateViewLayout(bubble, params) }
                    if (abs(targetX - posX) < 1.2f && abs(velX) < 8f) {
                        params.x = targetX
                        runCatching { wm.updateViewLayout(bubble, params) }
                        prefs.edit().putInt(KEY_ORB_X, params.x).putInt(KEY_ORB_Y, params.y).apply()
                        edgeSnapRunnable = null
                    } else {
                        mainHandler.postDelayed(this, 16L)
                    }
                }
            }
            edgeSnapRunnable = runner
            mainHandler.post(runner)
        }

        bubble.setOnTouchListener { _, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    cancelEdgeSnap()
                    bubble.setInteractionActive(pressed = true, dragging = false)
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
                            bubble.setInteractionActive(pressed = false, dragging = false)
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
                        bubble.setInteractionActive(pressed = true, dragging = true)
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
                    bubble.setInteractionActive(pressed = false, dragging = false)
                    if (dragged) {
                        springSnapToNearestEdge()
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
                    bubble.setInteractionActive(pressed = false, dragging = false)
                    if (dragged) springSnapToNearestEdge()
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
        edgeSnapRunnable?.let { mainHandler.removeCallbacks(it) }
        edgeSnapRunnable = null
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
    private val choreographer = Choreographer.getInstance()
    private var running = false
    private var lastFrameNs = 0L
    private var orbState = "idle"
    private var isPressed = false
    private var isDragging = false

    // Damped spring scale for tactile press/release rebound
    private var springScale = 1f
    private var springScaleVel = 0f

    private val glowPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val corePaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val swirlPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val rimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
    }
    private val pulseRingPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
    }
    private val specularPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val particlePaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val swirlMatrix = Matrix()
    private val arcBounds = RectF()

    private var cachedR = -1f
    private var cachedCx = -1f
    private var cachedCy = -1f
    private var sweepShader: SweepGradient? = null
    private var auraShader: RadialGradient? = null
    private var coreShader: RadialGradient? = null
    private var specularShader: RadialGradient? = null

    fun setOrbState(state: String) {
        orbState = state.lowercase()
    }

    fun setInteractionActive(pressed: Boolean, dragging: Boolean) {
        isPressed = pressed
        isDragging = dragging
    }

    private fun isHighFrameRateState(): Boolean {
        return isPressed || isDragging ||
            orbState == "listening" || orbState == "thinking" || orbState == "speaking" ||
            abs(1f - springScale) > 0.005f || abs(springScaleVel) > 0.01f
    }

    private val frameCallback = object : Choreographer.FrameCallback {
        override fun doFrame(frameTimeNanos: Long) {
            if (!running) return
            val minIntervalNs = if (isHighFrameRateState()) 15_000_000L else 45_000_000L
            if (lastFrameNs == 0L || (frameTimeNanos - lastFrameNs) >= minIntervalNs) {
                val dt = if (lastFrameNs == 0L) 0.016f else ((frameTimeNanos - lastFrameNs) / 1_000_000_000f).coerceIn(0.004f, 0.05f)
                lastFrameNs = frameTimeNanos
                val targetScale = if (isPressed) 0.88f else 1.0f
                val accel = (targetScale - springScale) * 290f - springScaleVel * 20f
                springScaleVel += accel * dt
                springScale = (springScale + springScaleVel * dt).coerceIn(0.75f, 1.15f)
                invalidate()
            }
            choreographer.postFrameCallback(this)
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        running = true
        lastFrameNs = 0L
        choreographer.removeFrameCallback(frameCallback)
        choreographer.postFrameCallback(frameCallback)
    }

    override fun onDetachedFromWindow() {
        running = false
        choreographer.removeFrameCallback(frameCallback)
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
        val activeBoost = when (orbState) {
            "speaking" -> 1.07f
            "listening" -> 1.04f
            "thinking" -> 1.02f
            else -> 1.0f
        }
        val speedMul = when (orbState) {
            "thinking" -> 1.85f
            "speaking" -> 1.55f
            "listening" -> 1.35f
            else -> 1.0f
        }
        val pulse = 1f + 0.045f * sin(t * 2.6f)
        val orbR = (minOf(w, h) * 0.30f) * pulse * springScale * activeBoost

        if (cachedR != orbR || cachedCx != cx || cachedCy != cy || auraShader == null) {
            cachedR = orbR
            cachedCx = cx
            cachedCy = cy
            val auraR = orbR * 1.48f
            auraShader = RadialGradient(
                cx,
                cy,
                auraR,
                intArrayOf(
                    Color.argb(135, 255, 72, 102),
                    Color.argb(62, 255, 180, 194),
                    Color.TRANSPARENT,
                ),
                floatArrayOf(0.28f, 0.68f, 1f),
                Shader.TileMode.CLAMP,
            )
            coreShader = RadialGradient(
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
            specularShader = RadialGradient(
                cx - orbR * 0.34f,
                cy - orbR * 0.36f,
                orbR * 0.56f,
                intArrayOf(Color.argb(225, 255, 255, 255), Color.TRANSPARENT),
                floatArrayOf(0f, 1f),
                Shader.TileMode.CLAMP,
            )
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

        // 1. Soft breathing outer aura (cached shader)
        val auraR = orbR * 1.48f
        glowPaint.shader = auraShader
        canvas.drawCircle(cx, cy, auraR, glowPaint)

        // 1b. Active voice/thinking acoustic pulse rings
        if (orbState == "listening" || orbState == "speaking") {
            for (i in 0..1) {
                val phase = ((t * (if (orbState == "speaking") 1.15f else 0.8f) + i * 0.5f) % 1f)
                val ringR = if (orbState == "listening") {
                    orbR * (1.42f - phase * 0.40f)
                } else {
                    orbR * (0.98f + phase * 0.48f)
                }
                val alpha = (sin(phase * PI).toFloat() * 190f).toInt().coerceIn(0, 220)
                pulseRingPaint.color = Color.argb(alpha, 255, 59, 92)
                pulseRingPaint.strokeWidth = 1.6f * density
                canvas.drawCircle(cx, cy, ringR, pulseRingPaint)
            }
        }

        // 2. Iridescent Light Red + Pearl White glass sphere core (cached shader)
        corePaint.shader = coreShader
        canvas.drawCircle(cx, cy, orbR, corePaint)

        // 3. Swirling luminous plasma ribbon inside/around sphere
        swirlMatrix.setRotate((t * 95f * speedMul) % 360f, cx, cy)
        sweepShader?.setLocalMatrix(swirlMatrix)
        swirlPaint.shader = sweepShader
        swirlPaint.strokeWidth = 2.2f * density
        arcBounds.set(cx - orbR * 0.78f, cy - orbR * 0.78f, cx + orbR * 0.78f, cy + orbR * 0.78f)
        canvas.drawArc(arcBounds, (t * 80f * speedMul) % 360f, 195f, false, swirlPaint)

        swirlMatrix.setRotate((-t * 68f * speedMul) % 360f, cx, cy)
        sweepShader?.setLocalMatrix(swirlMatrix)
        swirlPaint.strokeWidth = 1.6f * density
        arcBounds.set(cx - orbR * 1.08f, cy - orbR * 1.08f, cx + orbR * 1.08f, cy + orbR * 1.08f)
        canvas.drawArc(arcBounds, (-t * 62f * speedMul + 110f) % 360f, 150f, false, swirlPaint)

        // 4. Glossy glass rim + top-left pearl specular highlight
        rimPaint.strokeWidth = 1.4f * density
        rimPaint.color = Color.argb(220, 255, 255, 255)
        canvas.drawCircle(cx, cy, orbR, rimPaint)

        specularPaint.shader = specularShader
        canvas.drawCircle(cx - orbR * 0.26f, cy - orbR * 0.28f, orbR * 0.52f, specularPaint)

        // 5. Orbiting glowing floating particles around & across the orb
        for (p in particles) {
            val angle = t * p.speed * speedMul + p.phase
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
        @Volatile
        var instance: AuraNotificationListenerService? = null
            private set
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        instance = this
        isConnected = true
        IrisSessionStore.configureFromPrefs(applicationContext)
        // Current items are available only in this process session; they are not read aloud on reconnect.
        runCatching { activeNotifications?.forEach { IrisSessionStore.ingest(applicationContext, it, emitEvent = false) } }
        IrisEventBus.emit("notification_listener", JSONObject().put("connected", true))
    }

    override fun onListenerDisconnected() {
        isConnected = false
        instance = null
        IrisSessionStore.clear()
        IrisEventBus.emit("notification_listener", JSONObject().put("connected", false))
        super.onListenerDisconnected()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        val included = IrisSessionStore.ingest(applicationContext, sbn)
        if (!included) return
        if (IrisSessionStore.isReadAloudEnabled(applicationContext)) {
            val notification = sbn.notification ?: return
            if ((notification.flags and android.app.Notification.FLAG_ONGOING_EVENT) != 0) return
            val extras = notification.extras ?: return
            val title = (extras.getCharSequence(android.app.Notification.EXTRA_CONVERSATION_TITLE)
                ?: extras.getCharSequence(android.app.Notification.EXTRA_TITLE))?.toString()?.trim().orEmpty()
            val text = (extras.getCharSequence(android.app.Notification.EXTRA_BIG_TEXT)
                ?: extras.getCharSequence(android.app.Notification.EXTRA_TEXT))?.toString()?.trim().orEmpty()
            val shortText = text.take(140)
            val spoken = listOf(title.ifBlank { "New notification" }, shortText)
                .filter { it.isNotBlank() }
                .joinToString(": ")
            if (spoken.isNotBlank()) IrisTtsManager.speak(applicationContext, spoken, interrupt = false)
        }
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        sbn?.key?.let { IrisSessionStore.remove(it) }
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
