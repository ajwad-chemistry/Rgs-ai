// AURA AI — Android WebView Shell (v3)
// Embedded-backend ready, full OAuth popup support, real TTS completion callbacks,
// locale-aware SpeechRecognizer, and complete Android Permissions Hub.

package ai.nayra.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Dialog
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.graphics.Color
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Message
import android.os.PowerManager
import android.provider.Settings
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
import org.json.JSONObject
import java.io.ByteArrayInputStream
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
    private var currentAppUrl: String = ""
    private var currentApiBase: String = ""
    private val authRedirectManager = AuthRedirectManager()
    @Volatile
    private var currentPageIsAssetOrigin: Boolean = false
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

        webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                ayeshaActivationLocked = false
                currentPageIsAssetOrigin = url?.startsWith("https://$ASSET_HOST") == true
                super.onPageStarted(view, url, favicon)
            }

            override fun onPageFinished(view: WebView, url: String?) {
                currentPageIsAssetOrigin = url?.startsWith("https://$ASSET_HOST") == true
                super.onPageFinished(view, url)
                flushPendingAuthCallback()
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
                    if (!wantsAudio) {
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
        refreshNativePermissionSnapshot()
        notifyPermissionsChanged()
        captureAuthCallbackFromIntent(intent)
        flushPendingAuthCallback()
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
        stopListeningInternal()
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
            currentPageIsAssetOrigin = currentAppUrl.startsWith("https://$ASSET_HOST")
            webView.loadUrl(currentAppUrl)
        } else {
            currentPageIsAssetOrigin = true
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
                host == ASSET_HOST ||
                    isConfiguredHost(host) ||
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

    private fun isConfiguredHost(host: String?): Boolean {
        if (host.isNullOrEmpty() || currentAppUrl.isEmpty()) return false
        return runCatching { Uri.parse(currentAppUrl).host?.lowercase() }.getOrNull() == host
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
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                launchSettingsIntent(
                    Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")),
                    Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS
                )
            }
        }

        override fun onRequestLocationPermission() {
            locationPermissionLauncher.launch(Manifest.permission.ACCESS_COARSE_LOCATION)
        }

        override fun onRefreshPermissions() {
            refreshNativePermissionSnapshot()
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

    /** Exposed to the bundled app origin for voice, TTS, and Android permissions. */
    inner class NativeBridge {
        @JavascriptInterface
        fun setAyeshaActivationLocked(locked: Boolean) {
            if (!isAssetOrigin()) return
            ayeshaActivationLocked = locked
        }

        @JavascriptInterface
        fun openSettings() {
            runOnUiThread { showSettingsDialog() }
        }

        @JavascriptInterface
        fun startBrowserSignIn(authUrl: String) {
            if (!isAssetOrigin() || !AuthRedirectManager.isValidHttpsUrl(authUrl)) return
            runOnUiThread {
                val launched = authRedirectManager.launchBrowserSignIn(this@MainActivity, authUrl)
                if (!launched) {
                    callJsHook("onNativeAuthCallback", "auraai://auth-callback?error=browser_unavailable")
                }
            }
        }

        @JavascriptInterface
        fun openNativeOnboarding(stepName: String = "GOOGLE_LOGIN") {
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
        fun getPermissionStatus(): String = permissionStatusJson()

        @JavascriptInterface
        fun requestMicPermission() {
            runOnUiThread { explicitMicLauncher.launch(Manifest.permission.RECORD_AUDIO) }
        }

        @JavascriptInterface
        fun requestLocationPermission() {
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
            runOnUiThread {
                val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:$packageName")
                    )
                } else {
                    Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))
                }
                launchSettingsIntent(intent, Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
            }
        }

        @JavascriptInterface
        fun openAccessibilitySettings() {
            runOnUiThread {
                launchSettingsIntent(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            }
        }

        @JavascriptInterface
        fun openNotificationListenerSettings() {
            runOnUiThread {
                val action = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
                    Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS
                } else {
                    "android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS"
                }
                launchSettingsIntent(Intent(action), Settings.ACTION_SETTINGS)
            }
        }

        @JavascriptInterface
        fun requestBatteryOptimization() {
            runOnUiThread {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    launchSettingsIntent(
                        Intent(
                            Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                            Uri.parse("package:$packageName")
                        ),
                        Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS
                    )
                } else {
                    openAppSettings()
                }
            }
        }

        @JavascriptInterface
        fun openAppSettings() {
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
    }
}
