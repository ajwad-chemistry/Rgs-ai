package com.jarvis.assistant.aura

/**
 * Super Admin Panel & Named Firestore Contract for AURA AI (native engine parity).
 *
 * Shared Firebase Project: imagined-vertex-m9brs
 * Named Firestore DB: ai-studio-auraaisuperadmin-d275b47a-65f1-4866-b9a9-88b3fa7c6303
 * Never bind "(default)" Firestore database.
 */
object AuraSuperAdminContract {
    const val FIREBASE_PROJECT_ID = "imagined-vertex-m9brs"
    const val FIRESTORE_DATABASE_ID =
        "ai-studio-auraaisuperadmin-d275b47a-65f1-4866-b9a9-88b3fa7c6303"

    const val COLLECTION_USERS = "users"
    const val SUBCOLLECTION_MESSAGES = "messages"
    const val COLLECTION_ANNOUNCEMENTS = "announcements"

    const val FREE_PRODUCT_POLICY = true
    const val REQUIRE_EMAIL_VERIFIED = true

    val ALLOWED_USER_CREATE_FIELDS = setOf(
        "uid",
        "email",
        "displayName",
        "photoURL",
        "status",
        "aiUsageCount",
        "toolExecutionCount",
        "createdAt",
        "lastLoginAt",
        "lastActivityAt",
        "updatedAt"
    )

    val ALLOWED_USER_UPDATE_FIELDS = setOf(
        "displayName",
        "photoURL",
        "lastLoginAt",
        "lastActivityAt",
        "updatedAt"
    )

    val ALLOWED_MESSAGE_READ_FIELDS = setOf(
        "deliveryStatus",
        "readAt"
    )

    data class ModerationDecision(
        val status: String,
        val blocked: Boolean,
        val reason: String?,
        val suspendExpiresAtMs: Long?
    )

    fun evaluateModeration(
        status: String?,
        banReason: String?,
        suspendReason: String?,
        suspendExpiresAtMs: Long?,
        nowMs: Long = System.currentTimeMillis()
    ): ModerationDecision {
        return when (status?.lowercase()) {
            "banned" -> ModerationDecision(
                status = "banned",
                blocked = true,
                reason = banReason ?: "Account permanently banned by Super Admin.",
                suspendExpiresAtMs = null
            )
            "suspended" -> {
                val activeSuspend = suspendExpiresAtMs == null || suspendExpiresAtMs > nowMs
                ModerationDecision(
                    status = if (activeSuspend) "suspended" else "active",
                    blocked = activeSuspend,
                    reason = if (activeSuspend) (suspendReason ?: "Account temporarily suspended.") else null,
                    suspendExpiresAtMs = suspendExpiresAtMs
                )
            }
            else -> ModerationDecision(
                status = "active",
                blocked = false,
                reason = null,
                suspendExpiresAtMs = null
            )
        }
    }
}
