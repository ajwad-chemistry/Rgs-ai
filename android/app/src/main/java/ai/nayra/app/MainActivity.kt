// NAYRA AI — Android WebView shell (v2)
// Fixes the black-screen / silent-voice / invisible-settings complaints:
//  * always-visible SETTINGS button + first-run connection dialog
//  * explicit microphone permission button
//  * native SpeechRecognizer + TextToSpeech bridges (WebView lacks both)
//  * backend-ready flag injected into the page so the UI can warn the user

package ai.nayra.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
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
        private const val KEY_SETUP_SHOWN = "setup_shown"
    }

    private lateinit var webView: WebView
    private lateinit var prefs: SharedPreferences
    private lateinit var assetLoader: WebViewAssetLoader
    private var pendingPermissionRequest: PermissionRequest? = null
    private var currentAppUrl: String = ""
    private var currentApiBase: String = ""
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var speechRecognizer: SpeechRecognizer? = null

    private val micPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            val req = pendingPermissionRequest
            pendingPermissionRequest = null
            if (granted && req != null) req.grant(req.resources) else req?.deny()
        }

    private val explicitMicLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            Toast.makeText(
                this,
                if (granted) "🎤 Mic permission granted" else "🎤 Mic permission denied",
                Toast.LENGTH_SHORT
            ).show()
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

        tts = TextToSpeech(this) { status ->
            ttsReady = status == TextToSpeech.SUCCESS
            if (ttsReady) {
                tts?.language = Locale.getDefault()
                tts?.setSpeechRate(1.02f)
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
        root.addView(webView)

        // Clearly visible, labelled settings button (the old ⚙ was almost invisible).
        val settingsButton = TextView(this).apply {
            text = "⚙ SETTINGS"
            textSize = 11f
            setTextColor(Color.WHITE)
            contentDescription = "NAYRA connection and microphone settings"
            background = GradientDrawable().apply {
                setColor(Color.argb(235, 70, 10, 10))
                cornerRadius = 24f
                setStroke(1, Color.argb(210, 255, 110, 90))
            }
            setPadding(20, 10, 20, 10)
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP or Gravity.END
            ).apply {
                topMargin = 36
                marginEnd = 12
            }
            setOnClickListener { showSettingsDialog() }
        }
        root.addView(settingsButton)
        setContentView(root)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = true
            cacheMode = WebSettings.LOAD_DEFAULT
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            userAgentString = "$userAgentString NAYRAAndroid/2.0"
        }
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
        webView.addJavascriptInterface(NativeBridge(), "NAYRA_NATIVE")

        webView.webViewClient = object : WebViewClient() {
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
                    val granted = ContextCompat.checkSelfPermission(
                        this@MainActivity, Manifest.permission.RECORD_AUDIO
                    ) == PackageManager.PERMISSION_GRANTED
                    if (granted) {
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
        }

        loadCurrentTarget()

        // First run: do NOT drop the user onto a silent black screen.
        if (!prefs.getBoolean(KEY_SETUP_SHOWN, false) &&
            currentAppUrl.isEmpty() && currentApiBase.isEmpty()
        ) {
            prefs.edit().putBoolean(KEY_SETUP_SHOWN, true).apply()
            webView.postDelayed({ showSettingsDialog() }, 900)
        }
    }

    private fun loadCurrentTarget() {
        if (isValidHttpsUrl(currentAppUrl)) {
            webView.loadUrl(currentAppUrl)
        } else {
            webView.loadUrl(LOCAL_URL)
        }
    }

    private fun configResponse(): WebResourceResponse {
        val safeBase = JSONObject.quote(currentApiBase)
        val backendReady = currentApiBase.isNotEmpty() || isValidHttpsUrl(currentAppUrl)
        val setupMessage = if (backendReady) "" else
            "Backend connect nahi hai. Settings mein HTTPS URL daalein."
        val script = """
            window.NAYRA_API_BASE = $safeBase;
            window.NAYRA_WS_BASE = $safeBase;
            window.NAYRA_BACKEND_READY = $backendReady;
            window.NAYRA_SETUP_MESSAGE = ${JSONObject.quote(setupMessage)};
            // AURA AI branding (additive; all NAYRA_* bridge globals preserved).
            window.AURA_BRAND = {
              name: "AURA AI",
              previousName: "NAYRA AI",
              tagline: "Now Aura in Your Pocket.",
              assistant: "Zoya",
              creatorOwner: "Abdurrehman Sir"
            };
            // Phase 8: shared Zoya voice contract (additive).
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
              if (url.indexOf('/api/') !== 0 && url.indexOf('/ws/') !== 0) return url;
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

    private fun isAssetOrigin(): Boolean =
        webView.url?.startsWith("https://$ASSET_HOST") == true

    private fun callJsHook(method: String, arg: String) {
        val safe = JSONObject.quote(arg)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.NAYRA_NATIVE_HOOKS && window.NAYRA_NATIVE_HOOKS.$method && window.NAYRA_NATIVE_HOOKS.$method($safe)",
                null
            )
        }
    }

    private fun stopListeningInternal() {
        try {
            speechRecognizer?.cancel()
            speechRecognizer?.destroy()
        } catch (_: Exception) {
        }
        speechRecognizer = null
    }

    private fun handleNavigation(uri: Uri): Boolean {
        val scheme = uri.scheme?.lowercase() ?: ""
        if (scheme == "https" && (uri.host == ASSET_HOST || isConfiguredHost(uri.host))) {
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
        // Block cleartext HTTP and non-web schemes (tel:, whatsapp:, intent:, file:).
        return true
    }

    private fun isConfiguredHost(host: String?): Boolean {
        if (host.isNullOrEmpty() || currentAppUrl.isEmpty()) return false
        return runCatching { Uri.parse(currentAppUrl).host }.getOrNull() == host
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

    private fun showSettingsDialog() {
        val appInput = EditText(this).apply {
            inputType = InputType.TYPE_TEXT_VARIATION_URI
            setText(currentAppUrl)
            hint = "https://your-nayra-host.example"
        }
        val apiInput = EditText(this).apply {
            inputType = InputType.TYPE_TEXT_VARIATION_URI
            setText(currentApiBase)
            hint = "https://your-api-host.example (optional)"
        }

        val permissionText = TextView(this).apply {
            text = if (micGranted()) "🎤 Mic: granted" else "🎤 Mic: NOT granted — tap below"
            setTextColor(
                if (micGranted()) Color.argb(220, 130, 255, 170)
                else Color.argb(240, 255, 150, 130)
            )
            setPadding(0, 8, 0, 8)
        }
        val grantButton = Button(this).apply {
            text = "Grant microphone permission"
            setOnClickListener { explicitMicLauncher.launch(Manifest.permission.RECORD_AUDIO) }
        }

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 20, 48, 8)
            addView(TextView(this@MainActivity).apply {
                text = "AI ka jawab tabhi aayega jab HTTPS backend URL set hoga. " +
                    "Bundled app mic + awaaz test offline bhi karta hai."
                setPadding(0, 0, 0, 14)
            })
            addView(TextView(this@MainActivity).apply {
                text = "Page URL (empty = bundled offline app)"
            })
            addView(
                appInput,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
            )
            addView(TextView(this@MainActivity).apply {
                text = "API base URL (for the bundled app)"
                setPadding(0, 18, 0, 0)
            })
            addView(
                apiInput,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
            )
            addView(permissionText)
            addView(grantButton)
        }

        AlertDialog.Builder(this)
            .setTitle("NAYRA connection / mic")
            .setView(container)
            .setPositiveButton("Save") { _, _ ->
                val app = appInput.text.toString().trim()
                if (app.isNotEmpty() && !isValidHttpsUrl(app)) {
                    Toast.makeText(this, "Page URL must be HTTPS", Toast.LENGTH_SHORT).show()
                    return@setPositiveButton
                }
                val rawApi = apiInput.text.toString().trim()
                val api = normalizeBase(rawApi)
                if (rawApi.isNotEmpty() && api.isEmpty()) {
                    Toast.makeText(this, "API base must be HTTPS", Toast.LENGTH_SHORT).show()
                    return@setPositiveButton
                }
                currentAppUrl = app
                currentApiBase = api
                prefs.edit()
                    .putString(KEY_APP_URL, app)
                    .putString(KEY_API_BASE, api)
                    .putBoolean(KEY_SETUP_SHOWN, true)
                    .apply()
                loadCurrentTarget()
            }
            .setNeutralButton("Offline bundle") { _, _ ->
                currentAppUrl = ""
                currentApiBase = ""
                prefs.edit()
                    .putString(KEY_APP_URL, "")
                    .putString(KEY_API_BASE, "")
                    .putBoolean(KEY_SETUP_SHOWN, true)
                    .apply()
                loadCurrentTarget()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    @Suppress("DEPRECATION")
    @Deprecated("Deprecated in API 33")
    override fun onBackPressed() {
        if (webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }

    override fun onDestroy() {
        pendingPermissionRequest?.deny()
        pendingPermissionRequest = null
        stopListeningInternal()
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

    /** Exposed only to the bundled app origin; gives WebView a real mic + voice. */
    inner class NativeBridge {
        @JavascriptInterface
        fun openSettings() {
            runOnUiThread { showSettingsDialog() }
        }

        @JavascriptInterface
        fun speak(text: String) {
            if (!isAssetOrigin() || text.isBlank() || !ttsReady) return
            runOnUiThread {
                tts?.speak(text.take(750), TextToSpeech.QUEUE_FLUSH, null, "nayra")
            }
        }

        @JavascriptInterface
        fun stopSpeaking() {
            if (!isAssetOrigin()) return
            runOnUiThread { tts?.stop() }
        }

        @JavascriptInterface
        fun startListening() {
            if (!isAssetOrigin()) return
            runOnUiThread {
                if (!micGranted()) {
                    callJsHook("onVoiceError", "Mic permission needed")
                    explicitMicLauncher.launch(Manifest.permission.RECORD_AUDIO)
                    return@runOnUiThread
                }
                stopListeningInternal()
                try {
                    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                        putExtra(
                            RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                            RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
                        )
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault())
                        putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                    }
                    speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this@MainActivity)
                        .apply {
                            setRecognitionListener(object : RecognitionListener {
                                override fun onReadyForSpeech(params: Bundle?) {
                                    callJsHook("onVoiceStatus", "LISTENING · SPEAK NOW")
                                }
                                override fun onBeginningOfSpeech() {}
                                override fun onRmsChanged(rmsdB: Float) {}
                                override fun onBufferReceived(buffer: ByteArray?) {}
                                override fun onEndOfSpeech() {}
                                override fun onError(error: Int) {
                                    callJsHook("onVoiceError", "Voice error $error")
                                }
                                override fun onResults(results: Bundle?) {
                                    val matches = results?.getStringArrayList(
                                        SpeechRecognizer.RESULTS_RECOGNITION
                                    )
                                    val text = matches?.firstOrNull().orEmpty()
                                    if (text.isNotBlank()) callJsHook("onVoiceResult", text)
                                    else callJsHook("onVoiceError", "No speech heard")
                                }
                                override fun onPartialResults(partialResults: Bundle?) {
                                    val matches = partialResults?.getStringArrayList(
                                        SpeechRecognizer.RESULTS_RECOGNITION
                                    )
                                    val text = matches?.firstOrNull().orEmpty()
                                    if (text.isNotBlank()) callJsHook("onVoiceStatus", "YOU: $text")
                                }
                                override fun onEvent(eventType: Int, params: Bundle?) {}
                            })
                            startListening(intent)
                        }
                } catch (e: Exception) {
                    callJsHook("onVoiceError", "SpeechRecognizer unavailable")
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
