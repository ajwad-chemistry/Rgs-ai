package ai.nayra.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.Image
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.util.Base64
import android.util.DisplayMetrics
import android.view.WindowManager
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import kotlin.math.min

/** User-confirmed MediaProjection capture, limited to two downscaled frames per second. */
class AuraScreenCaptureService : Service() {
    companion object {
        @Volatile var isCapturing: Boolean = false
            private set
        const val ACTION_START = "ai.nayra.app.ACTION_START_SCREEN_CAPTURE"
        const val ACTION_STOP = "ai.nayra.app.ACTION_STOP_SCREEN_CAPTURE"
        const val EXTRA_RESULT_CODE = "projection_result_code"
        const val EXTRA_RESULT_DATA = "projection_result_data"
        const val EXTRA_FPS = "projection_fps"
        const val EXTRA_PURPOSE = "projection_purpose"
        private const val CHANNEL_ID = "aura_screen_capture"
        private const val NOTIFICATION_ID = 4303
        private const val MAX_FRAME_BYTES = 450_000
    }

    private var projection: MediaProjection? = null
    private var projectionCallback: MediaProjection.Callback? = null
    private var imageReader: ImageReader? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var worker: HandlerThread? = null
    private var workerHandler: Handler? = null
    private var fps = 2
    private var purpose = "Visual context"
    @Volatile private var lastFrameAt = 0L

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopCapture()
            stopSelf(startId)
            return START_NOT_STICKY
        }
        if (intent?.action != ACTION_START || projection != null) {
            if (projection == null) stopSelf(startId)
            return START_NOT_STICKY
        }
        fps = intent.getIntExtra(EXTRA_FPS, 2).coerceIn(1, 2)
        purpose = intent.getStringExtra(EXTRA_PURPOSE)?.trim()?.take(120).orEmpty().ifBlank { "Visual context" }
        val resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, 0)
        val data = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(EXTRA_RESULT_DATA, Intent::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(EXTRA_RESULT_DATA)
        }
        if (resultCode == 0 || data == null) {
            IrisEventBus.emit("screen_capture_error", JSONObject().put("error", "MediaProjection approval data is missing."))
            stopSelf(startId)
            return START_NOT_STICKY
        }

        if (!startCaptureForeground()) {
            stopSelf(startId)
            return START_NOT_STICKY
        }
        startCapture(resultCode, data)
        return START_NOT_STICKY
    }

    @Suppress("DEPRECATION")
    private fun startCaptureForeground(): Boolean {
        createNotificationChannel()
        val stopPendingIntent = PendingIntent.getService(
            this,
            4304,
            Intent(this, AuraScreenCaptureService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_view)
            .setContentTitle("AURA screen sharing active")
            .setContentText(purpose.take(80))
            .setCategory(Notification.CATEGORY_SERVICE)
            .setOngoing(true)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Stop", stopPendingIntent)
            .build()
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
            true
        } catch (_: Exception) {
            IrisEventBus.emit("screen_capture_error", JSONObject().put("error", "Android could not start the screen-capture foreground service."))
            false
        }
    }

    private fun startCapture(resultCode: Int, data: Intent) {
        try {
            val manager = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
            val mediaProjection = manager.getMediaProjection(resultCode, data)
            projection = mediaProjection
            worker = HandlerThread("AuraScreenCapture").apply { start() }
            workerHandler = Handler(worker!!.looper)
            val metrics = DisplayMetrics()
            val windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
            @Suppress("DEPRECATION")
            windowManager.defaultDisplay.getRealMetrics(metrics)
            val displayWidth = metrics.widthPixels.coerceAtLeast(1)
            val displayHeight = metrics.heightPixels.coerceAtLeast(1)
            val scale = min(1f, min(720f / displayWidth.toFloat(), 1280f / displayHeight.toFloat()))
            val width = (displayWidth * scale).toInt().coerceAtLeast(1)
            val height = (displayHeight * scale).toInt().coerceAtLeast(1)
            val density = metrics.densityDpi.coerceAtLeast(1)

            val callback = object : MediaProjection.Callback() {
                override fun onStop() {
                    IrisEventBus.emit("screen_capture", JSONObject().put("active", false).put("reason", "system_stopped"))
                    stopCapture()
                    stopSelf()
                }
            }
            projectionCallback = callback
            mediaProjection.registerCallback(callback, workerHandler)
            val reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 3)
            imageReader = reader
            reader.setOnImageAvailableListener({ available -> processFrame(available, width, height) }, workerHandler)
            virtualDisplay = mediaProjection.createVirtualDisplay(
                "AuraVisualContext",
                width,
                height,
                density,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                reader.surface,
                null,
                workerHandler,
            )
            if (virtualDisplay == null) throw IllegalStateException("Virtual display was not created.")
            isCapturing = true
            IrisEventBus.emit("screen_capture", JSONObject().put("active", true).put("fps", fps).put("purpose", purpose))
        } catch (_: Exception) {
            IrisEventBus.emit("screen_capture_error", JSONObject().put("error", "Screen capture could not be initialized."))
            stopCapture()
            stopSelf()
        }
    }

    private fun processFrame(reader: ImageReader, width: Int, height: Int) {
        if (!IrisEventBus.hasSubscribers()) {
            reader.acquireLatestImage()?.close()
            return
        }
        val now = System.currentTimeMillis()
        val minIntervalMs = 1000L / fps
        if (now - lastFrameAt < minIntervalMs) {
            reader.acquireLatestImage()?.close()
            return
        }
        lastFrameAt = now
        var image: Image? = null
        var paddedBitmap: Bitmap? = null
        var croppedBitmap: Bitmap? = null
        var scaledBitmap: Bitmap? = null
        try {
            image = reader.acquireLatestImage() ?: return
            val plane = image.planes.firstOrNull() ?: return
            val buffer: ByteBuffer = plane.buffer
            val pixelStride = plane.pixelStride
            val paddedWidth = (plane.rowStride / pixelStride).coerceAtLeast(width)
            paddedBitmap = Bitmap.createBitmap(paddedWidth, height, Bitmap.Config.ARGB_8888)
            buffer.rewind()
            paddedBitmap.copyPixelsFromBuffer(buffer)
            croppedBitmap = if (paddedWidth == width) paddedBitmap else Bitmap.createBitmap(paddedBitmap, 0, 0, width, height)

            val scale = min(1f, min(720f / width.toFloat(), 1280f / height.toFloat()))
            scaledBitmap = if (scale < 1f) {
                Bitmap.createScaledBitmap(croppedBitmap, (width * scale).toInt().coerceAtLeast(1), (height * scale).toInt().coerceAtLeast(1), true)
            } else croppedBitmap

            val jpeg = ByteArrayOutputStream()
            var quality = 58
            scaledBitmap.compress(Bitmap.CompressFormat.JPEG, quality, jpeg)
            while (jpeg.size() > MAX_FRAME_BYTES && quality > 35) {
                jpeg.reset()
                quality -= 7
                scaledBitmap.compress(Bitmap.CompressFormat.JPEG, quality, jpeg)
            }
            if (jpeg.size() > MAX_FRAME_BYTES) return
            IrisEventBus.emit(
                "screen_capture_frame",
                JSONObject()
                    .put("timestamp", now)
                    .put("purpose", purpose)
                    .put("mimeType", "image/jpeg")
                    .put("data", Base64.encodeToString(jpeg.toByteArray(), Base64.NO_WRAP)),
            )
        } catch (_: Exception) {
            // Do not log pixels or screenshot contents.
        } finally {
            image?.close()
            if (scaledBitmap !== croppedBitmap) runCatching { scaledBitmap?.recycle() }
            if (croppedBitmap !== paddedBitmap) runCatching { croppedBitmap?.recycle() }
            runCatching { paddedBitmap?.recycle() }
        }
    }

    private fun stopCapture() {
        isCapturing = false
        runCatching { virtualDisplay?.release() }
        virtualDisplay = null
        runCatching { imageReader?.setOnImageAvailableListener(null, null) }
        runCatching { imageReader?.close() }
        imageReader = null
        val activeProjection = projection
        val callback = projectionCallback
        if (activeProjection != null && callback != null) runCatching { activeProjection.unregisterCallback(callback) }
        projectionCallback = null
        projection = null
        runCatching { activeProjection?.stop() }
        worker?.quitSafely()
        worker = null
        workerHandler = null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) stopForeground(STOP_FOREGROUND_REMOVE)
        else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        IrisEventBus.emit("screen_capture", JSONObject().put("active", false))
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "AURA screen capture", NotificationManager.IMPORTANCE_LOW)
                .apply { description = "Visible while user-confirmed screen capture is active." },
        )
    }

    override fun onDestroy() {
        stopCapture()
        super.onDestroy()
    }
}
