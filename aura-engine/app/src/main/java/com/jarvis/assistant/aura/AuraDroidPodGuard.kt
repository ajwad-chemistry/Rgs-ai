package com.jarvis.assistant.aura

import org.json.JSONObject

/**
 * Phase 16 / DroidPod D1-D3: native parity for AURA's contract-only
 * DroidPod extraction. No phone runtime, Tailscale node or APK code is
 * bundled here; this object only carries the useful guard contract.
 *
 * Source: github.com/HyunSeob/droidpod @ 2b5f767 (v0.8.1, MIT).
 * All screen and notification text remains untrusted external data.
 */
object AuraDroidPodGuard {

    private val EXACT_PROTECTED = setOf(
        "ai.nayra.app",
        "cmb.pb",
        "cn.com.cmbc.newmbank",
        "cn.com.spdb.mobilebank.per",
        "com.agilebits.onepassword",
        "com.android.bankabc",
        "com.authy.authy",
        "com.azure.authenticator",
        "com.bankcomm.Bankcomm",
        "com.beemdevelopment.aegis",
        "com.binance.dev",
        "com.bitwarden.authenticator",
        "com.cebbank.mobile.cemb",
        "com.chinamworld.bocmbci",
        "com.chinamworld.main",
        "com.chinatelecom.bestpayclient",
        "com.cib.cibmb",
        "com.citi.citimobile",
        "com.cmbchina.ccd.pluto.cmbActivity",
        "com.coinbase.android",
        "com.dashlane",
        "com.duosecurity.duomobile",
        "com.eg.android.AlipayGphone",
        "com.google.android.apps.authenticator2",
        "com.google.android.apps.walletnfcrel",
        "com.huawei.wallet",
        "com.icbc",
        "com.infonow.bofa",
        "com.jarvis.assistant",
        "com.jd.jrapp",
        "com.kakaobank.channel",
        "com.kakaopay.app",
        "com.kbankwith.smartbank",
        "com.lastpass.lpandroid",
        "com.okta.android.auth",
        "com.onepassword.android",
        "com.paypal.android.p2pmobile",
        "com.pingan.paces.ccms",
        "com.revolut.revolut",
        "com.samsung.android.spay",
        "com.squareup.cash",
        "com.transferwise.android",
        "com.twofasapp",
        "com.unionpay",
        "com.venmo",
        "com.wallet.crypto.trustapp",
        "com.wf.wellsfargomobile",
        "com.x8bit.bitwarden",
        "com.yitong.mbank.psbc",
        "com.yubico.yubioath",
        "io.metamask",
        "me.hyunseob.droidpod",
        "org.fedorahosted.freeotp",
        "proton.android.pass",
        "viva.republica.toss"
    )
    private val PREFIX_PROTECTED = setOf(
        "com.chase",
        "com.hanabank",
        "com.ibk",
        "com.kbcard",
        "com.kbstar",
        "com.kunzisoft.keepass",
        "com.shinhan",
        "com.wooribank",
        "keepass2android",
        "nh.smart"
    )

    private val SENSITIVE_FIELD = Regex("(?i)password|passcode|pin\b|otp|cvv|card|secret|token|biometric")

    @JvmStatic
    fun isProtectedPackage(packageName: String?): Boolean {
        val pkg = (packageName ?: "").trim().lowercase()
        if (pkg.isEmpty()) return false
        if (EXACT_PROTECTED.contains(pkg)) return true
        return PREFIX_PROTECTED.any { base -> pkg == base.lowercase() || pkg.startsWith(base.lowercase() + ".") }
    }

    @JvmStatic
    fun validateCall(
        toolName: String,
        scope: String,
        authorized: Boolean,
        confirmed: Boolean,
        runtimeEnabled: Boolean,
        networkMode: String,
        packageName: String?,
        screenKind: String,
        targetResourceId: String?
    ): Pair<Boolean, String> {
        if (!runtimeEnabled) return Pair(false, "DroidPod runtime is disabled by AURA policy; contract is inspection-only.")
        if (networkMode != "tailnet-only") return Pair(false, "Public Funnel is not allowed by AURA policy.")
        if (toolName in setOf("phone_update", "phone_script", "phone_run_script", "phone_scripts")) {
            return Pair(false, "Tool $toolName is disabled by AURA policy.")
        }
        if (!authorized) return Pair(false, "Explicit user authorization is required.")
        if (isProtectedPackage(packageName)) return Pair(false, "Protected app: screens, notifications and inputs are blocked.")
        if (screenKind == "auth") return Pair(false, "Authentication screen: no auth bypass.")
        if (screenKind == "payment") return Pair(false, "Payment screen: no payment bypass.")
        if (SENSITIVE_FIELD.containsMatchIn(targetResourceId ?: "")) {
            return Pair(false, "Sensitive field can never be filled by AURA.")
        }
        val inputTools = setOf(
            "phone_click", "phone_type", "phone_scroll", "phone_drag", "phone_pinch",
            "phone_key", "phone_global_action", "phone_open_app", "phone_open_url",
            "phone_reply_notification", "phone_read_list", "phone_update"
        )
        if (toolName in inputTools) {
            if (scope != "phone:control") return Pair(false, "phone:control scope with explicit consent is required.")
            if (!confirmed) return Pair(false, "Explicit confirmation is required for this consequential phone action.")
        } else if (scope != "phone:read" && scope != "phone:control") {
            return Pair(false, "A valid phone:read or phone:control scope is required.")
        }
        return Pair(true, "Allowed within AURA bounds; verify the settled screen before reporting success.")
    }

    /** `unknown` is never success and never blindly retried. */
    @JvmStatic
    fun mapOutcome(outcome: String): Triple<Boolean, Boolean, Boolean> = when (outcome) {
        "sent" -> Triple(true, true, false)
        "not_sent" -> Triple(false, false, true)
        else -> Triple(false, false, false)
    }

    @JvmStatic
    fun policy(): JSONObject = JSONObject()
        .put("source", "github.com/HyunSeob/droidpod@2b5f767")
        .put("license", "MIT (DroidPod); Tailscale BSD-3-Clause")
        .put("toolCount", 22)
        .put("runtimeEnabled", false)
        .put("defaultNetworkMode", "tailnet-only")
        .put("publicFunnelAllowed", false)
        .put("agentUpdates", false)
        .put("arbitraryScripts", false)
        .put("notificationWebhook", false)
        .put("authPaymentBypass", false)
        .put("sensitiveFieldFill", false)
        .put("deviceVerified", false)
        .put("protectedApps", EXACT_PROTECTED.size + PREFIX_PROTECTED.size)
}
