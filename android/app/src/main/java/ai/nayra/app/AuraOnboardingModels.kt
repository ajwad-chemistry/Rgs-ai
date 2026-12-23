package ai.nayra.app

enum class AuraOnboardingStep {
    GOOGLE_LOGIN,
    UID_PROVISIONING,
    PRIVACY_POLICY,
    PROFILE_SETUP,
    PERMISSION_CENTER,
    COMPLETED,
}

enum class AuraOverlayMode {
    NONE,
    ONBOARDING,
    SETTINGS_15,
}

data class AuraPersonalityItem(
    val id: String,
    val title: String,
    val tagline: String,
    val greeting: String,
    val defaultVoice: String,
    val defaultLanguage: String,
    val enabled: Boolean,
)

data class AuraPermissionSnapshot(
    val mic: Boolean = false,
    val overlay: Boolean = false,
    val accessibility: Boolean = false,
    val notifications: Boolean = false,
    val notificationListener: Boolean = false,
    val battery: Boolean = false,
    val location: Boolean = false,
)

data class AuraNativeUiState(
    val overlayMode: AuraOverlayMode = AuraOverlayMode.NONE,
    val onboardingStep: AuraOnboardingStep = AuraOnboardingStep.GOOGLE_LOGIN,
    val signedIn: Boolean = false,
    val email: String = "",
    val displayName: String = "",
    val auraUid: String? = null,
    val uidStageIndex: Int = 1,
    val uidStageMessage: String = "Stage 1/5: Verifying Google account...",
    val uidError: String? = null,
    val privacyAccepted: Boolean = false,
    val privacyPolicyVersion: String = "2026.12.1",
    val profileName: String = "",
    val profileAgeText: String = "",
    val profileAboutMe: String = "",
    val profileRole: String = "other",
    val shareProfileWithAi: Boolean = true,
    val locationMode: String = "none",
    val activePersonalityId: String = "girlfriend",
    val personalities: List<AuraPersonalityItem> = defaultAuraPersonalities(),
    val zoyaMode: String = "normal",
    val voiceName: String = "Kore",
    val language: String = "hinglish",
    val wakeWordEnabled: Boolean = false,
    val autoMemory: Boolean = true,
    val proactiveMode: Boolean = true,
    val appUrl: String = "",
    val customApiBase: String = "",
    val permissions: AuraPermissionSnapshot = AuraPermissionSnapshot(),
    val statusBanner: String = "",
)

fun defaultAuraPersonalities(): List<AuraPersonalityItem> = listOf(
    AuraPersonalityItem(
        id = "girlfriend",
        title = "Ayesha",
        tagline = "Warm, caring & natural companion",
        greeting = "Assalam-o-Alaikum! Main Ayesha hoon — bolo aaj kya scene hai?",
        defaultVoice = "Kore",
        defaultLanguage = "hinglish",
        enabled = true,
    ),
    AuraPersonalityItem(
        id = "boyfriend",
        title = "Abubakkar",
        tagline = "Supportive, energetic & practical dost",
        greeting = "Salam dost! Abubakkar hazir hai — batao kya plan hai aaj ka?",
        defaultVoice = "Puck",
        defaultLanguage = "hinglish",
        enabled = true,
    ),
    AuraPersonalityItem(
        id = "jarvis_pro",
        title = "Rasheed",
        tagline = "Executive precision & engineering focus",
        greeting = "Rasheed online. Share the goal and constraints — let us solve it cleanly.",
        defaultVoice = "Charon",
        defaultLanguage = "en",
        enabled = true,
    ),
)

data class AuraSettingsSectionMeta(
    val number: Int,
    val title: String,
    val subtitle: String,
)

val AURA_SETTINGS_SECTIONS_15 = listOf(
    AuraSettingsSectionMeta(1, "Google Account & Trusted UID", "Session state, copy UID, sign out"),
    AuraSettingsSectionMeta(2, "Privacy Policy & Consent", "Version 2026.12.1 consent record"),
    AuraSettingsSectionMeta(3, "Personal Profile Setup", "Name, Age, About Me, Role & AI sharing"),
    AuraSettingsSectionMeta(4, "AI Personalities", "Ayesha, Abubakkar & Rasheed toggles"),
    AuraSettingsSectionMeta(5, "Zoya 7 Conversation Modes", "Normal, Dost, Pro, Study, Tech, Serious, Funny"),
    AuraSettingsSectionMeta(6, "Voice & Language", "Kore/Puck/Charon & Urdu/Hinglish/English"),
    AuraSettingsSectionMeta(7, "Wake Word & Voice Controls", "Hands-free Hey Zoya & barge-in controls"),
    AuraSettingsSectionMeta(8, "AI Providers & 12-Model Failover", "Primary engine & local key vault"),
    AuraSettingsSectionMeta(9, "Gemini 5-Slot Rotation", "Slot 1–5 local API key rotation"),
    AuraSettingsSectionMeta(10, "Yaaddasht Memory Vault", "Auto-learn memory toggle & management"),
    AuraSettingsSectionMeta(11, "Tasks & Reminders", "Pending reminders & proactive mode"),
    AuraSettingsSectionMeta(12, "Android Permission Center", "Mic, Overlay, Accessibility, Battery, Notifications"),
    AuraSettingsSectionMeta(13, "Location Policy (Optional)", "Off, Approximate, or Precise on-demand"),
    AuraSettingsSectionMeta(14, "Export & Local Data Controls", "Export JSON archive or clear local chats"),
    AuraSettingsSectionMeta(15, "App URL, Backend & Diagnostics", "Hosted HTTPS sign-in page, local engine status & optional API bridge"),
)
