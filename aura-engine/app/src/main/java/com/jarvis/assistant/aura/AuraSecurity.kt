package com.jarvis.assistant.aura

import org.json.JSONObject

/**
 * Phase 12: native-side security policy mirror.
 * Roles must come from a verified backend response, never from a username,
 * prompt, memory, screen text or any client-supplied claim.
 */
object AuraSecurity {

    private val CONSEQUENTIAL = listOf(
        Regex("(?i)financial|payment|pay\\b|refund|transfer|invoice"),
        Regex("(?i)permanent(ly)?\\s+delet|purge|wipe"),
        Regex("(?i)send.*(message|email|whatsapp|sms)|call|post"),
        Regex("(?i)account|credential|password|role|admin|subscription")
    )

    @JvmStatic
    fun resolveRole(serverRole: String?): String = when (serverRole?.lowercase()) {
        "owner", "super_admin" -> "owner"
        "admin", "staff" -> "admin"
        else -> "user"
    }

    @JvmStatic
    fun requireAdmin(serverRole: String?): Boolean = resolveRole(serverRole) in setOf("admin", "owner")

    @JvmStatic
    fun isConsequential(action: String): Boolean = CONSEQUENTIAL.any { it.containsMatchIn(action) }

    @JvmStatic
    fun requireConfirmation(action: String, confirmed: Boolean): Pair<Boolean, String> =
        if (!isConsequential(action)) Pair(true, "No confirmation required.")
        else if (confirmed) Pair(true, "Explicit confirmation provided.")
        else Pair(false, "Explicit confirmation is required for this consequential action.")

    @JvmStatic
    fun redact(text: String): String = text
        .replace(Regex("(?i)\\b(?:sk|pk|api)[-_][A-Za-z0-9]{12,}\\b"), "[REDACTED_KEY]")
        .replace(Regex("(?i)\\bBearer\\s+[A-Za-z0-9._-]{8,}"), "Bearer [REDACTED]")
        .replace(Regex("(?i)\\b(?:password|otp|pin|cvv|secret)\\s*[:=]\\s*\\S+"), "$1: [REDACTED]")

    @JvmStatic
    fun validateExternalUrl(raw: String): Pair<Boolean, String> {
        val url = runCatching { java.net.URI(raw) }.getOrNull() ?: return Pair(false, "Invalid URL.")
        if (!url.scheme.equals("https", ignoreCase = true)) return Pair(false, "Only HTTPS URLs are allowed.")
        val host = url.host?.lowercase() ?: return Pair(false, "Missing host.")
        if (host == "localhost" || host.endsWith(".localhost") || host == "127.0.0.1" || host == "0.0.0.0" || host == "::1") {
            return Pair(false, "Loopback hosts are not allowed for external calls.")
        }
        return Pair(true, "HTTPS external URL accepted.")
    }

    @JvmStatic
    fun policy(): JSONObject = JSONObject()
        .put("rbac", "server-side verified only")
        .put("neverTrustUsername", true)
        .put("confirmationRequired", true)
        .put("network", "https-only")
        .put("deviceVerified", false)
}
