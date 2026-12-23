package com.jarvis.assistant.aura

import org.json.JSONObject

/**
 * Phase 10: proactive intelligence consent guard for the preserved engine.
 * Silence never grants anything; private data needs an explicit grant.
 */
object AuraProactive {

    data class Consent(
        val reminders: Boolean = false,
        val suggestions: Boolean = false,
        val privateDataAccess: Boolean = false,
        val grantedAt: Long = 0L,
        val expiresAt: Long = 0L,
        val source: String = "none"
    )

    @JvmStatic
    fun empty(): Consent = Consent()

    @JvmStatic
    fun grant(reminders: Boolean, suggestions: Boolean, privateDataAccess: Boolean, now: Long): Consent = Consent(
        reminders = reminders,
        suggestions = suggestions,
        privateDataAccess = privateDataAccess,
        grantedAt = now,
        expiresAt = now + 30L * 24L * 60L * 60L * 1000L,
        source = "explicit"
    )

    @JvmStatic
    fun active(consent: Consent, now: Long): Boolean =
        consent.source == "explicit" && consent.grantedAt > 0L && consent.expiresAt > now &&
            (consent.reminders || consent.suggestions || consent.privateDataAccess)

    /** An event source other than "explicit" can never unlock private data. */
    @JvmStatic
    fun canAccessPrivateData(consent: Consent, now: Long, eventSource: String): Boolean =
        eventSource == "explicit" && active(consent, now) && consent.privateDataAccess

    @JvmStatic
    fun silenceIsNotConsent(): Boolean = false

    @JvmStatic
    fun policy(): JSONObject = JSONObject()
        .put("optional", true)
        .put("consentBased", true)
        .put("silenceGrantsNothing", true)
        .put("privateDataRequiresExplicitGrant", true)
        .put("deviceVerified", false)
}
