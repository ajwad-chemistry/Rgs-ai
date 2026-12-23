// AURA AI — Android WebView Shell (v3)
// Embedded-backend ready, full OAuth popup support, real TTS completion callbacks,
// locale-aware SpeechRecognizer, and complete Android Permissions Hub.

package ai.nayra.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.provider.AlarmClock
import android.app.Dialog
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.graphics.Color
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Message
import android.os.PowerManager
import android.os.Handler
import android.os.Looper
import android.provider.CalendarContract
import android.provider.Settings
import android.telecom.TelecomManager
import android.telephony.TelephonyManager
import android.util.Base64
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.platform.ComposeView
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.Locale

class MainActivity : AppCompatActivity() {

    companion object {
        private const val ASSET_HOST = "appassets.androidplatform.net"
        private const val LOCAL_URL = "https://$ASSET_HOST/index.html"
        private const val CONFIG_PATH = "/nayra-config.js"
        private const val PREFS = "nayra_settings"
        private const val KEY_APP_URL = "app_url"
        private const val KEY_API_BASE = "api_base"
    }

    private lateinit var webView: WebView
    private lateinit var prefs: SharedPreferences
    private lateinit var assetLoader: WebViewAssetLoader
    private var pendingPermissionRequest: PermissionRequest? = null
    private var oauthPopupDialog: Dialog? = null
    @Volatile private var currentAppUrl: String = ""
    private var currentApiBase: String = ""
    private val authRedirectManager = AuthRedirectManager()
    @Volatile private var currentPageUrl: String = ""
    @Volatile private var currentPageIsAssetOrigin: Boolean = false
    @Volatile
    private var ayeshaActivationLocked: Boolean = false
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    @Volatile
    private var activeTtsUtteranceId: String? = null
    @Volatile
    private var activeVoiceSessionId: String = ""
    private var speechRecognizer: SpeechRecognizer? = null
    private var audioManager: AudioManager? = null
    private var audioFocusRequest: AudioFocusRequest? = null
    private val nativeUiState = mutableStateOf(AuraNativeUiState())
    @Volatile private var activityResumed = false
    private var irisEventUnsubscribe: (() -> Unit)? = null
    private var pendingIrisPermissionAction: (() -> Unit)? = null
    private var pendingIrisPermissionName: String? = null
    private var pendingInstallUri: Uri? = null
    private var waitingForInstallSourceSettings = false
    private var pendingManifestMode = "summary"
    private var pendingScreenCaptureFps = 2
    private var pendingScreenCapturePurpose = "Visual context"
    private var irisAudioRouteActive = false
    private val irisModules by lazy { IrisModuleController() }

