package com.jarvis.assistant.vision

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageFormat
import android.graphics.Matrix
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.media.ImageReader
import android.os.Handler
import android.os.HandlerThread
import android.util.Log
import android.view.Surface
import androidx.core.content.ContextCompat
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import kotlin.coroutines.resume

/**
 * Headless Camera2 Snapshot & Multi-Modal Vision Engine ("Jarvis Dekho Ye Kya Hai?").
 * Captures a silent high-clarity frame from Back or Front camera with auto-exposure warmup,
 * normalizes sensor rotation, and analyzes it across Gemini / Groq / OpenRouter / OpenAI / Claude Vision.
 */
object LiveCameraVisionManager {
    private const val TAG = "LiveCameraVision"
    private val cameraMutex = Mutex()

    suspend fun captureAndAnalyze(
        context: Context,
        prefs: AppPreferences,
        lens: String = "back",
        question: String = "Describe clearly what you see in front of the camera, read any visible text, and answer the user's question concisely."
    ): JSONObject = withContext(Dispatchers.IO) {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            return@withContext JSONObject()
                .put("status", "error")
                .put("message", "Camera permission is not granted yet. Please allow Camera permission in Settings.")
        }

        val useFront = lens.trim().lowercase().let { it.contains("front") || it.contains("selfie") }
        val jpeg = captureCameraJpeg(context, useFrontCamera = useFront)
            ?: return@withContext JSONObject()
                .put("status", "error")
                .put("message", "Could not capture image from ${if (useFront) "front" else "back"} camera (camera may be in use by another app).")

        val visionPrompt = buildString {
            append("You are JARVIS looking through the user's ${if (useFront) "front" else "back"} phone camera. ")
            append("Answer directly in natural spoken conversational style (no markdown tables). ")
            append("If there is text, a math problem, a bill, medicine label, or object, read and solve/explain it accurately.\n")
            append("User request: ").append(question.ifBlank { "What is in front of me right now?" })
        }

