// NAYRA AI — Android WebView shell
// Serves the bundled PWA over a secure AssetLoader origin, keeps mic permission
// handling, and lets the operator point the app at a hosted backend/HTTPS app.

package ai.nayra.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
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
    private var currentAppUrl: String = ""
    private var currentApiBase: String = ""

    private val micPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            val req = pendingPermissionRequest
            pendingPermissionRequest = null
            if (granted && req != null) req.grant(req.resources) else req?.deny()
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

        // Small, unobtrusive settings affordance (the app has no action bar).
        val settingsButton = TextView(this).apply {
            text = "⚙"
            textSize = 22f
            setTextColor(Color.argb(150, 255, 255, 255))
            contentDescription = "NAYRA connection settings"
            setPadding(18, 10, 18, 10)
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP or Gravity.END
            ).apply {
                topMargin = 28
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
            userAgentString = "$userAgentString NAYRAAndroid/1.0"
        }
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                val url = request.url
                // Generated at runtime so the bundled UI can call a remote API
                // without shipping a hard-coded host inside the APK assets.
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
        val script = """
            window.NAYRA_API_BASE = $safeBase;
            window.NAYRA_WS_BASE = $safeBase;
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
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 24, 48, 8)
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
        }

        AlertDialog.Builder(this)
            .setTitle("NAYRA connection")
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
                    .apply()
                loadCurrentTarget()
            }
            .setNeutralButton("Offline bundle") { _, _ ->
                currentAppUrl = ""
                currentApiBase = ""
                prefs.edit()
                    .putString(KEY_APP_URL, "")
                    .putString(KEY_API_BASE, "")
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
        webView.destroy()
        super.onDestroy()
    }
}
