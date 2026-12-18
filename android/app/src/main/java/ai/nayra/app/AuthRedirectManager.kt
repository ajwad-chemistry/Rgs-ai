package ai.nayra.app

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle

/**
 * Encapsulates external browser / Chrome Custom Tabs sign-in launch and
 * `auraai://auth-callback` deep-link capture & replay for MainActivity.
 */
internal class AuthRedirectManager {
    companion object {
        const val AUTH_CALLBACK_SCHEME = "auraai"
        const val AUTH_CALLBACK_HOST = "auth-callback"

        fun isAuthCallbackUri(uri: Uri?): Boolean {
            if (uri == null) return false
            return uri.scheme?.lowercase() == AUTH_CALLBACK_SCHEME &&
                uri.host?.lowercase() == AUTH_CALLBACK_HOST
        }

        fun isValidHttpsUrl(raw: String?): Boolean {
            val trimmed = raw?.trim().orEmpty()
            return trimmed.startsWith("https://", ignoreCase = true) && trimmed.length > 10
        }
    }

    private var pendingAuthCallbackUrl: String? = null

    fun captureFromIntent(incoming: Intent?): Boolean {
        val data = incoming?.data ?: return false
        if (!isAuthCallbackUri(data)) return false
        pendingAuthCallbackUrl = data.toString()
        incoming.data = null
        return true
    }

    fun setPending(url: String) {
        pendingAuthCallbackUrl = url
    }

    fun consumePending(): String? {
        val url = pendingAuthCallbackUrl ?: return null
        pendingAuthCallbackUrl = null
        return url
    }

    fun launchBrowserSignIn(context: Context, authUrl: String): Boolean {
        if (!isValidHttpsUrl(authUrl)) return false
        val uri = Uri.parse(authUrl)
        val browserIntent = Intent(Intent.ACTION_VIEW, uri).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            putExtras(
                Bundle().apply {
                    putBinder("android.support.customtabs.extra.SESSION", null)
                    putInt("android.support.customtabs.extra.TOOLBAR_COLOR", Color.parseColor("#FCEBEC"))
                    putInt("android.support.customtabs.extra.TITLE_VISIBILITY", 1)
                }
            )
        }
        return runCatching {
            context.startActivity(browserIntent)
            true
        }.getOrDefault(false)
    }
}