    private val irisPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            val action = pendingIrisPermissionAction
            val permission = pendingIrisPermissionName.orEmpty()
            pendingIrisPermissionAction = null
            pendingIrisPermissionName = null
            if (granted) action?.invoke() else {
                IrisEventBus.emit("module_permission", JSONObject().put("permission", permission).put("granted", false))
                Toast.makeText(this, "Permission denied; this feature remains off.", Toast.LENGTH_SHORT).show()
            }
            refreshNativePermissionSnapshot()
            notifyPermissionsChanged()
        }

    private val screenCaptureLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        val data = result.data
        if (result.resultCode == RESULT_OK && data != null) {
            val serviceIntent = Intent(this, AuraScreenCaptureService::class.java).apply {
                action = AuraScreenCaptureService.ACTION_START
                putExtra(AuraScreenCaptureService.EXTRA_RESULT_CODE, result.resultCode)
                putExtra(AuraScreenCaptureService.EXTRA_RESULT_DATA, data)
                putExtra(AuraScreenCaptureService.EXTRA_FPS, pendingScreenCaptureFps)
                putExtra(AuraScreenCaptureService.EXTRA_PURPOSE, pendingScreenCapturePurpose)
            }
            runCatching { ContextCompat.startForegroundService(this, serviceIntent) }
                .onFailure { IrisEventBus.emit("screen_capture_error", JSONObject().put("error", "Could not start screen capture.")) }
        } else {
            IrisEventBus.emit("screen_capture", JSONObject().put("active", false).put("reason", "user_cancelled"))
        }
    }

    private val apkInstallPicker = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) confirmApkInstall(uri)
        else IrisEventBus.emit("app_install", JSONObject().put("status", "cancelled"))
    }

    private val apkManifestPicker = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) analyzeSelectedManifest(uri, pendingManifestMode)
        else IrisEventBus.emit("manifest_analysis", JSONObject().put("ok", false).put("error", "No APK was selected."))
    }

    private val locationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            Toast.makeText(
                this,
                if (granted) "Optional location permission granted" else "Location remains off",
                Toast.LENGTH_SHORT
            ).show()
            refreshNativePermissionSnapshot()
            notifyPermissionsChanged()
        }

    private val micPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            val req = pendingPermissionRequest
            pendingPermissionRequest = null
            if (granted && req != null) req.grant(req.resources) else req?.deny()
            notifyPermissionsChanged()
        }

    private val explicitMicLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            Toast.makeText(
                this,
                if (granted) "Microphone permission granted" else "Microphone permission denied",
                Toast.LENGTH_SHORT
            ).show()
            notifyPermissionsChanged()
        }

    private val notificationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            Toast.makeText(
                this,
                if (granted) "Notifications enabled" else "Notifications denied",
                Toast.LENGTH_SHORT
            ).show()
            notifyPermissionsChanged()
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }

        prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        currentAppUrl = prefs.getString(KEY_APP_URL, BuildConfig.DEFAULT_APP_URL) ?: ""
        currentApiBase = prefs.getString(KEY_API_BASE, "") ?: ""
        captureAuthCallbackFromIntent(intent)
        audioManager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager

        tts = TextToSpeech(this) { status ->
            ttsReady = status == TextToSpeech.SUCCESS
            if (ttsReady) {
                tts?.language = Locale("en", "IN")
                tts?.setSpeechRate(1.02f)
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) {
                        reportTtsStarted(utteranceId)
                    }

                    override fun onDone(utteranceId: String?) {
                        reportTtsDone(utteranceId)
                    }

                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String?) {
                        reportTtsDone(utteranceId)
                    }

                    override fun onError(utteranceId: String?, errorCode: Int) {
                        reportTtsDone(utteranceId)
                    }
                })
            }
        }

        assetLoader = WebViewAssetLoader.Builder()
            .setDomain(ASSET_HOST)
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        val root = FrameLayout(this)
        webView = WebView(this).apply {
            setBackgroundColor(Color.BLACK)
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }
        val composeOverlay = ComposeView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setContent {
                AuraComposeHost(
                    state = nativeUiState.value,
                    callbacks = composeCallbacks,
                )
            }
        }
        root.addView(webView)
        root.addView(composeOverlay)
        setContentView(root)

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = true
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = true
            cacheMode = WebSettings.LOAD_DEFAULT
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            val cleanUa = (userAgentString ?: "")
                .replace("; wv)", ")")
                .replace("; wv ", " ")
            userAgentString = "$cleanUa NAYRAAndroid/2.0 AURAAI/3.0"
        }
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
        webView.addJavascriptInterface(NativeBridge(), "NAYRA_NATIVE")
        irisEventUnsubscribe = IrisEventBus.subscribe { name, payload ->
            runOnUiThread {
                if (activityResumed && ::webView.isInitialized && isTrustedNativePage()) {
                    callNativeIrisEvent(name, payload)
                }
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                ayeshaActivationLocked = false
                currentPageUrl = url.orEmpty()
                currentPageIsAssetOrigin = isAssetUrl(url)
                if (!isTrustedNativePage()) {
                    stopListeningInternal()
                    stopPcmAudioStream()
                    IrisPcmAudio.stop()
                    if (irisAudioRouteActive) {
                        IrisPcmAudio.resetRoute(this@MainActivity)
                        irisAudioRouteActive = false
                    }
                    runCatching { stopService(Intent(this@MainActivity, AuraScreenCaptureService::class.java)) }
                    val stoppedId = activeTtsUtteranceId
                    activeTtsUtteranceId = null
                    runCatching { tts?.stop() }
                    abandonVoiceAudioFocus()
                    if (stoppedId != null) callJsHook("onTtsDone", stoppedId)
                }
                super.onPageStarted(view, url, favicon)
            }

            override fun onPageFinished(view: WebView, url: String?) {
                currentPageUrl = url.orEmpty()
                currentPageIsAssetOrigin = isAssetUrl(url)
                super.onPageFinished(view, url)
                flushPendingAuthCallback()
                syncIrisSessionToPage()
            }

            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                val url = request.url
                if (url.host == ASSET_HOST && url.path == CONFIG_PATH) return configResponse()
                return assetLoader.shouldInterceptRequest(url)
            }

            @Suppress("OverridingDeprecatedMember")
            @Deprecated("Deprecated in API 24")
            override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean =
                handleNavigation(Uri.parse(url))

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean = handleNavigation(request.url)
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread {
                    val wantsAudio = request.resources.any {
                        it == PermissionRequest.RESOURCE_AUDIO_CAPTURE
                    }
                    if (!wantsAudio || !isTrustedNativePage() || !isTrustedNativeOrigin(request.origin)) {
                        request.deny()
                        return@runOnUiThread
                    }
                    if (micGranted()) {
                        request.grant(request.resources)
                    } else {
                        pendingPermissionRequest?.deny()
                        pendingPermissionRequest = request
                        micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                    }
                }
            }

            override fun onPermissionRequestCanceled(request: PermissionRequest) {
                if (pendingPermissionRequest === request) pendingPermissionRequest = null
            }

            @SuppressLint("SetJavaScriptEnabled")
            override fun onCreateWindow(
                view: WebView,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?
            ): Boolean {
                val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                oauthPopupDialog?.dismiss()
                val popupWebView = WebView(this@MainActivity).apply {
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    settings.databaseEnabled = true
                    settings.setSupportMultipleWindows(true)
                    settings.javaScriptCanOpenWindowsAutomatically = true
                    val baseUa = (settings.userAgentString ?: "")
                        .replace("; wv)", ")")
                        .replace("; wv ", " ")
                    settings.userAgentString = "$baseUa AURAAI/3.0"
                }
                CookieManager.getInstance().setAcceptThirdPartyCookies(popupWebView, true)

                val dialog = Dialog(
                    this@MainActivity,
                    android.R.style.Theme_DeviceDefault_Light_NoActionBar
                )
                val container = LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.VERTICAL
                    layoutParams = ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                    setBackgroundColor(Color.parseColor("#FCEBEC"))
                }
                val header = LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setPadding(24, 16, 24, 16)
                    setBackgroundColor(Color.parseColor("#F5C8CB"))
                    addView(TextView(this@MainActivity).apply {
                        text = "AURA AI · Google Sign-In"
                        setTextColor(Color.parseColor("#292929"))
                        textSize = 15f
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    })
                    addView(Button(this@MainActivity).apply {
                        text = "Cancel"
                        setTextColor(Color.WHITE)
                        setBackgroundColor(Color.parseColor("#C93645"))
                        setOnClickListener { dialog.dismiss() }
                    })
                }
                container.addView(header)
                container.addView(
                    popupWebView,
                    LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
                )
                dialog.setContentView(container)
                dialog.setOnDismissListener {
                    try {
                        popupWebView.destroy()
                    } catch (_: Exception) {
                    }
                    if (oauthPopupDialog === dialog) oauthPopupDialog = null
                }

                popupWebView.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(
                        pView: WebView,
                        request: WebResourceRequest
                    ): Boolean {
                        val uri = request.url
                        val scheme = uri.scheme?.lowercase() ?: ""
                        if (AuthRedirectManager.isAuthCallbackUri(uri)) {
                            deliverAuthCallback(uri.toString())
                            dialog.dismiss()
                            return true
                        }
                        if (scheme != "https" && scheme != "http") {
                            return true
                        }
                        return false
                    }

                    override fun onReceivedError(
                        pView: WebView,
                        request: WebResourceRequest,
                        error: WebResourceError
                    ) {
                        if (request.isForMainFrame) {
                            Toast.makeText(
                                this@MainActivity,
                                "Google Sign-In connection issue: ${error.description}",
                                Toast.LENGTH_SHORT
                            ).show()
                        }
                    }
                }
                popupWebView.webChromeClient = object : WebChromeClient() {
                    override fun onCloseWindow(window: WebView?) {
                        dialog.dismiss()
                    }
                }

                oauthPopupDialog = dialog
                dialog.show()
                transport.webView = popupWebView
                resultMsg.sendToTarget()
                return true
            }

            override fun onCloseWindow(window: WebView?) {
                oauthPopupDialog?.dismiss()
                oauthPopupDialog = null
            }
        }

        loadCurrentTarget()
    }

    override fun onResume() {
        super.onResume()
        activityResumed = true
        handleReturnedFromInstallSourceSettings()
        refreshNativePermissionSnapshot()
        notifyPermissionsChanged()
        captureAuthCallbackFromIntent(intent)
        flushPendingAuthCallback()
        syncIrisSessionToPage()
        when (intent?.action) {
            AuraOverlayService.ACTION_AURA_VOICE_TAP -> {
                intent?.action = null
                callJsHook("onNativeVoiceTap", "")
            }
            AuraOverlayService.ACTION_AURA_OPEN_CHAT -> {
                intent?.action = null
                callJsHook("onNativeOpenChat", "")
            }
        }
    }

    override fun onPause() {
        activityResumed = false
        stopListeningInternal()
        stopPcmAudioStream()
        IrisPcmAudio.stop()
        if (irisAudioRouteActive) {
            IrisPcmAudio.resetRoute(this)
            irisAudioRouteActive = false
        }
        runCatching { stopService(Intent(this, AuraScreenCaptureService::class.java).setAction(AuraScreenCaptureService.ACTION_STOP)) }
        super.onPause()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        captureAuthCallbackFromIntent(intent)
        flushPendingAuthCallback()
        when (intent.action) {
            AuraOverlayService.ACTION_AURA_VOICE_TAP -> {
                intent.action = null
                callJsHook("onNativeVoiceTap", "")
            }
            AuraOverlayService.ACTION_AURA_OPEN_CHAT -> {
                intent.action = null
                callJsHook("onNativeOpenChat", "")
            }
        }
    }

    private fun captureAuthCallbackFromIntent(incoming: Intent?) {
        authRedirectManager.captureFromIntent(incoming)
    }

    private fun deliverAuthCallback(url: String) {
        authRedirectManager.setPending(url)
        flushPendingAuthCallback()
    }

    private fun flushPendingAuthCallback() {
        if (!::webView.isInitialized) return
        val url = authRedirectManager.consumePending() ?: return
        callJsHook("onNativeAuthCallback", url)
    }

    private fun loadCurrentTarget() {
        if (isValidHttpsUrl(currentAppUrl)) {
            currentPageUrl = currentAppUrl
            currentPageIsAssetOrigin = isAssetUrl(currentAppUrl)
            webView.loadUrl(currentAppUrl)
        } else {
            currentPageUrl = LOCAL_URL
            currentPageIsAssetOrigin = isAssetUrl(LOCAL_URL)
            webView.loadUrl(LOCAL_URL)
        }
    }

    private fun configResponse(): WebResourceResponse {
        val safeBase = JSONObject.quote(currentApiBase)
        val safeAppUrl = JSONObject.quote(currentAppUrl)
        val script = """
            window.NAYRA_API_BASE = $safeBase;
            window.NAYRA_WS_BASE = $safeBase;
            window.NAYRA_APP_URL = $safeAppUrl;
            window.NAYRA_BACKEND_READY = true;
            window.NAYRA_SETUP_MESSAGE = "";
            window.AURA_BRAND = {
              name: "AURA AI",
              previousName: "NAYRA AI",
              tagline: "Now Aura in Your Pocket.",
              assistant: "Zoya",
              creatorOwner: "Abdurrehman Sir"
            };
            window.AURA_VOICE = {
              wakeWord: "Hey Zoya",
              wakeWordRequiresConsent: true,
              manualMicAlwaysAvailable: true,
              bargeIn: true,
              languages: ["ur-PK", "hi-IN", "en-PK", "en-US"],
              defaultLocale: "en-PK",
              deviceTested: false
            };
            window.NAYRA_NATIVE_HOOKS = window.NAYRA_NATIVE_HOOKS || {};
            window.NAYRA_RESOLVE_URL = function (url) {
              var b = window.NAYRA_API_BASE;
              if (!b || typeof url !== 'string' || url.charAt(0) !== '/') return url;
              if (url.indexOf('/api/') !== 0 && url.indexOf('/ws/') !== 0 && url.indexOf('/admin/') !== 0) return url;
              if (b.charAt(b.length - 1) !== '/') b += '/';
              try { return new URL(url.slice(1), b).href; } catch (e) { return url; }
            };
        """.trimIndent()
        return WebResourceResponse(
            "application/javascript",
            "UTF-8",
            200,
            "OK",
            mapOf(
                "Cache-Control" to "no-store",
                "Access-Control-Allow-Origin" to "*"
            ),
            ByteArrayInputStream(script.toByteArray(Charsets.UTF_8))
        )
    }

    private fun isAssetOrigin(): Boolean = currentPageIsAssetOrigin

    private fun effectiveHttpsPort(uri: Uri): Int? {
        if (!uri.scheme.equals("https", ignoreCase = true)) return null
        return uri.port.takeIf { it >= 0 } ?: 443
    }

    private fun sameHttpsOrigin(first: Uri, second: Uri): Boolean {
        val firstHost = first.host?.lowercase(Locale.ROOT) ?: return false
        val secondHost = second.host?.lowercase(Locale.ROOT) ?: return false
        return firstHost == secondHost && effectiveHttpsPort(first) != null &&
            effectiveHttpsPort(first) == effectiveHttpsPort(second)
    }

    private fun isAssetUrl(rawUrl: String?): Boolean {
        val uri = runCatching { Uri.parse(rawUrl ?: "") }.getOrNull() ?: return false
        return uri.host.equals(ASSET_HOST, true) && effectiveHttpsPort(uri) == 443
    }

    private fun isTrustedNativeOrigin(origin: Uri): Boolean {
        if (isAssetUrl(origin.toString())) return true
        val configured = runCatching { Uri.parse(currentAppUrl) }.getOrNull() ?: return false
        return sameHttpsOrigin(origin, configured)
    }

    /** Native modules are exposed only to the bundled app or the exact HTTPS URL configured by the user. */
    private fun isTrustedNativePage(): Boolean {
        val page = runCatching { Uri.parse(currentPageUrl) }.getOrNull() ?: return false
        return isTrustedNativeOrigin(page)
    }

    private fun callNativeIrisEvent(name: String, payload: JSONObject) {
        if (!::webView.isInitialized || !isTrustedNativePage()) return
        val safeName = JSONObject.quote(name)
        val safePayload = JSONObject.quote(payload.toString())
        webView.evaluateJavascript(
            "window.NAYRA_NATIVE_HOOKS && window.NAYRA_NATIVE_HOOKS.onIrisEvent && window.NAYRA_NATIVE_HOOKS.onIrisEvent($safeName, JSON.parse($safePayload))",
            null,
        )
    }

    private fun syncIrisSessionToPage() {
        if (!activityResumed || !isTrustedNativePage()) return
        if (prefs.getBoolean(IrisPrefs.NOTIFICATION_STREAM_ENABLED, false)) {
            runCatching {
                AuraNotificationListenerService.instance?.activeNotifications?.forEach {
                    IrisSessionStore.ingest(this, it, emitEvent = false)
                }
            }
            IrisEventBus.emit("notification_snapshot", JSONObject().put("items", IrisSessionStore.snapshot()))
        } else {
            IrisEventBus.emit("notification_stream", JSONObject().put("enabled", false))
        }
        val summaries = runCatching { JSONObject(IrisCallTracker.recentSummariesJson()) }
            .getOrDefault(JSONObject().put("summaries", JSONArray()))
        IrisEventBus.emit("call_summary", summaries)
    }

    private fun moduleResult(ok: Boolean, status: String, extra: JSONObject = JSONObject()): String =
        extra.put("ok", ok).put("status", status).toString()

    private fun ensureIrisPermission(permission: String, onGranted: () -> Unit): Boolean {
        if (ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED) {
            onGranted()
            return true
        }
        if (pendingIrisPermissionAction != null) {
            IrisEventBus.emit("module_error", JSONObject().put("error", "Another permission request is already in progress."))
            return false
        }
        pendingIrisPermissionName = permission
        pendingIrisPermissionAction = onGranted
        irisPermissionLauncher.launch(permission)
        return false
    }

    private fun showIrisConfirmation(
        title: String,
        message: String,
        positiveLabel: String,
        negativeLabel: String = "Cancel",
        onConfirmed: () -> Unit,
    ) {
        if (!activityResumed || isFinishing) {
            IrisEventBus.emit("module_error", JSONObject().put("error", "Open AURA to confirm this action."))
            return
        }
        AlertDialog.Builder(this)
            .setTitle(title)
            .setMessage(message)
            .setPositiveButton(positiveLabel) { _, _ -> onConfirmed() }
            .setNegativeButton(negativeLabel, null)
            .setOnCancelListener { IrisEventBus.emit("module_confirmation", JSONObject().put("confirmed", false)) }
            .show()
    }

    private fun requireBackgroundWorkConfirmation(title: String, message: String, onConfirmed: () -> Unit) {
        if (batteryUnrestricted()) {
            onConfirmed()
            return
        }
        AlertDialog.Builder(this)
            .setTitle(title)
            .setMessage("Battery optimization is currently active; background delivery may be delayed. $message")
            .setPositiveButton("Continue without exemption") { _, _ -> onConfirmed() }
            .setNeutralButton("Battery settings") { _, _ -> openBatteryOptimizationSettingsWithPrompt() }
            .setNegativeButton("Not now", null)
            .show()
    }

    private fun reportTtsStarted(utteranceId: String?) {
        if (utteranceId == null) return
        runOnUiThread {
            if (activeTtsUtteranceId == utteranceId) callJsHook("onTtsStart", utteranceId)
        }
    }

    private fun reportTtsDone(utteranceId: String?) {
        if (utteranceId == null) return
        runOnUiThread {
            if (activeTtsUtteranceId == utteranceId) {
                activeTtsUtteranceId = null
                abandonVoiceAudioFocus()
                callJsHook("onTtsDone", utteranceId)
            }
        }
    }

    private fun callJsHook(method: String, arg: String, sessionId: String? = null) {
        val safeArg = JSONObject.quote(arg)
        val safeSession = sessionId?.let { ", ${JSONObject.quote(it)}" }.orEmpty()
        runOnUiThread {
            if (!isTrustedNativePage()) return@runOnUiThread
            webView.evaluateJavascript(
                "window.NAYRA_NATIVE_HOOKS && window.NAYRA_NATIVE_HOOKS.$method && window.NAYRA_NATIVE_HOOKS.$method($safeArg$safeSession)",
                null
            )
        }
    }

    private fun notifyPermissionsChanged() {
        callJsHook("onPermissionsChanged", "")
    }

    private fun resolveSpeechLocale(langCode: String?): Locale {
        return when ((langCode ?: "").lowercase(Locale.US)) {
            "ur", "ur-pk" -> Locale("ur", "PK")
            "hi", "hi-in" -> Locale("hi", "IN")
            "pa", "pa-in" -> Locale("pa", "IN")
            "en", "en-us" -> Locale.US
            "hinglish", "en-in", "en-pk", "auto" -> Locale("en", "IN")
            else -> Locale("en", "IN")
        }
    }

    private fun requestVoiceAudioFocus() {
        val am = audioManager ?: return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val req = audioFocusRequest ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ASSISTANT)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
                    )
                    .build().also { audioFocusRequest = it }
                am.requestAudioFocus(req)
            } else {
                @Suppress("DEPRECATION")
                am.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
            }
        } catch (_: Exception) {
        }
    }

    private fun abandonVoiceAudioFocus() {
        val am = audioManager ?: return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                audioFocusRequest?.let { am.abandonAudioFocusRequest(it) }
            } else {
                @Suppress("DEPRECATION")
                am.abandonAudioFocus(null)
            }
        } catch (_: Exception) {
        }
    }

    private fun stopListeningInternal() {
        activeVoiceSessionId = ""
        try {
            speechRecognizer?.cancel()
            speechRecognizer?.destroy()
        } catch (_: Exception) {
        }
        speechRecognizer = null
        abandonVoiceAudioFocus()
    }

    private fun handleNavigation(uri: Uri): Boolean {
        val scheme = uri.scheme?.lowercase() ?: ""
        val host = uri.host?.lowercase() ?: ""
        if (AuthRedirectManager.isAuthCallbackUri(uri)) {
            deliverAuthCallback(uri.toString())
            return true
        }
        if (scheme == "https" && (
                (host == ASSET_HOST && effectiveHttpsPort(uri) == 443) ||
                    isConfiguredOrigin(uri) ||
                    host == "accounts.google.com" ||
                    host.endsWith(".google.com") ||
                    host.endsWith(".firebaseapp.com") ||
                    host.endsWith(".web.app")
                )
        ) {
            return false
        }
        if (scheme == "https") {
            return try {
                startActivity(Intent(Intent.ACTION_VIEW, uri))
                true
            } catch (_: Exception) {
                false
            }
        }
        return true
    }

    private fun isConfiguredOrigin(uri: Uri): Boolean {
        if (currentAppUrl.isEmpty()) return false
        val configured = runCatching { Uri.parse(currentAppUrl) }.getOrNull() ?: return false
        return sameHttpsOrigin(uri, configured)
    }

    private fun isValidHttpsUrl(value: String): Boolean {
        if (value.isEmpty()) return false
        return runCatching {
            val uri = Uri.parse(value)
            uri.scheme?.lowercase() == "https" && !uri.host.isNullOrEmpty()
        }.getOrDefault(false)
    }

    private fun normalizeBase(value: String): String {
        val trimmed = value.trim()
        if (trimmed.isEmpty()) return ""
        if (!isValidHttpsUrl(trimmed)) return ""
        return if (trimmed.endsWith("/")) trimmed else "$trimmed/"
    }

    private fun micGranted(): Boolean =
        ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED

    private fun overlayGranted(): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Settings.canDrawOverlays(this)
        } else {
            true
        }

    private fun notificationsGranted(): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
        } else {
            true
        }

    private fun accessibilityGranted(): Boolean {
        val enabled = Settings.Secure.getString(
            contentResolver,
            Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
        ) ?: return false
        return enabled.contains(packageName, ignoreCase = true)
    }

    private fun notificationListenerGranted(): Boolean {
        val listeners = Settings.Secure.getString(
            contentResolver,
            "enabled_notification_listeners"
        ) ?: return false
        return listeners.contains(packageName, ignoreCase = true)
    }

    private fun batteryUnrestricted(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return false
        return pm.isIgnoringBatteryOptimizations(packageName)
    }

    private fun locationGranted(): Boolean =
        ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED

    private fun refreshNativePermissionSnapshot() {
        nativeUiState.value = nativeUiState.value.copy(
            appUrl = currentAppUrl,
            customApiBase = currentApiBase,
            permissions = AuraPermissionSnapshot(
                mic = micGranted(),
                overlay = overlayGranted(),
                accessibility = accessibilityGranted(),
                notifications = notificationsGranted(),
                notificationListener = notificationListenerGranted(),
                battery = batteryUnrestricted(),
                location = locationGranted(),
            ),
        )
    }

    private fun permissionStatusJson(): String {
        return JSONObject().apply {
            put("isAndroidApp", true)
            put("mic", micGranted())
            put("overlay", overlayGranted())
            put("overlayRunning", AuraOverlayService.isRunning)
            put("accessibility", accessibilityGranted())
            put("notifications", notificationsGranted())
            put("notificationListener", notificationListenerGranted())
            put("battery", batteryUnrestricted())
            put("location", locationGranted())
            put("callState", ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED)
            put("answerCalls", ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.ANSWER_PHONE_CALLS) == PackageManager.PERMISSION_GRANTED)
            put("contacts", ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED)
            put("calendar", ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED)
            put("notificationStream", prefs.getBoolean(IrisPrefs.NOTIFICATION_STREAM_ENABLED, false))
            put("notificationReadAloud", prefs.getBoolean(IrisPrefs.NOTIFICATION_READ_ALOUD, false) && prefs.getBoolean(IrisPrefs.SOUND_OUTPUT_ENABLED, true))
            put("callListening", prefs.getBoolean(IrisPrefs.CALL_LISTEN_ENABLED, false))
            put("callAnnouncements", prefs.getBoolean(IrisPrefs.CALL_ANNOUNCE, false) && prefs.getBoolean(IrisPrefs.SOUND_OUTPUT_ENABLED, true))
            put("soundOutput", prefs.getBoolean(IrisPrefs.SOUND_OUTPUT_ENABLED, true))
            put("autoStartOnBoot", prefs.getBoolean(IrisPrefs.AUTO_START_ON_BOOT, false))
            put("installUnknownSources", Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && packageManager.canRequestPackageInstalls())
            put("screenCaptureActive", AuraScreenCaptureService.isCapturing)
            put("wakeWordModelAvailable", false)
        }.toString()
    }

    private fun launchSettingsIntent(intent: Intent, fallbackAction: String? = null) {
        try {
            startActivity(intent)
        } catch (_: Exception) {
            if (fallbackAction != null) {
                runCatching { startActivity(Intent(fallbackAction)) }
            }
        }
    }

    private fun showSettingsDialog() {
        refreshNativePermissionSnapshot()
        nativeUiState.value = nativeUiState.value.copy(
            overlayMode = AuraOverlayMode.SETTINGS_15,
            statusBanner = "AURA AI SETTINGS — Light Red 15-Section Control Center",
        )
    }

    private val composeCallbacks = object : AuraNativeUiCallbacks {
        override fun onDismissOverlay() {
            nativeUiState.value = nativeUiState.value.copy(overlayMode = AuraOverlayMode.NONE)
        }

        override fun onTriggerGoogleSignIn() {
            callJsHook("onNativeTriggerSignIn", "")
            nativeUiState.value = nativeUiState.value.copy(overlayMode = AuraOverlayMode.NONE)
        }

        override fun onRetryUidProvisioning() {
            callJsHook("onNativeRetryUid", "")
        }

        override fun onSignOut() {
            callJsHook("onNativeSignOut", "")
            nativeUiState.value = nativeUiState.value.copy(
                signedIn = false,
                auraUid = null,
                onboardingStep = AuraOnboardingStep.GOOGLE_LOGIN,
            )
        }

        override fun onAcceptPrivacyPolicy() {
            callJsHook("onNativeAcceptPrivacy", nativeUiState.value.privacyPolicyVersion)
            nativeUiState.value = nativeUiState.value.copy(
                privacyAccepted = true,
                onboardingStep = AuraOnboardingStep.PROFILE_SETUP,
                statusBanner = "Privacy Policy consent synced.",
            )
        }

        override fun onSaveProfile(
            name: String,
            ageText: String,
            aboutMe: String,
            role: String,
            shareWithAi: Boolean,
            locationMode: String,
        ) {
            val payload = JSONObject().apply {
                put("bossName", name.ifBlank { "Boss" })
                if (ageText.isNotBlank()) put("age", ageText.toIntOrNull())
                put("aboutMe", aboutMe)
                put("userRole", role)
                put("shareProfileWithAi", shareWithAi)
                put("locationMode", locationMode)
            }.toString()
            callJsHook("onNativeProfilePatch", payload)
            nativeUiState.value = nativeUiState.value.copy(
                profileName = name,
                profileAgeText = ageText,
                profileAboutMe = aboutMe,
                profileRole = role,
                shareProfileWithAi = shareWithAi,
                locationMode = locationMode,
                onboardingStep = if (nativeUiState.value.overlayMode == AuraOverlayMode.ONBOARDING) {
                    AuraOnboardingStep.PERMISSION_CENTER
                } else {
                    nativeUiState.value.onboardingStep
                },
                statusBanner = "Profile saved.",
            )
        }

        override fun onSelectPersonality(id: String) {
            val payload = JSONObject().apply { put("personality", id) }.toString()
            callJsHook("onNativeProfilePatch", payload)
            nativeUiState.value = nativeUiState.value.copy(activePersonalityId = id, statusBanner = "Activated $id")
        }

        override fun onTogglePersonality(id: String, enabled: Boolean) {
            val updated = nativeUiState.value.personalities.map {
                if (it.id == id) it.copy(enabled = enabled) else it
            }
            if (updated.none { it.enabled }) {
                Toast.makeText(this@MainActivity, "Keep at least one personality enabled", Toast.LENGTH_SHORT).show()
                return
            }
            val ep = JSONObject().apply {
                updated.forEach { put(it.id, it.enabled) }
            }
            val payload = JSONObject().apply { put("enabledPersonalities", ep) }.toString()
            callJsHook("onNativeProfilePatch", payload)
            nativeUiState.value = nativeUiState.value.copy(personalities = updated)
        }

        override fun onSelectZoyaMode(mode: String) {
            val payload = JSONObject().apply { put("auraMode", mode) }.toString()
            callJsHook("onNativeProfilePatch", payload)
            nativeUiState.value = nativeUiState.value.copy(zoyaMode = mode, statusBanner = "Zoya mode: $mode")
        }

        override fun onUpdateVoiceAndLang(voice: String, language: String) {
            val payload = JSONObject().apply {
                put("voiceName", voice)
                put("language", language)
            }.toString()
            callJsHook("onNativeProfilePatch", payload)
            nativeUiState.value = nativeUiState.value.copy(voiceName = voice, language = language)
        }

        override fun onToggleSetting(key: String, value: Boolean) {
            val payload = JSONObject().apply { put(key, value) }.toString()
            callJsHook("onNativeProfilePatch", payload)
            nativeUiState.value = when (key) {
                "wakeWordEnabled" -> nativeUiState.value.copy(wakeWordEnabled = value)
                "autoMemory" -> nativeUiState.value.copy(autoMemory = value)
                "proactiveMode" -> nativeUiState.value.copy(proactiveMode = value)
                else -> nativeUiState.value
            }
        }

        override fun onRequestMicPermission() {
            explicitMicLauncher.launch(Manifest.permission.RECORD_AUDIO)
        }

        override fun onOpenOverlaySettings() {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))
            } else {
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))
            }
            launchSettingsIntent(intent, Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
        }

        override fun onOpenAccessibilitySettings() {
            launchSettingsIntent(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        }

        override fun onRequestNotifications() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            } else {
                launchSettingsIntent(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
            }
        }

        override fun onOpenNotificationListener() {
            val action = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
                Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS
            } else {
                "android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS"
            }
            launchSettingsIntent(Intent(action), Settings.ACTION_SETTINGS)
        }

        override fun onRequestBatteryOptimization() {
            openBatteryOptimizationSettingsWithPrompt()
        }

        override fun onRequestLocationPermission() {
            locationPermissionLauncher.launch(Manifest.permission.ACCESS_COARSE_LOCATION)
        }

        override fun onRefreshPermissions() {
            refreshNativePermissionSnapshot()
        }

        override fun onOpenNativeSettings() {
            showSettingsDialog()
        }

        override fun onOpenWebTab(tab: String) {
            nativeUiState.value = nativeUiState.value.copy(overlayMode = AuraOverlayMode.NONE)
            callJsHook("onNativeOpenTab", tab)
        }

        override fun onExportData() {
            callJsHook("onNativeExportData", "")
            nativeUiState.value = nativeUiState.value.copy(overlayMode = AuraOverlayMode.NONE)
        }

        override fun onClearChats() {
            callJsHook("onNativeClearChats", "")
            Toast.makeText(this@MainActivity, "Local chats cleared", Toast.LENGTH_SHORT).show()
        }

        override fun onSaveAppUrl(url: String) {
            val target = url.trim()
            if (target.isNotEmpty() && !isValidHttpsUrl(target)) {
                Toast.makeText(this@MainActivity, "AURA App URL must be HTTPS", Toast.LENGTH_SHORT).show()
                return
            }
            currentAppUrl = target
            prefs.edit().putString(KEY_APP_URL, target).apply()
            nativeUiState.value = nativeUiState.value.copy(
                overlayMode = AuraOverlayMode.NONE,
                appUrl = target,
            )
            loadCurrentTarget()
        }

        override fun onSaveCustomApiBase(url: String) {
            val api = normalizeBase(url)
            if (url.isNotEmpty() && api.isEmpty()) {
                Toast.makeText(this@MainActivity, "API base must be HTTPS", Toast.LENGTH_SHORT).show()
                return
            }
            currentApiBase = api
            prefs.edit().putString(KEY_API_BASE, api).apply()
            nativeUiState.value = nativeUiState.value.copy(overlayMode = AuraOverlayMode.NONE, customApiBase = api)
            loadCurrentTarget()
        }

        override fun onFinishOnboarding() {
            nativeUiState.value = nativeUiState.value.copy(
                overlayMode = AuraOverlayMode.NONE,
                onboardingStep = AuraOnboardingStep.COMPLETED,
            )
        }
    }

    @Suppress("DEPRECATION")
    @Deprecated("Deprecated in API 33")
    override fun onBackPressed() {
        if (ayeshaActivationLocked) return
        if (nativeUiState.value.overlayMode != AuraOverlayMode.NONE) {
            nativeUiState.value = nativeUiState.value.copy(overlayMode = AuraOverlayMode.NONE)
            return
        }
        if (webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }

    override fun onDestroy() {
        activityResumed = false
        irisEventUnsubscribe?.invoke()
        irisEventUnsubscribe = null
        if (::prefs.isInitialized) {
            prefs.edit()
                .putBoolean(IrisPrefs.NOTIFICATION_STREAM_ENABLED, false)
                .putBoolean(IrisPrefs.CALL_LISTEN_ENABLED, false)
                .apply()
        }
        IrisSessionStore.configure(false, false, emptySet())
        IrisCallTracker.clearSession()
        IrisTtsManager.stop()
        stopPcmAudioStream()
        IrisPcmAudio.stop()
        if (irisAudioRouteActive) {
            IrisPcmAudio.resetRoute(this)
            irisAudioRouteActive = false
        }
        runCatching { stopService(Intent(this, AuraScreenCaptureService::class.java)) }
        pendingPermissionRequest?.deny()
        pendingPermissionRequest = null
        oauthPopupDialog?.dismiss()
        oauthPopupDialog = null
        stopListeningInternal()
        abandonVoiceAudioFocus()
        activeTtsUtteranceId = null
        try {
            tts?.stop()
            tts?.shutdown()
        } catch (_: Exception) {
        }
        tts = null
        webView.removeJavascriptInterface("NAYRA_NATIVE")
        webView.destroy()
        super.onDestroy()
    }

    private inner class IrisModuleController {
        fun callListen(announce: Boolean, requestedAutoAnswer: Boolean): String {
            runOnUiThread {
                val requestPermissionsAndEnable = {
                    ensureIrisPermission(Manifest.permission.READ_PHONE_STATE) {
                        val enableWithOptionalContacts = {
                            if (ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
                                AlertDialog.Builder(this@MainActivity)
                                    .setTitle("Caller names (optional)")
                                    .setMessage("AURA can look up caller names during this call only; contact details are not saved. You can continue without contact access.")
                                    .setPositiveButton("Allow contacts") { _, _ ->
                                        ensureIrisPermission(Manifest.permission.READ_CONTACTS) { enableCallListener(announce) }
                                    }
                                    .setNeutralButton("Continue without") { _, _ -> enableCallListener(announce) }
                                    .setNegativeButton("Cancel", null)
                                    .show()
                            } else {
                                enableCallListener(announce)
                            }
                        }
                        enableWithOptionalContacts()
                    }
                }
                showIrisConfirmation(
                    "Enable call-state listening?",
                    "Call state and brief summaries remain in this process session only. ${if (announce) "Caller announcements may be heard by nearby people and follow AURA's Sound setting." else "Caller announcements are off."} Auto-answer is disabled; answering or rejecting always needs a separate confirmation.",
                    "Continue",
                ) {
                    requireBackgroundWorkConfirmation(
                        "Background call-state listening",
                        "Battery optimization may delay background delivery. Android will then ask for Phone permission.",
                    ) {
                        requestPermissionsAndEnable()
                    }
                }
                if (requestedAutoAnswer) {
                    IrisEventBus.emit("call_listener", JSONObject().put("autoAnswer", false).put("notice", "Auto-answer is disabled by design."))
                }
            }
            return moduleResult(true, "confirmation_or_permission_required", JSONObject().put("autoAnswer", false))
        }

        private fun enableCallListener(announce: Boolean) {
            if (!announce) IrisTtsManager.stop()
            prefs.edit()
                .putBoolean(IrisPrefs.CALL_LISTEN_ENABLED, true)
                .putBoolean(IrisPrefs.CALL_ANNOUNCE, announce)
                .apply()
            IrisEventBus.emit("call_listener", JSONObject().put("enabled", true).put("announce", announce).put("autoAnswer", false))
            notifyPermissionsChanged()
        }

        fun stopCallListen(): String {
            prefs.edit().putBoolean(IrisPrefs.CALL_LISTEN_ENABLED, false).apply()
            IrisTtsManager.stop()
            IrisCallTracker.clearSession()
            IrisEventBus.emit("call_listener", JSONObject().put("enabled", false).put("autoAnswer", false))
            return moduleResult(true, "stopped", JSONObject().put("autoAnswer", false))
        }

        fun callSummaries(): String = IrisCallTracker.recentSummariesJson()

        fun clearSession(): String {
            prefs.edit()
                .putBoolean(IrisPrefs.NOTIFICATION_STREAM_ENABLED, false)
                .putBoolean(IrisPrefs.CALL_LISTEN_ENABLED, false)
                .apply()
            IrisSessionStore.configure(false, false, emptySet())
            IrisCallTracker.clearSession()
            IrisTtsManager.stop()
            runOnUiThread {
                stopListeningInternal()
                stopPcmAudioStream()
                IrisPcmAudio.stop()
                if (irisAudioRouteActive) {
                    IrisPcmAudio.resetRoute(this@MainActivity)
                    irisAudioRouteActive = false
                }
                runCatching { stopService(Intent(this@MainActivity, AuraScreenCaptureService::class.java)) }
                val stoppedId = activeTtsUtteranceId
                activeTtsUtteranceId = null
                runCatching { tts?.stop() }
                abandonVoiceAudioFocus()
                if (stoppedId != null) callJsHook("onTtsDone", stoppedId)
            }
            IrisEventBus.emit("notification_stream", JSONObject().put("enabled", false))
            IrisEventBus.emit("call_listener", JSONObject().put("enabled", false).put("autoAnswer", false))
            IrisEventBus.emit("audio_stream", JSONObject().put("enabled", false))
            IrisEventBus.emit("screen_capture", JSONObject().put("active", false))
            return moduleResult(true, "session_cleared")
        }

        fun notificationReadStream(filterAppsJson: String, readAloud: Boolean): String {
            val filterApps = parseFilterApps(filterAppsJson)
            runOnUiThread {
                val requestAccessAndEnable = {
                    if (!notificationListenerGranted()) {
                        openNotificationListenerSettingsInternal()
                        IrisEventBus.emit("notification_stream", JSONObject().put("enabled", false).put("notice", "Enable Android Notification Access, then request the stream again."))
                    } else {
                        requireBackgroundWorkConfirmation(
                            "Background notification stream",
                            "Battery optimization may delay background notification delivery.",
                        ) {
                            enableNotificationStream(filterApps, readAloud)
                        }
                    }
                }
                val confirmReadAloudThenEnable = {
                    if (readAloud && !prefs.getBoolean(IrisPrefs.NOTIFICATION_READ_ALOUD, false)) {
                        showIrisConfirmation(
                            "Allow notification read-aloud?",
                            "Short notification text may be spoken aloud where nearby people can hear it. Read-aloud still follows AURA's global Sound setting.",
                            "Allow read-aloud",
                        ) { requestAccessAndEnable() }
                    } else {
                        requestAccessAndEnable()
                    }
                }
                showIrisConfirmation(
                    "Enable notification stream?",
                    "Selected notification text is held in memory only and shared with the assistant only when you ask about messages. It is not saved to chat history, cloud history, memory, or analytics. Direct replies always need a separate confirmation. ${if (readAloud) "Read-aloud may be heard by nearby people." else "Read-aloud is off."}",
                    "Continue",
                ) { confirmReadAloudThenEnable() }
            }
            return moduleResult(true, "confirmation_or_permission_required", JSONObject().put("readAloudRequested", readAloud))
        }

        private fun enableNotificationStream(filterApps: Set<String>, readAloud: Boolean) {
            if (!readAloud) IrisTtsManager.stop()
            prefs.edit()
                .putBoolean(IrisPrefs.NOTIFICATION_STREAM_ENABLED, true)
                .putBoolean(IrisPrefs.NOTIFICATION_READ_ALOUD, readAloud)
                .putStringSet(IrisPrefs.NOTIFICATION_FILTER, filterApps)
                .apply()
            IrisSessionStore.configure(true, readAloud, filterApps)
            runCatching {
                AuraNotificationListenerService.instance?.activeNotifications?.forEach {
                    IrisSessionStore.ingest(this@MainActivity, it, emitEvent = false)
                }
            }
            IrisEventBus.emit("notification_stream", JSONObject().put("enabled", true).put("readAloud", readAloud).put("filterApps", JSONArray(filterApps)))
            IrisEventBus.emit("notification_snapshot", JSONObject().put("items", IrisSessionStore.snapshot()))
            notifyPermissionsChanged()
        }

        fun stopNotificationReadStream(): String {
            prefs.edit().putBoolean(IrisPrefs.NOTIFICATION_STREAM_ENABLED, false).apply()
            IrisTtsManager.stop()
            IrisSessionStore.configure(false, false, emptySet())
            IrisEventBus.emit("notification_stream", JSONObject().put("enabled", false))
            return moduleResult(true, "stopped")
        }

        fun notificationSnapshot(filterAppsJson: String): String =
            JSONObject().put("items", IrisSessionStore.snapshot(parseFilterApps(filterAppsJson))).toString()

        fun notificationReply(key: String, replyText: String): String {
            val record = IrisSessionStore.find(key)
                ?: return moduleResult(false, "not_found", JSONObject().put("error", "That notification is no longer available in this session."))
            if (record.actions.none { action ->
                    action.actionIntent != null && action.remoteInputs.orEmpty().any { it.allowFreeFormInput }
                }
            ) {
                return moduleResult(false, "reply_unavailable", JSONObject().put("error", "This notification has no direct-reply action."))
            }
            val cleanReply = replyText.trim().take(2000)
            if (cleanReply.isBlank()) return moduleResult(false, "invalid_reply", JSONObject().put("error", "Reply text is empty."))
            runOnUiThread {
                showIrisConfirmation(
                    "Confirm direct reply",
                    "Send this reply to ${record.title.ifBlank { record.appLabel }} via ${record.appLabel}?\n\n“$cleanReply”",
                    "Send reply",
                    "Cancel",
                    {
                        val sent = IrisSessionStore.sendReply(this@MainActivity, key, cleanReply)
                        IrisEventBus.emit(
                            "notification_reply",
                            JSONObject()
                                .put("sent", sent)
                                .put("key", key)
                                .put("appLabel", record.appLabel)
                                .put("recipient", record.title),
                        )
                        Toast.makeText(this@MainActivity, if (sent) "Reply sent." else "Reply could not be sent.", Toast.LENGTH_SHORT).show()
                    },
                )
            }
            return moduleResult(true, "confirmation_required", JSONObject().put("recipient", record.title).put("appLabel", record.appLabel))
        }

        fun speak(text: String, interrupt: Boolean): String {
            if (text.isBlank()) return moduleResult(false, "empty_text")
            if (!prefs.getBoolean(IrisPrefs.SOUND_OUTPUT_ENABLED, true)) return moduleResult(false, "sound_output_disabled")
            runOnUiThread { speakNativeText(text, interrupt) }
            return moduleResult(true, "queued")
        }

        fun setSoundOutputEnabled(enabled: Boolean): String {
            prefs.edit().putBoolean(IrisPrefs.SOUND_OUTPUT_ENABLED, enabled).apply()
            if (!enabled) {
                IrisTtsManager.stop()
                runOnUiThread {
                    val stoppedId = activeTtsUtteranceId
                    activeTtsUtteranceId = null
                    runCatching { tts?.stop() }
                    abandonVoiceAudioFocus()
                    if (stoppedId != null) callJsHook("onTtsDone", stoppedId)
                }
            }
            IrisEventBus.emit("sound_output", JSONObject().put("enabled", enabled))
            return moduleResult(true, if (enabled) "enabled" else "disabled")
        }

        fun startPcmStream(sampleRate: Int, channels: Int, format: String): String {
            if (sampleRate != 16_000 || channels != 1 || !format.equals("PCM_S16LE", ignoreCase = true)) {
                return moduleResult(false, "unsupported_format", JSONObject().put("error", "Expected 16000 Hz mono PCM_S16LE."))
            }
            runOnUiThread {
                showIrisConfirmation(
                    "Start microphone audio stream?",
                    "AURA will stream 16 kHz mono audio only while this app is open. Audio is not saved by this module.",
                    "Start stream",
                ) {
                    ensureIrisPermission(Manifest.permission.RECORD_AUDIO) {
                        val serviceIntent = Intent(this@MainActivity, AuraVoiceService::class.java)
                            .setAction(AuraVoiceService.ACTION_START_PCM_STREAM)
                        runCatching { ContextCompat.startForegroundService(this@MainActivity, serviceIntent) }
                            .onFailure { IrisEventBus.emit("audio_stream_error", JSONObject().put("error", "Android could not start audio capture.")) }
                    }
                }
            }
            return moduleResult(true, "confirmation_or_permission_required")
        }

        fun stopPcmStream(): String {
            stopPcmAudioStream()
            return moduleResult(true, "stopped")
        }

        fun playPcm(base64: String, volume: Float): String {
            if (!prefs.getBoolean(IrisPrefs.SOUND_OUTPUT_ENABLED, true)) {
                return moduleResult(false, "sound_output_disabled")
            }
            val decoded = try {
                Base64.decode(base64, Base64.DEFAULT)
            } catch (_: Exception) {
                return moduleResult(false, "invalid_pcm", JSONObject().put("error", "Audio buffer is not valid Base64."))
            }
            if (decoded.size > 1_000_000 || decoded.size % 2 != 0) {
                return moduleResult(false, "invalid_pcm", JSONObject().put("error", "PCM buffer must be even-length and no larger than about 31 seconds."))
            }
            val started = IrisPcmAudio.play(decoded, volume)
            return moduleResult(started, if (started) "playing" else "unavailable")
        }

        fun routeAudio(route: String): String {
            if (route.equals("bluetooth", ignoreCase = true) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED
            ) {
                runOnUiThread {
                    ensureIrisPermission(Manifest.permission.BLUETOOTH_CONNECT) {
                        applyAudioRoute(route)
                    }
                }
                return moduleResult(true, "permission_required")
            }
            return applyAudioRoute(route)
        }

        private fun applyAudioRoute(route: String): String {
            val (ok, message) = IrisPcmAudio.route(this@MainActivity, route)
            irisAudioRouteActive = ok
            IrisEventBus.emit("audio_route", JSONObject().put("route", route).put("ok", ok).put("message", message))
            return moduleResult(ok, if (ok) "routed" else "unavailable", JSONObject().put("message", message))
        }

        fun showOverlay(visible: Boolean, position: String): String {
            runOnUiThread {
                if (!visible) {
                    prefs.edit().putBoolean("orb_enabled", false).apply()
                    stopService(Intent(this@MainActivity, AuraOverlayService::class.java))
                    IrisEventBus.emit("overlay_bubble", JSONObject().put("visible", false))
                    notifyPermissionsChanged()
                    return@runOnUiThread
                }
                showIrisConfirmation(
                    "Enable the floating AURA bubble?",
                    "The bubble can appear over other apps. You can hide it any time from AURA or Android settings. AURA checks battery-optimization status before enabling background behavior.",
                    "Enable bubble",
                ) {
                    requireBackgroundWorkConfirmation("Enable floating overlay", "The overlay will remain opt-in and can be disabled at any time.") {
                        if (!overlayGranted()) {
                            openOverlaySettingsInternal()
                            IrisEventBus.emit("overlay_bubble", JSONObject().put("visible", false).put("notice", "Grant Display over other apps, then request the bubble again."))
                        } else {
                            applyOrbPosition(position)
                            prefs.edit().putBoolean("orb_enabled", true).apply()
                            runCatching { startService(Intent(this@MainActivity, AuraOverlayService::class.java)) }
                            IrisEventBus.emit("overlay_bubble", JSONObject().put("visible", true))
                            notifyPermissionsChanged()
                        }
                    }
                }
            }
            return moduleResult(true, "confirmation_required")
        }

        private fun applyOrbPosition(position: String) {
            val dm = resources.displayMetrics
            val size = (72 * dm.density).toInt()
            val maxX = (dm.widthPixels - size).coerceAtLeast(0)
            val maxY = (dm.heightPixels - size).coerceAtLeast(0)
            val trimmed = position.trim()
            val parsed = runCatching { JSONObject(trimmed) }.getOrNull()
            val x: Int
            val y: Int
            if (parsed != null) {
                x = parsed.optInt("x", prefs.getInt("orb_x", (16 * dm.density).toInt())).coerceIn(0, maxX)
                y = parsed.optInt("y", prefs.getInt("orb_y", (220 * dm.density).toInt())).coerceIn(0, maxY)
            } else {
                x = if (trimmed.equals("right", true)) (maxX - (10 * dm.density).toInt()).coerceAtLeast(0)
                    else (10 * dm.density).toInt().coerceAtMost(maxX)
                y = prefs.getInt("orb_y", (220 * dm.density).toInt()).coerceIn(0, maxY)
            }
            prefs.edit().putInt("orb_x", x).putInt("orb_y", y).apply()
        }

        fun setAutoStart(enabled: Boolean): String {
            if (!enabled) {
                prefs.edit().putBoolean(IrisPrefs.AUTO_START_ON_BOOT, false).apply()
                IrisEventBus.emit("autostart", JSONObject().put("enabled", false))
                return moduleResult(true, "disabled")
            }
            runOnUiThread {
                val message = if (batteryUnrestricted()) {
                    "On restart, AURA may restore only the overlay bubble you already enabled. Microphone listening will never start at boot."
                } else {
                    "Battery optimization is currently active and may delay boot startup. AURA will restore only the explicitly enabled overlay; microphone listening will never start at boot."
                }
                showIrisConfirmation("Enable boot autostart?", message, "Enable") {
                    prefs.edit().putBoolean(IrisPrefs.AUTO_START_ON_BOOT, true).apply()
                    IrisEventBus.emit("autostart", JSONObject().put("enabled", true).put("batteryUnrestricted", batteryUnrestricted()))
                }
            }
            return moduleResult(true, "confirmation_required")
        }

        fun requestOemBatteryExemption(oem: String): String {
            runOnUiThread {
                if (batteryUnrestricted()) {
                    IrisEventBus.emit("battery_optimization", JSONObject().put("unrestricted", true).put("oem", oem))
                    return@runOnUiThread
                }
                val target = oem.trim().ifBlank { "auto" }.take(20)
                showIrisConfirmation(
                    "Open battery settings?",
                    "AURA checked battery optimization: it is active. The next screen is an Android or device-maker setting. No exemption will be granted automatically.",
                    "Open settings",
                ) {
                    launchSettingsIntent(IrisBatterySettings.recommendedIntent(this@MainActivity, target), Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                }
            }
            return moduleResult(true, "confirmation_required_or_already_unrestricted")
        }

        fun startScreenCapture(fps: Int, purpose: String): String {
            if (AuraScreenCaptureService.isCapturing) return moduleResult(true, "already_active")
            runOnUiThread {
                pendingScreenCaptureFps = fps.coerceIn(1, 2)
                pendingScreenCapturePurpose = purpose.trim().take(120).ifBlank { "Visual context" }
                showIrisConfirmation(
                    "Share your screen with AURA?",
                    "Android will show its own screen-capture prompt. Frames are downscaled, limited to 2 per second, and kept in memory only. Purpose: $pendingScreenCapturePurpose",
                    "Continue",
                ) {
                    try {
                        val manager = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                        screenCaptureLauncher.launch(manager.createScreenCaptureIntent())
                    } catch (_: Exception) {
                        IrisEventBus.emit("screen_capture_error", JSONObject().put("error", "Android screen-capture prompt is unavailable."))
                    }
                }
            }
            return moduleResult(true, "confirmation_required", JSONObject().put("fps", fps.coerceIn(1, 2)))
        }

        fun stopScreenCapture(): String {
            runCatching { stopService(Intent(this@MainActivity, AuraScreenCaptureService::class.java)) }
            return moduleResult(true, "stopped")
        }

        fun deviceCall(operation: String, target: String): String {
            val op = operation.trim().lowercase(Locale.ROOT)
            if (op == "dial") {
                val directNumber = normalizePhone(target)
                if (directNumber != null) {
                    confirmOpenDialer(directNumber, target)
                } else {
                    if (target.isBlank()) return moduleResult(false, "missing_contact", JSONObject().put("error", "Provide a phone number or contact name."))
                    runOnUiThread {
                        resolveContactNumber(target, "device_call") { phone, name -> confirmOpenDialer(phone, name) }
                    }
                }
                return moduleResult(true, "dialer_confirmation_required")
            }
            if (op !in setOf("answer", "reject", "hangup")) {
                return moduleResult(false, "unsupported_operation", JSONObject().put("error", "Use dial, answer, reject, or hangup."))
            }
            runOnUiThread {
                ensureIrisPermission(Manifest.permission.ANSWER_PHONE_CALLS) {
                    val answering = op == "answer"
                    showIrisConfirmation(
                        if (answering) "Answer incoming call?" else "End this call?",
                        if (answering) "This will answer the current incoming call now." else "This will disconnect the current call now.",
                        if (answering) "Answer call" else "End call",
                    ) {
                        val telecom = getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
                        val method = if (answering) "acceptRingingCall" else "endCall"
                        val success = runCatching {
                            val callable = TelecomManager::class.java.getMethod(method)
                            callable.invoke(telecom)
                            true
                        }.getOrDefault(false)
                        IrisEventBus.emit("device_call", JSONObject().put("operation", op).put("ok", success))
                        Toast.makeText(this@MainActivity, if (success) "Call action requested." else "This Android version or dialer does not expose that call action.", Toast.LENGTH_SHORT).show()
                    }
                }
            }
            return moduleResult(true, "permission_and_confirmation_required")
        }

        private fun normalizePhone(raw: String): String? {
            val compact = raw.trim().replace(Regex("[\\s().-]"), "")
            return compact.takeIf { Regex("^\\+?[0-9]{5,20}$").matches(it) }
        }

        private fun confirmOpenDialer(phone: String, label: String) {
            runOnUiThread {
                showIrisConfirmation(
                    "Open dialer?",
                    "Open the Android dialer for $label? AURA will not place the call; review the number and tap Call in the dialer yourself.",
                    "Open dialer",
                ) {
                    val intent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:${Uri.encode(phone)}"))
                    val opened = runCatching { startActivity(intent); true }.getOrDefault(false)
                    IrisEventBus.emit("device_call", JSONObject().put("operation", "dial").put("opened", opened).put("contact", label))
                }
            }
        }

        private fun showContactChoices(matches: List<Pair<String, String>>, onSelected: (String, String) -> Unit) {
            val labels = matches.map { "${it.first} · ${it.second}" }.toTypedArray()
            AlertDialog.Builder(this@MainActivity)
                .setTitle("Choose a contact number")
                .setItems(labels) { _, which -> matches.getOrNull(which)?.let { onSelected(it.second, it.first) } }
                .setNegativeButton("Cancel", null)
                .show()
        }

        fun whatsappCompose(contact: String, message: String, sendImmediately: Boolean): String {
            val cleanMessage = message.trim().take(2000)
            if (contact.isBlank() || cleanMessage.isBlank()) return moduleResult(false, "invalid_input", JSONObject().put("error", "A single recipient and a non-empty message are required."))
            runOnUiThread {
                val immediateNotice = if (sendImmediately) "\n\nThe send_immediately request is ignored: AURA will only open a draft. You must review and tap Send in WhatsApp." else ""
                showIrisConfirmation(
                    "WhatsApp terms-of-service warning",
                    "Automating WhatsApp may violate WhatsApp's Terms of Service. This flow only opens one prefilled draft and never sends it automatically. Do not use for bulk messaging or spam.$immediateNotice",
                    "Continue to draft",
                ) {
                    resolveContactNumber(contact) { phone, name ->
                        val waPhone = normalizePhone(phone)?.filter { it.isDigit() }.orEmpty()
                        if (waPhone.length !in 5..20) {
                            IrisEventBus.emit("whatsapp_compose", JSONObject().put("opened", false).put("error", "A valid international phone number is required."))
                        } else {
                            showIrisConfirmation(
                                "Open WhatsApp draft?",
                                "Open one unsent draft to $name ($phone)? Review the recipient and message in WhatsApp; AURA will not tap Send.\n\n$cleanMessage",
                                "Open draft",
                            ) {
                                val uri = Uri.parse("https://wa.me/$waPhone?text=${Uri.encode(cleanMessage)}")
                                val opened = runCatching { startActivity(Intent(Intent.ACTION_VIEW, uri)); true }.getOrDefault(false)
                                IrisEventBus.emit("whatsapp_compose", JSONObject().put("opened", opened).put("recipient", name).put("autoSent", false))
                            }
                        }
                    }
                }
            }
            return moduleResult(true, "terms_warning_and_owner_confirmation_required", JSONObject().put("autoSend", false))
        }

        private fun resolveContactNumber(
            contact: String,
            noMatchEventName: String = "whatsapp_compose",
            onResolved: (String, String) -> Unit,
        ) {
            val cleanContact = contact.trim().take(100)
            val direct = normalizePhone(cleanContact)
            if (direct != null) {
                onResolved(direct, cleanContact.take(80))
                return
            }
            showIrisConfirmation(
                "Search contacts on this device?",
                "AURA will look up “$cleanContact” once to find a phone number. Contact details are not saved; you will review the selected number before opening a dialer or WhatsApp draft.",
                "Search contacts",
            ) {
                ensureIrisPermission(Manifest.permission.READ_CONTACTS) {
                    val matches = IrisContactResolver.phoneNumbers(this@MainActivity, cleanContact)
                    when (matches.size) {
                        0 -> IrisEventBus.emit(noMatchEventName, JSONObject().put("opened", false).put("ok", false).put("error", "No matching contact number found."))
                        1 -> onResolved(matches[0].second, matches[0].first)
                        else -> showContactChoices(matches) { number, name -> onResolved(number, name) }
                    }
                }
            }
        }

        fun deviceAlarms(operation: String, optionsJson: String): String {
            val op = operation.trim().lowercase(Locale.ROOT)
            val options = runCatching { JSONObject(optionsJson) }.getOrDefault(JSONObject())
            runOnUiThread {
                when (op) {
                    "set_alarm" -> {
                        val hour = options.optInt("hour", -1)
                        val minute = options.optInt("minute", -1)
                        if (hour !in 0..23 || minute !in 0..59) {
                            IrisEventBus.emit("device_alarm", JSONObject().put("ok", false).put("error", "Provide hour 0–23 and minute 0–59."))
                            return@runOnUiThread
                        }
                        val intent = Intent(AlarmClock.ACTION_SET_ALARM)
                            .putExtra(AlarmClock.EXTRA_HOUR, hour)
                            .putExtra(AlarmClock.EXTRA_MINUTES, minute)
                            .putExtra(AlarmClock.EXTRA_MESSAGE, options.optString("message", "AURA alarm").take(80))
                            .putExtra(AlarmClock.EXTRA_SKIP_UI, false)
                        launchDeviceIntent(intent, "device_alarm", "Clock app could not open the alarm editor.")
                    }
                    "set_timer" -> {
                        val seconds = options.optInt("seconds", options.optInt("length", 0))
                        if (seconds !in 1..86_400) {
                            IrisEventBus.emit("device_alarm", JSONObject().put("ok", false).put("error", "Timer duration must be 1 second to 24 hours."))
                            return@runOnUiThread
                        }
                        val intent = Intent(AlarmClock.ACTION_SET_TIMER)
                            .putExtra(AlarmClock.EXTRA_LENGTH, seconds)
                            .putExtra(AlarmClock.EXTRA_MESSAGE, options.optString("message", "AURA timer").take(80))
                            .putExtra(AlarmClock.EXTRA_SKIP_UI, false)
                        launchDeviceIntent(intent, "device_alarm", "Clock app could not open the timer.")
                    }
                    "show_timers" -> launchDeviceIntent(Intent(AlarmClock.ACTION_SHOW_TIMERS), "device_alarm", "No timer app handled the request.")
                    "calendar_read" -> showIrisConfirmation(
                        "Read upcoming calendar events?",
                        "AURA will read up to 12 events from the next 7 days for this request only. Titles and times stay in this session and are not saved to chat or memory.",
                        "Read calendar",
                    ) {
                        ensureIrisPermission(Manifest.permission.READ_CALENDAR) {
                            Thread({
                                val payload = runCatching {
                                    JSONObject().put("ok", true).put("events", IrisCalendarHelper.readUpcoming(this@MainActivity))
                                }.getOrElse { JSONObject().put("ok", false).put("error", "Calendar events could not be read.") }
                                IrisEventBus.emit("calendar_read", payload)
                            }, "IrisCalendarRead").apply { isDaemon = true; start() }
                        }
                    }
                    "calendar_write" -> {
                        val title = options.optString("title", "").trim().take(120)
                        if (title.isEmpty()) {
                            IrisEventBus.emit("calendar_write", JSONObject().put("ok", false).put("error", "Event title is required."))
                            return@runOnUiThread
                        }
                        val begin = options.optLong("beginTime", System.currentTimeMillis() + 60_000L).coerceAtLeast(System.currentTimeMillis())
                        val end = options.optLong("endTime", begin + 60 * 60_000L).coerceAtLeast(begin + 60_000L)
                        showIrisConfirmation("Create calendar event?", "AURA will open your calendar's event editor. Review the title and time, then save it there.", "Open calendar") {
                            val intent = Intent(Intent.ACTION_INSERT).setData(CalendarContract.Events.CONTENT_URI)
                                .putExtra(CalendarContract.Events.TITLE, title)
                                .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, begin)
                                .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, end)
                            if (options.has("location")) intent.putExtra(CalendarContract.Events.EVENT_LOCATION, options.optString("location").take(120))
                            if (options.has("description")) intent.putExtra(CalendarContract.Events.DESCRIPTION, options.optString("description").take(500))
                            launchDeviceIntent(intent, "calendar_write", "No calendar app handled the request.")
                        }
                    }
                    else -> IrisEventBus.emit("device_alarm", JSONObject().put("ok", false).put("error", "Unsupported alarm/calendar action."))
                }
            }
            return moduleResult(true, "system_ui_or_permission_required")
        }

        private fun launchDeviceIntent(intent: Intent, eventName: String, errorMessage: String) {
            val launched = runCatching {
                if (intent.resolveActivity(packageManager) == null) return@runCatching false
                startActivity(intent)
                true
            }.getOrDefault(false)
            IrisEventBus.emit(eventName, JSONObject().put("ok", launched).put("error", if (launched) "" else errorMessage))
        }

        private fun confirmOpenApp(label: String, packageName: String, intent: Intent) {
            showIrisConfirmation(
                "Open app?",
                "Open $label ($packageName)? AURA will only launch the selected app.",
                "Open app",
            ) {
                val opened = runCatching { startActivity(intent); true }.getOrDefault(false)
                IrisEventBus.emit("device_media_open", JSONObject().put("ok", opened).put("kind", "app").put("label", label).put("packageName", packageName))
            }
        }

        fun deviceMediaOpen(kind: String, query: String): String {
            val clean = query.trim().take(500)
            val mediaKind = kind.trim().lowercase(Locale.ROOT)
            if (mediaKind == "app") {
                if (clean.isBlank()) return moduleResult(false, "missing_app", JSONObject().put("error", "Provide an app name or package name."))
                runOnUiThread {
                    val matches = runCatching {
                        packageManager.getInstalledApplications(0).mapNotNull { app ->
                            val label = runCatching { packageManager.getApplicationLabel(app).toString() }.getOrDefault(app.packageName)
                            if (!app.packageName.equals(clean, true) && !label.contains(clean, true) && !app.packageName.contains(clean, true)) null
                            else packageManager.getLaunchIntentForPackage(app.packageName)?.let { Triple(label.take(100), app.packageName, it) }
                        }.distinctBy { it.second }.sortedBy { it.first.lowercase(Locale.ROOT) }.take(20)
                    }.getOrDefault(emptyList())
                    when (matches.size) {
                        0 -> IrisEventBus.emit("device_media_open", JSONObject().put("ok", false).put("error", "No launchable app matched that name."))
                        1 -> confirmOpenApp(matches[0].first, matches[0].second, matches[0].third)
                        else -> AlertDialog.Builder(this@MainActivity)
                            .setTitle("Choose an app")
                            .setItems(matches.map { "${it.first} · ${it.second}" }.toTypedArray()) { _, which ->
                                matches.getOrNull(which)?.let { confirmOpenApp(it.first, it.second, it.third) }
                            }
                            .setNegativeButton("Cancel", null)
                            .show()
                    }
                }
                return moduleResult(true, "app_selection_and_confirmation_required")
            }
            val action: Intent = when (mediaKind) {
                "whatsapp" -> return moduleResult(false, "use_whatsapp_compose", JSONObject().put("error", "Use iris_whatsapp_compose; it shows the Terms-of-Service warning and never sends automatically."))
                "spotify" -> Intent(Intent.ACTION_VIEW, Uri.parse("https://open.spotify.com/search/${Uri.encode(clean)}"))
                "youtube" -> Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/results?search_query=${Uri.encode(clean)}"))
                "geo" -> Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=${Uri.encode(clean)}"))
                "tel" -> {
                    val phone = normalizePhone(clean) ?: return moduleResult(false, "invalid_number", JSONObject().put("error", "A valid phone number is required."))
                    Intent(Intent.ACTION_DIAL, Uri.parse("tel:${Uri.encode(phone)}"))
                }
                "sms" -> {
                    val number = normalizePhone(clean)
                        ?: return moduleResult(false, "invalid_number", JSONObject().put("error", "A valid phone number is required."))
                    Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:${Uri.encode(number)}"))
                }
                "web" -> {
                    if (clean.startsWith("http://", true)) return moduleResult(false, "invalid_url", JSONObject().put("error", "Only HTTPS URLs are accepted."))
                    val url = if (clean.startsWith("https://", true)) clean else if (clean.contains('.') && !clean.contains(' ')) "https://$clean" else "https://www.google.com/search?q=${Uri.encode(clean)}"
                    val parsed = Uri.parse(url)
                    if (!parsed.scheme.equals("https", true) || parsed.host.isNullOrBlank()) {
                        return moduleResult(false, "invalid_url", JSONObject().put("error", "Only valid HTTPS URLs or search terms are accepted."))
                    }
                    val host = parsed.host.orEmpty().lowercase(Locale.ROOT).removePrefix("www.")
                    val blockedHosts = setOf("youtube.com", "youtu.be", "whatsapp.com", "wa.me", "instagram.com", "facebook.com", "fb.com", "twitter.com", "x.com", "tiktok.com", "linkedin.com", "t.me", "telegram.me", "telegram.org", "discord.com", "discord.gg", "reddit.com", "threads.net", "snapchat.com", "pinterest.com")
                    if (blockedHosts.any { host == it || host.endsWith(".$it") }) {
                        return moduleResult(false, "blocked_destination", JSONObject().put("error", "Social media and call links are disabled. Use the dedicated consent flow for a WhatsApp draft."))
                    }
                    Intent(Intent.ACTION_VIEW, parsed)
                }
                else -> return moduleResult(false, "unsupported_media", JSONObject().put("error", "Supported types: app, spotify, youtube, geo, tel, sms, web. Use iris_whatsapp_compose for a consent-confirmed draft."))
            }
            if (mediaKind == "tel" || mediaKind == "sms") {
                val isDialer = mediaKind == "tel"
                val confirmationMessage = if (isDialer) {
                    "Open the Android dialer for $clean? AURA will not place the call; review the number and tap Call yourself."
                } else {
                    "Open the SMS composer for $clean? AURA will not send anything; review the draft and tap Send yourself."
                }
                runOnUiThread {
                    showIrisConfirmation(
                        if (isDialer) "Open dialer?" else "Open SMS composer?",
                        confirmationMessage,
                        if (isDialer) "Open dialer" else "Open composer",
                    ) { launchDeviceIntent(action, "device_media_open", "No app handled this request.") }
                }
                return moduleResult(true, "native_confirmation_required")
            }
            runOnUiThread { launchDeviceIntent(action, "device_media_open", "No app handled this request.") }
            return moduleResult(true, "opened_by_user_intent")
        }

        fun deviceLocationWeather(operation: String, destination: String, locationMode: String): String {
            val op = operation.trim().lowercase(Locale.ROOT)
            val cleanDestination = destination.trim().take(160)
            val mode = locationMode.trim().lowercase(Locale.ROOT)
            val locationPrecisionCopy = if (mode == "precise") "precise location" else "approximate location (coordinates rounded to about 1 km)"
            val weatherCoordinateCopy = if (mode == "precise") "precise coordinates" else "approximate coordinates rounded to about 1 km"
            if ((op == "get_location" || (op == "weather" && cleanDestination.isBlank())) && mode !in setOf("approximate", "precise")) {
                return moduleResult(false, "location_policy_off", JSONObject().put("error", "Enable the app's Location Policy before using device location."))
            }
            when (op) {
                "navigate" -> {
                    if (cleanDestination.isBlank()) return moduleResult(false, "missing_destination")
                    val mapIntent = Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=${Uri.encode(cleanDestination)}"))
                    runOnUiThread { launchDeviceIntent(mapIntent, "navigate", "No maps app handled the request.") }
                    return moduleResult(true, "opened_maps")
                }
                "get_location" -> {
                    runOnUiThread {
                        showIrisConfirmation(
                            "Use current location?",
                            "AURA will read your $locationPrecisionCopy for this request only. Coordinates are shown in this session and are not saved or sent to a server.",
                            "Share location",
                        ) {
                            val permission = if (mode == "precise") Manifest.permission.ACCESS_FINE_LOCATION else Manifest.permission.ACCESS_COARSE_LOCATION
                            ensureIrisPermission(permission) {
                                requestLocationOnce(preferPrecise = mode == "precise") { location ->
                                    val payload = if (location == null) {
                                        JSONObject().put("ok", false).put("error", "No current location is available.")
                                    } else {
                                        val latitude = if (mode == "approximate") kotlin.math.round(location.latitude * 100.0) / 100.0 else location.latitude
                                        val longitude = if (mode == "approximate") kotlin.math.round(location.longitude * 100.0) / 100.0 else location.longitude
                                        val accuracy = if (mode == "approximate") maxOf(location.accuracy, 1000f) else location.accuracy
                                        JSONObject().put("ok", true).put("latitude", latitude).put("longitude", longitude).put("accuracyMeters", accuracy).put("timestamp", location.time)
                                    }
                                    IrisEventBus.emit("location_result", payload)
                                }
                            }
                        }
                    }
                    return moduleResult(true, "location_confirmation_required")
                }
                "weather" -> {
                    if (cleanDestination.isNotBlank()) {
                        runOnUiThread {
                            showIrisConfirmation(
                                "Look up weather?",
                                "The city name “$cleanDestination” will be sent to Open-Meteo to retrieve current weather. No location permission is used.",
                                "Look up weather",
                            ) { fetchWeather(city = cleanDestination, latitude = null, longitude = null) }
                        }
                        return moduleResult(true, "weather_confirmation_required")
                    }
                    runOnUiThread {
                        showIrisConfirmation(
                            "Use location for weather?",
                            "AURA will read your current location and send $weatherCoordinateCopy to Open-Meteo for this weather request. They are not saved after the request.",
                            "Use location",
                        ) {
                            val permission = if (mode == "precise") Manifest.permission.ACCESS_FINE_LOCATION else Manifest.permission.ACCESS_COARSE_LOCATION
                            ensureIrisPermission(permission) {
                                requestLocationOnce(preferPrecise = mode == "precise") { location ->
                                    if (location == null) {
                                        IrisEventBus.emit("weather_result", JSONObject().put("ok", false).put("error", "No current location is available."))
                                    } else {
                                        val latitude = if (mode == "approximate") kotlin.math.round(location.latitude * 100.0) / 100.0 else location.latitude
                                        val longitude = if (mode == "approximate") kotlin.math.round(location.longitude * 100.0) / 100.0 else location.longitude
                                        fetchWeather(city = null, latitude = latitude, longitude = longitude)
                                    }
                                }
                            }
                        }
                    }
                    return moduleResult(true, "location_and_weather_confirmation_required")
                }
                else -> return moduleResult(false, "unsupported_operation", JSONObject().put("error", "Use get_location, navigate, or weather."))
            }
        }

        private val locationHandler = Handler(Looper.getMainLooper())

        @SuppressLint("MissingPermission")
        private fun requestLocationOnce(preferPrecise: Boolean = false, onResult: (Location?) -> Unit) {
            val manager = getSystemService(Context.LOCATION_SERVICE) as? LocationManager
            if (manager == null) {
                onResult(null)
                return
            }
            val now = System.currentTimeMillis()
            val lastKnown = IrisLocationHelper.lastKnownLocation(this@MainActivity, preferPrecise)
                ?.takeIf { now - it.time in 0..15 * 60_000L }
            if (lastKnown != null) {
                onResult(lastKnown)
                return
            }
            val preferredProviders = if (preferPrecise) {
                listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
            } else {
                listOf(LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER)
            }
            val provider = runCatching {
                val enabledProviders = manager.getProviders(true)
                preferredProviders.firstOrNull { it in enabledProviders }
            }.getOrNull()
            if (provider == null) {
                onResult(lastKnown)
                return
            }
            var done = false
            lateinit var listener: LocationListener
            val timeout = Runnable {
                if (!done) {
                    done = true
                    runCatching { manager.removeUpdates(listener) }
                    onResult(lastKnown)
                }
            }
            listener = object : LocationListener {
                override fun onLocationChanged(location: Location) {
                    if (done) return
                    done = true
                    locationHandler.removeCallbacks(timeout)
                    runCatching { manager.removeUpdates(this) }
                    onResult(location)
                }
                @Deprecated("Deprecated in API 29")
                override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit
                override fun onProviderEnabled(provider: String) = Unit
                override fun onProviderDisabled(provider: String) = Unit
            }
            try {
                manager.requestSingleUpdate(provider, listener, Looper.getMainLooper())
                locationHandler.postDelayed(timeout, 8_000L)
            } catch (_: SecurityException) {
                onResult(null)
            } catch (_: Exception) {
                onResult(lastKnown)
            }
        }

        private fun fetchWeather(city: String?, latitude: Double?, longitude: Double?) {
            Thread({
                val result = runCatching {
                    var lat = latitude
                    var lon = longitude
                    var resolvedCity = city.orEmpty()
                    var country = ""
                    if (lat == null || lon == null) {
                        val query = URLEncoder.encode(resolvedCity, StandardCharsets.UTF_8.name())
                        val geocode = fetchHttpsJson("https://geocoding-api.open-meteo.com/v1/search?name=$query&count=1&language=en&format=json")
                        val match = geocode.optJSONArray("results")?.optJSONObject(0)
                            ?: throw IllegalStateException("City was not found.")
                        lat = match.optDouble("latitude")
                        lon = match.optDouble("longitude")
                        resolvedCity = match.optString("name", resolvedCity)
                        country = match.optString("country", "")
                    }
                    val forecast = fetchHttpsJson("https://api.open-meteo.com/v1/forecast?latitude=$lat&longitude=$lon&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto")
                    val current = forecast.optJSONObject("current") ?: throw IllegalStateException("Weather data is unavailable.")
                    val temp = current.optDouble("temperature_2m", Double.NaN)
                    val code = current.optInt("weather_code", -1)
                    val condition = weatherCondition(code)
                    val place = if (resolvedCity.isNotBlank()) listOf(resolvedCity, country).filter { it.isNotBlank() }.joinToString(", ") else "Current location"
                    JSONObject().apply {
                        put("ok", temp.isFinite())
                        put("city", place)
                        put("temperatureC", temp)
                        put("feelsLikeC", current.optDouble("apparent_temperature", Double.NaN))
                        put("humidity", current.optInt("relative_humidity_2m", -1))
                        put("windKmh", current.optDouble("wind_speed_10m", Double.NaN))
                        put("condition", condition)
                        put("summary", "$place: ${temp.toInt()}°C, $condition.")
                    }
                }.getOrElse { JSONObject().put("ok", false).put("error", it.message ?: "Weather lookup failed.") }
                IrisEventBus.emit("weather_result", result)
            }, "IrisWeatherLookup").apply { isDaemon = true; start() }
        }

        private fun fetchHttpsJson(address: String): JSONObject {
            val uri = Uri.parse(address)
            require(uri.scheme == "https" && uri.host in setOf("api.open-meteo.com", "geocoding-api.open-meteo.com"))
            val connection = (URL(address).openConnection() as HttpURLConnection).apply {
                connectTimeout = 6_000
                readTimeout = 6_000
                instanceFollowRedirects = false
                requestMethod = "GET"
            }
            try {
                if (connection.responseCode !in 200..299) throw IllegalStateException("Weather service returned HTTP ${connection.responseCode}.")
                val body = connection.inputStream.bufferedReader().use { it.readText().take(400_000) }
                return JSONObject(body)
            } finally {
                connection.disconnect()
            }
        }

        private fun weatherCondition(code: Int): String = when (code) {
            0 -> "Clear sky"
            1 -> "Mainly clear"
            2 -> "Partly cloudy"
            3 -> "Overcast"
            45, 48 -> "Foggy"
            51, 53, 55 -> "Drizzle"
            61, 63, 65, 80, 81, 82 -> "Rain"
            71, 73, 75, 77, 85, 86 -> "Snow"
            95, 96, 99 -> "Thunderstorm"
            else -> "Variable conditions"
        }

        fun requestApkInstall(): String {
            runOnUiThread { apkInstallPicker.launch(arrayOf("application/vnd.android.package-archive", "application/octet-stream")) }
            return moduleResult(true, "apk_picker_opened")
        }

        fun analyzeManifest(mode: String): String {
            pendingManifestMode = mode.trim().lowercase(Locale.ROOT).takeIf { it in setOf("summary", "components", "permissions", "full") } ?: "summary"
            runOnUiThread { apkManifestPicker.launch(arrayOf("application/vnd.android.package-archive", "application/octet-stream")) }
            return moduleResult(true, "apk_picker_opened", JSONObject().put("mode", pendingManifestMode))
        }

        fun unsupportedDesktopTool(tool: String, detail: String): String {
            val result = JSONObject()
                .put("available", false)
                .put("tool", tool)
                .put("reason", "This Android APK has no paired desktop reverse-engineering bridge configured.")
                .put("detail", detail.take(160))
            IrisEventBus.emit("rea_tool", result)
            return result.toString()
        }

        private fun parseFilterApps(raw: String): Set<String> {
            val values = runCatching {
                val json = JSONArray(raw)
                (0 until json.length()).map { json.optString(it) }
            }.getOrElse { raw.split(',') }
            return values.map { it.trim().take(100) }.filter { it.isNotEmpty() }.toSet().take(32).toSet()
        }
    }

    private fun openNotificationListenerSettingsInternal() {
        val action = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
            Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS
        } else {
            "android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS"
        }
        launchSettingsIntent(Intent(action), Settings.ACTION_SETTINGS)
    }

    private fun openOverlaySettingsInternal() {
        val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))
        } else {
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))
        }
        launchSettingsIntent(intent, Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
    }

    private fun speakNativeText(text: String, interrupt: Boolean) {
        if (text.isBlank() || !ttsReady) return
        requestVoiceAudioFocus()
        val utteranceId = "iris_native_${System.currentTimeMillis()}_${System.nanoTime()}"
        activeTtsUtteranceId = utteranceId
        val queueMode = if (interrupt) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD
        val result = tts?.speak(text.trim().take(480), queueMode, null, utteranceId) ?: TextToSpeech.ERROR
        if (result != TextToSpeech.SUCCESS && activeTtsUtteranceId == utteranceId) {
            activeTtsUtteranceId = null
            abandonVoiceAudioFocus()
        }
    }

    private fun stopPcmAudioStream() {
        runCatching { stopService(Intent(this, AuraVoiceService::class.java)) }
    }

    private fun openBatteryOptimizationSettingsWithPrompt() {
        if (batteryUnrestricted()) {
            Toast.makeText(this, "Battery optimization is already disabled for AURA.", Toast.LENGTH_SHORT).show()
            return
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            launchSettingsIntent(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
            return
        }
        showIrisConfirmation(
            "Request battery exemption?",
            "Android may exempt AURA from battery optimization. This can increase background battery use. You can deny or revoke the exemption in system settings.",
            "Open Android prompt",
        ) {
            launchSettingsIntent(
                Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")),
                Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS,
            )
        }
    }

    private fun confirmApkInstall(uri: Uri) {
        if (uri.scheme != "content") {
            IrisEventBus.emit("app_install", JSONObject().put("status", "rejected").put("error", "Only a user-selected content URI is accepted."))
            return
        }
        pendingInstallUri = uri
        showIrisConfirmation(
            "Confirm APK installation",
            "AURA will open Android's package installer for this selected APK. Verify the source. Android will show another confirmation before anything is installed.",
            "Open installer",
        ) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
                waitingForInstallSourceSettings = true
                launchSettingsIntent(
                    Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")),
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                )
            } else {
                launchApkInstaller(uri)
            }
        }
    }

    private fun handleReturnedFromInstallSourceSettings() {
        if (!waitingForInstallSourceSettings) return
        waitingForInstallSourceSettings = false
        val uri = pendingInstallUri
        pendingInstallUri = null
        if (uri == null) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
            IrisEventBus.emit("app_install", JSONObject().put("status", "cancelled").put("error", "Install permission was not granted."))
            return
        }
        launchApkInstaller(uri)
    }

    private fun launchApkInstaller(uri: Uri) {
        val intent = Intent(Intent.ACTION_INSTALL_PACKAGE).apply {
            setData(uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        val launched = runCatching { startActivity(intent); true }.getOrDefault(false)
        IrisEventBus.emit("app_install", JSONObject().put("status", if (launched) "installer_opened" else "failed").put("systemConfirmationRequired", true))
    }

    private fun analyzeSelectedManifest(uri: Uri, mode: String) {
        Thread({
            val result = IrisManifestAnalyzer.analyze(applicationContext, uri, mode)
            IrisEventBus.emit("manifest_analysis", result)
        }, "IrisManifestAnalysis").apply { isDaemon = true; start() }
    }

    /** Exposed to the trusted HTTPS app origin for voice, TTS, and Android permissions. */
    inner class NativeBridge {
        @JavascriptInterface
        fun setAyeshaActivationLocked(locked: Boolean) {
            if (!isAssetOrigin()) return
            ayeshaActivationLocked = locked
        }

        @JavascriptInterface
        fun openSettings() {
            if (!isTrustedNativePage()) return
            runOnUiThread { showSettingsDialog() }
        }

        @JavascriptInterface
        fun startBrowserSignIn(authUrl: String) {
            if (!isTrustedNativePage() || !AuthRedirectManager.isValidHttpsUrl(authUrl)) return
            runOnUiThread {
                val launched = authRedirectManager.launchBrowserSignIn(this@MainActivity, authUrl)
                if (!launched) {
                    callJsHook("onNativeAuthCallback", "auraai://auth-callback?error=auth%2Fbrowser-unavailable")
                }
            }
        }

        @JavascriptInterface
        fun openNativeOnboarding(stepName: String = "GOOGLE_LOGIN") {
            if (!isTrustedNativePage()) return
            runOnUiThread {
                refreshNativePermissionSnapshot()
                val step = runCatching { AuraOnboardingStep.valueOf(stepName) }
                    .getOrDefault(AuraOnboardingStep.GOOGLE_LOGIN)
                nativeUiState.value = nativeUiState.value.copy(
                    overlayMode = AuraOverlayMode.ONBOARDING,
                    onboardingStep = step,
                )
            }
        }

        @JavascriptInterface
        fun syncOnboardingState(json: String) {
            if (!isTrustedNativePage()) return
            runOnUiThread {
                runCatching {
                    val obj = JSONObject(json)
                    val cur = nativeUiState.value
                    val ep = obj.optJSONObject("enabledPersonalities")
                    val nextPersonalities = cur.personalities.map { item ->
                        if (ep != null && ep.has(item.id)) item.copy(enabled = ep.optBoolean(item.id, true))
                        else item
                    }
                    nativeUiState.value = cur.copy(
                        signedIn = obj.optBoolean("signedIn", cur.signedIn),
                        email = obj.optString("email", cur.email),
                        displayName = obj.optString("displayName", cur.displayName),
                        auraUid = obj.optString("auraUid", cur.auraUid ?: "").ifBlank { null },
                        privacyAccepted = obj.optBoolean("privacyAccepted", cur.privacyAccepted),
                        profileName = obj.optString("bossName", cur.profileName),
                        profileAgeText = if (obj.has("age") && !obj.isNull("age")) obj.optInt("age").toString() else cur.profileAgeText,
                        profileAboutMe = obj.optString("aboutMe", cur.profileAboutMe),
                        profileRole = obj.optString("userRole", cur.profileRole),
                        shareProfileWithAi = obj.optBoolean("shareProfileWithAi", cur.shareProfileWithAi),
                        locationMode = obj.optString("locationMode", cur.locationMode),
                        activePersonalityId = obj.optString("personality", cur.activePersonalityId),
                        personalities = nextPersonalities,
                        zoyaMode = obj.optString("auraMode", cur.zoyaMode),
                        voiceName = obj.optString("voiceName", cur.voiceName),
                        language = obj.optString("language", cur.language),
                        wakeWordEnabled = obj.optBoolean("wakeWordEnabled", cur.wakeWordEnabled),
                        autoMemory = obj.optBoolean("autoMemory", cur.autoMemory),
                        proactiveMode = obj.optBoolean("proactiveMode", cur.proactiveMode),
                    )
                }
            }
        }

        @JavascriptInterface
        fun getPermissionStatus(): String =
            if (isTrustedNativePage()) permissionStatusJson() else "{}"

        @JavascriptInterface
        fun requestMicPermission() {
            if (!isTrustedNativePage()) return
            runOnUiThread { explicitMicLauncher.launch(Manifest.permission.RECORD_AUDIO) }
        }

        @JavascriptInterface
        fun requestLocationPermission() {
            if (!isTrustedNativePage()) return
            runOnUiThread { locationPermissionLauncher.launch(Manifest.permission.ACCESS_COARSE_LOCATION) }
        }

        @JavascriptInterface
        fun startFloatingOrb() {
            if (!isAssetOrigin()) return
            runOnUiThread {
                if (!overlayGranted()) {
                    openOverlaySettings()
                    return@runOnUiThread
                }
                prefs.edit().putBoolean("orb_enabled", true).apply()
                runCatching { startService(Intent(this@MainActivity, AuraOverlayService::class.java)) }
                notifyPermissionsChanged()
            }
        }

        @JavascriptInterface
        fun stopFloatingOrb() {
            if (!isAssetOrigin()) return
            runOnUiThread {
                prefs.edit().putBoolean("orb_enabled", false).apply()
                runCatching { stopService(Intent(this@MainActivity, AuraOverlayService::class.java)) }
                notifyPermissionsChanged()
            }
        }

        @JavascriptInterface
        fun setFloatingOrbState(state: String) {
            if (!isAssetOrigin()) return
            if (!AuraOverlayService.isRunning) return
            val clean = state.trim().lowercase().ifEmpty { "idle" }
            runCatching {
                startService(
                    Intent(this@MainActivity, AuraOverlayService::class.java).apply {
                        action = AuraOverlayService.ACTION_AURA_ORB_STATE
                        putExtra(AuraOverlayService.EXTRA_ORB_STATE, clean)
                    }
                )
            }
        }

        @JavascriptInterface
        fun requestNotificationPermission() {
            if (!isTrustedNativePage()) return
            runOnUiThread {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                } else {
                    openAppSettings()
                }
            }
        }

        @JavascriptInterface
        fun openOverlaySettings() {
            if (!isTrustedNativePage()) return
            runOnUiThread { openOverlaySettingsInternal() }
        }

        @JavascriptInterface
        fun openAccessibilitySettings() {
            if (!isTrustedNativePage()) return
            runOnUiThread {
                launchSettingsIntent(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            }
        }

        @JavascriptInterface
        fun openNotificationListenerSettings() {
            if (!isTrustedNativePage()) return
            runOnUiThread { openNotificationListenerSettingsInternal() }
        }

        @JavascriptInterface
        fun requestBatteryOptimization() {
            if (!isTrustedNativePage()) return
            runOnUiThread { openBatteryOptimizationSettingsWithPrompt() }
        }

        @JavascriptInterface
        fun openAppSettings() {
            if (!isTrustedNativePage()) return
            runOnUiThread {
                launchSettingsIntent(
                    Intent(
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:$packageName")
                    )
                )
            }
        }

        @JavascriptInterface
        fun speak(text: String) {
            speakWithLang(text, "hinglish")
        }

        @JavascriptInterface
        fun speakWithLang(text: String, langCode: String) {
            speakWithSession(text, langCode, "")
        }

        @JavascriptInterface
        fun speakWithSession(text: String, langCode: String, requestId: String) {
            if (!isAssetOrigin() || text.isBlank()) return
            val utteranceId = requestId.ifBlank {
                "aura_${System.currentTimeMillis()}_${System.nanoTime()}"
            }
            if (!prefs.getBoolean(IrisPrefs.SOUND_OUTPUT_ENABLED, true)) {
                callJsHook("onTtsDone", utteranceId)
                return
            }
            if (!ttsReady) {
                callJsHook("onTtsDone", utteranceId)
                return
            }
            runOnUiThread {
                requestVoiceAudioFocus()
                try {
                    val requested = resolveSpeechLocale(langCode)
                    val res = tts?.setLanguage(requested)
                    if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                        tts?.setLanguage(Locale("en", "IN"))
                        callJsHook("onVoiceStatus", "TTS FALLBACK · ${requested.toLanguageTag()} PACK MISSING")
                    }
                } catch (_: Exception) {
                }
                activeTtsUtteranceId = utteranceId
                val result = tts?.speak(text.take(1200), TextToSpeech.QUEUE_FLUSH, null, utteranceId)
                    ?: TextToSpeech.ERROR
                if (result != TextToSpeech.SUCCESS && activeTtsUtteranceId == utteranceId) {
                    activeTtsUtteranceId = null
                    abandonVoiceAudioFocus()
                    callJsHook("onTtsDone", utteranceId)
                }
            }
        }

        @JavascriptInterface
        fun stopSpeaking() {
            if (!isAssetOrigin()) return
            runOnUiThread {
                val stoppedId = activeTtsUtteranceId
                activeTtsUtteranceId = null
                tts?.stop()
                abandonVoiceAudioFocus()
                if (stoppedId != null) callJsHook("onTtsDone", stoppedId)
            }
        }

        @JavascriptInterface
        fun startListening() {
            startListeningWithLang("hinglish")
        }

        @JavascriptInterface
        fun startListeningWithLang(langCode: String) {
            startListeningWithSession(langCode, "")
        }

        @JavascriptInterface
        fun startListeningWithSession(langCode: String, sessionId: String) {
            if (!isAssetOrigin()) return
            runOnUiThread {
                // Stop previous capture/TTS before establishing ownership for this request.
                val priorTtsId = activeTtsUtteranceId
                activeTtsUtteranceId = null
                try { tts?.stop() } catch (_: Exception) {}
                abandonVoiceAudioFocus()
                if (priorTtsId != null) callJsHook("onTtsDone", priorTtsId)
                stopListeningInternal()
                activeVoiceSessionId = sessionId

                if (!micGranted()) {
                    callJsHook("onVoiceError", "Microphone permission needed", sessionId)
                    activeVoiceSessionId = ""
                    explicitMicLauncher.launch(Manifest.permission.RECORD_AUDIO)
                    return@runOnUiThread
                }
                if (!SpeechRecognizer.isRecognitionAvailable(this@MainActivity)) {
                    callJsHook("onVoiceError", "SpeechRecognizer unavailable on device", sessionId)
                    activeVoiceSessionId = ""
                    return@runOnUiThread
                }
                requestVoiceAudioFocus()
                try {
                    val locale = resolveSpeechLocale(langCode)
                    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                        putExtra(
                            RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                            RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
                        )
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale.toLanguageTag())
                        putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                    }
                    val recognizer = SpeechRecognizer.createSpeechRecognizer(this@MainActivity)
                    speechRecognizer = recognizer
                    recognizer.setRecognitionListener(object : RecognitionListener {
                        override fun onReadyForSpeech(params: Bundle?) {
                            if (activeVoiceSessionId != sessionId) return
                            callJsHook("onVoiceStatus", "LISTENING · SPEAK NOW", sessionId)
                        }

                        override fun onBeginningOfSpeech() {}
                        override fun onRmsChanged(rmsdB: Float) {
                            if (activeVoiceSessionId != sessionId) return
                            val norm = ((rmsdB + 2f) / 12f).coerceIn(0f, 1f)
                            callJsHook("onVoiceLevel", norm.toString(), sessionId)
                        }
                        override fun onBufferReceived(buffer: ByteArray?) {}
                        override fun onEndOfSpeech() {}

                        override fun onError(error: Int) {
                            if (activeVoiceSessionId != sessionId) return
                            stopListeningInternal()
                            val reason = when (error) {
                                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Microphone permission denied"
                                SpeechRecognizer.ERROR_NO_MATCH -> "No speech detected — tap orb or type"
                                SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "No speech heard"
                                SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "Mic busy — tap again"
                                SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
                                    "Speech network error — type or retry"
                                else -> "Voice error $error"
                            }
                            callJsHook("onVoiceError", reason, sessionId)
                        }

                        override fun onResults(results: Bundle?) {
                            if (activeVoiceSessionId != sessionId) return
                            val matches = results?.getStringArrayList(
                                SpeechRecognizer.RESULTS_RECOGNITION
                            )
                            val text = matches?.firstOrNull().orEmpty().trim()
                            stopListeningInternal()
                            if (text.isNotBlank()) {
                                callJsHook("onVoiceResult", text, sessionId)
                            } else {
                                callJsHook("onVoiceError", "No speech heard", sessionId)
                            }
                        }

                        override fun onPartialResults(partialResults: Bundle?) {
                            if (activeVoiceSessionId != sessionId) return
                            val matches = partialResults?.getStringArrayList(
                                SpeechRecognizer.RESULTS_RECOGNITION
                            )
                            val text = matches?.firstOrNull().orEmpty()
                            if (text.isNotBlank()) callJsHook("onVoiceStatus", "YOU: $text", sessionId)
                        }

                        override fun onEvent(eventType: Int, params: Bundle?) {}
                    })
                    recognizer.startListening(intent)
                } catch (_: Exception) {
                    if (activeVoiceSessionId == sessionId) {
                        stopListeningInternal()
                        callJsHook("onVoiceError", "SpeechRecognizer unavailable", sessionId)
                    }
                }
            }
        }

        @JavascriptInterface
        fun stopListening() {
            if (!isAssetOrigin()) return
            runOnUiThread { stopListeningInternal() }
        }

        @JavascriptInterface
        fun call_intercept_listen(announce: Boolean, auto_answer: Boolean): String =
            if (isTrustedNativePage()) irisModules.callListen(announce, auto_answer) else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun call_intercept_stop(): String =
            if (isTrustedNativePage()) irisModules.stopCallListen() else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun call_summary(): String =
            if (isTrustedNativePage()) irisModules.callSummaries() else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun clear_iris_session(): String =
            if (isTrustedNativePage()) irisModules.clearSession() else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun notification_read_stream(filter_apps_json: String, read_aloud: Boolean): String =
            if (isTrustedNativePage()) irisModules.notificationReadStream(filter_apps_json, read_aloud) else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun notification_stream_stop(): String =
            if (isTrustedNativePage()) irisModules.stopNotificationReadStream() else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun notification_snapshot(filter_apps_json: String): String =
            if (isTrustedNativePage()) irisModules.notificationSnapshot(filter_apps_json) else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun notification_reply(notification_key: String, text: String): String =
            if (isTrustedNativePage()) irisModules.notificationReply(notification_key, text) else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun tts_speak(text: String, interrupt: Boolean): String =
            if (isTrustedNativePage()) irisModules.speak(text, interrupt) else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun set_iris_sound_enabled(enabled: Boolean): String =
            if (isTrustedNativePage()) irisModules.setSoundOutputEnabled(enabled) else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun audio_start_stream(sample_rate: Int, channels: Int, format: String): String =
            if (isTrustedNativePage()) irisModules.startPcmStream(sample_rate, channels, format) else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun audio_stop_stream(): String =
            if (isTrustedNativePage()) irisModules.stopPcmStream() else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun audio_play_pcm(buffer: String, volume: Float): String =
            if (isTrustedNativePage()) irisModules.playPcm(buffer, volume) else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun audio_route(route: String): String =
            if (isTrustedNativePage()) irisModules.routeAudio(route) else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun whatsapp_compose(contact: String, message: String, send_immediately: Boolean): String =
            if (isTrustedNativePage()) irisModules.whatsappCompose(contact, message, send_immediately) else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun overlay_bubble_show(visible: Boolean, position: String): String =
            if (isTrustedNativePage()) irisModules.showOverlay(visible, position) else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun autostart_on_boot(enabled: Boolean): String =
            if (isTrustedNativePage()) irisModules.setAutoStart(enabled) else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun oem_battery_exempt_request(oem: String): String =
            if (isTrustedNativePage()) irisModules.requestOemBatteryExemption(oem) else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun screen_capture_start(fps: Int, purpose: String): String =
            if (isTrustedNativePage()) irisModules.startScreenCapture(fps, purpose) else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun screen_capture_stop(): String =
            if (isTrustedNativePage()) irisModules.stopScreenCapture() else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun device_call(action: String, target: String): String =
            if (isTrustedNativePage()) irisModules.deviceCall(action, target) else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun device_alarms(action: String, options_json: String): String =
            if (isTrustedNativePage()) irisModules.deviceAlarms(action, options_json) else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun device_media_open(kind: String, query: String): String =
            if (isTrustedNativePage()) irisModules.deviceMediaOpen(kind, query) else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun device_location_weather(action: String, destination: String, location_mode: String): String =
            if (isTrustedNativePage()) irisModules.deviceLocationWeather(action, destination, location_mode) else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun app_install_intent(apk_ref: String): String {
            if (!isTrustedNativePage()) return moduleResult(false, "untrusted_origin")
            val uri = apk_ref.trim().takeIf { it.isNotEmpty() }?.let { runCatching { Uri.parse(it) }.getOrNull() }
            if (uri != null && uri.scheme != "content") return moduleResult(false, "invalid_apk_reference", JSONObject().put("error", "Select an APK from Android's document picker."))
            return irisModules.requestApkInstall()
        }

        @JavascriptInterface
        fun rea_ghidra_bridge(binary: String, action: String): String =
            if (isTrustedNativePage()) irisModules.unsupportedDesktopTool("ghidra", "$action:$binary") else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun rea_hopper_bridge(binary: String, script: String): String =
            if (isTrustedNativePage()) irisModules.unsupportedDesktopTool("hopper", "$binary:$script") else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun rea_mitmproxy_capture(target: String, duration_s: Int, filters: String): String =
            if (isTrustedNativePage()) irisModules.unsupportedDesktopTool("mitmproxy", "$target:$duration_s:$filters") else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun rea_lldb_tracer(process: String, breakpoints: String, duration_s: Int): String =
            if (isTrustedNativePage()) irisModules.unsupportedDesktopTool("lldb", "$process:$breakpoints:$duration_s") else moduleResult(false, "untrusted_origin")

        @JavascriptInterface
        fun rea_manifest_analyze(apk_path: String, mode: String): String =
            if (isTrustedNativePage()) irisModules.analyzeManifest(mode) else moduleResult(false, "untrusted_origin")
    }
}