        val res = MultiProviderAiRouter.analyzeImageWithFailover(listOf(jpeg), visionPrompt, prefs)
        if (res.success) {
            JSONObject().apply {
                put("status", "success")
                put("camera", if (useFront) "front" else "back")
                put("provider", res.providerUsed)
                put("analysis", res.replyText)
                put("message", res.replyText)
            }
        } else {
            JSONObject().apply {
                put("status", "error")
                put("message", res.errorMessage ?: "Vision analysis failed across all configured providers.")
            }
        }
    }

    @SuppressLint("MissingPermission")
    suspend fun captureCameraJpeg(context: Context, useFrontCamera: Boolean = false): ByteArray? {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            return null
        }

        return cameraMutex.withLock {
            withContext(Dispatchers.IO) {
                val cm = context.getSystemService(Context.CAMERA_SERVICE) as? CameraManager ?: return@withContext null
                val targetFacing = if (useFrontCamera) {
                    CameraCharacteristics.LENS_FACING_FRONT
                } else {
                    CameraCharacteristics.LENS_FACING_BACK
                }

                val cameraId = try {
                    cm.cameraIdList.firstOrNull { id ->
                        cm.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING) == targetFacing
                    } ?: cm.cameraIdList.firstOrNull()
                } catch (e: Exception) {
                    Log.e(TAG, "Failed listing cameras: ${e.message}")
                    null
                } ?: return@withContext null

                val sensorOrientation = try {
                    cm.getCameraCharacteristics(cameraId).get(CameraCharacteristics.SENSOR_ORIENTATION) ?: 90
                } catch (_: Exception) {
                    90
                }

                val thread = HandlerThread("JarvisCamera2Worker").apply { start() }
                val handler = Handler(thread.looper)
                var dummyTexture: SurfaceTexture? = null
                var previewSurface: Surface? = null
                var imageReader: ImageReader? = null
                var openedCamera: CameraDevice? = null
                var activeSession: CameraCaptureSession? = null

                try {
                    dummyTexture = SurfaceTexture(10).apply { setDefaultBufferSize(640, 480) }
                    previewSurface = Surface(dummyTexture)
                    imageReader = ImageReader.newInstance(1280, 960, ImageFormat.JPEG, 2)

                    val camera = withTimeoutOrNull(5000L) {
                        suspendCancellableCoroutine<CameraDevice?> { cont ->
                            var resumed = false
                            fun done(dev: CameraDevice?) {
                                if (!resumed) {
                                    resumed = true
                                    if (cont.isActive) cont.resume(dev)
                                }
                            }
                            try {
                                cm.openCamera(cameraId, object : CameraDevice.StateCallback() {
                                    override fun onOpened(cam: CameraDevice) = done(cam)
                                    override fun onDisconnected(cam: CameraDevice) {
                                        try { cam.close() } catch (_: Exception) {}
                                        done(null)
                                    }
                                    override fun onError(cam: CameraDevice, error: Int) {
                                        try { cam.close() } catch (_: Exception) {}
                                        done(null)
                                    }
                                }, handler)
                            } catch (e: Exception) {
                                Log.e(TAG, "openCamera exception: ${e.message}")
                                done(null)
                            }
                        }
                    } ?: return@withContext null
                    openedCamera = camera

                    val session = withTimeoutOrNull(5000L) {
                        suspendCancellableCoroutine<CameraCaptureSession?> { cont ->
                            var resumed = false
                            fun done(s: CameraCaptureSession?) {
                                if (!resumed) {
                                    resumed = true
                                    if (cont.isActive) cont.resume(s)
                                }
                            }
                            try {
                                @Suppress("DEPRECATION")
                                camera.createCaptureSession(
                                    listOf(previewSurface, imageReader.surface),
                                    object : CameraCaptureSession.StateCallback() {
                                        override fun onConfigured(s: CameraCaptureSession) = done(s)
                                        override fun onConfigureFailed(s: CameraCaptureSession) = done(null)
                                    },
                                    handler
                                )
                            } catch (e: Exception) {
                                done(null)
                            }
                        }
                    } ?: return@withContext null
                    activeSession = session

                    // Warm up auto-exposure / auto-white-balance for 420ms so indoor shots aren't dark
                    try {
                        val previewReq = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
                            addTarget(previewSurface)
                            set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE)
                            set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON)
                        }.build()
                        session.setRepeatingRequest(previewReq, null, handler)
                        delay(420L)
                    } catch (_: Exception) {}

                    val rawJpeg = withTimeoutOrNull(5000L) {
                        suspendCancellableCoroutine<ByteArray?> { cont ->
                            var resumed = false
                            imageReader.setOnImageAvailableListener({ reader ->
                                val img = try { reader.acquireLatestImage() } catch (_: Exception) { null }
                                if (img != null) {
                                    try {
                                        val buf = img.planes[0].buffer
                                        val bytes = ByteArray(buf.remaining())
                                        buf.get(bytes)
                                        if (!resumed) {
                                            resumed = true
                                            if (cont.isActive) cont.resume(bytes)
                                        }
                                    } finally {
                                        try { img.close() } catch (_: Exception) {}
                                    }
                                }
                            }, handler)

                            try {
                                val stillReq = camera.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE).apply {
                                    addTarget(imageReader.surface)
                                    set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE)
                                    set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON)
                                    set(CaptureRequest.JPEG_QUALITY, 85.toByte())
                                }.build()
                                session.stopRepeating()
                                session.capture(stillReq, null, handler)
                            } catch (e: Exception) {
                                if (!resumed) {
                                    resumed = true
                                    if (cont.isActive) cont.resume(null)
                                }
                            }
                        }
                    } ?: return@withContext null

                    normalizeAndCompressJpeg(rawJpeg, sensorOrientation, useFrontCamera)
                } catch (e: Exception) {
                    Log.e(TAG, "Camera capture failed: ${e.message}")
                    null
                } finally {
                    try { activeSession?.close() } catch (_: Exception) {}
                    try { openedCamera?.close() } catch (_: Exception) {}
                    try { imageReader?.close() } catch (_: Exception) {}
                    try { previewSurface?.release() } catch (_: Exception) {}
                    try { dummyTexture?.release() } catch (_: Exception) {}
                    try { thread.quitSafely() } catch (_: Exception) {}
                }
            }
        }
    }

    private fun normalizeAndCompressJpeg(rawBytes: ByteArray, sensorOrientation: Int, isFront: Boolean): ByteArray {
        return try {
            val bmp = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size) ?: return rawBytes
            val matrix = Matrix()
            val rotation = if (isFront) (360 - sensorOrientation) % 360 else sensorOrientation
            if (rotation != 0) matrix.postRotate(rotation.toFloat())

            val maxSide = maxOf(bmp.width, bmp.height)
            if (maxSide > 1280) {
                val scale = 1280f / maxSide.toFloat()
                matrix.postScale(scale, scale)
            }

            val transformed = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, matrix, true)
            val out = ByteArrayOutputStream()
            transformed.compress(Bitmap.CompressFormat.JPEG, 82, out)
            if (transformed !== bmp) transformed.recycle()
            bmp.recycle()
            out.toByteArray()
        } catch (_: Exception) {
            rawBytes
        }
    }
}
