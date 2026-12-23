package ai.nayra.app

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

interface AuraNativeUiCallbacks {
    fun onDismissOverlay()
    fun onTriggerGoogleSignIn()
    fun onRetryUidProvisioning()
    fun onSignOut()
    fun onAcceptPrivacyPolicy()
    fun onSaveProfile(
        name: String,
        ageText: String,
        aboutMe: String,
        role: String,
        shareWithAi: Boolean,
        locationMode: String,
    )
    fun onSelectPersonality(id: String)
    fun onTogglePersonality(id: String, enabled: Boolean)
    fun onSelectZoyaMode(mode: String)
    fun onUpdateVoiceAndLang(voice: String, language: String)
    fun onToggleSetting(key: String, value: Boolean)
    fun onRequestMicPermission()
    fun onOpenOverlaySettings()
    fun onOpenAccessibilitySettings()
    fun onRequestNotifications()
    fun onOpenNotificationListener()
    fun onRequestBatteryOptimization()
    fun onRequestLocationPermission()
    fun onRefreshPermissions()
    fun onOpenNativeSettings()
    fun onOpenWebTab(tab: String)
    fun onExportData()
    fun onClearChats()
    fun onSaveAppUrl(url: String)
    fun onSaveCustomApiBase(url: String)
    fun onFinishOnboarding()
}

@Composable
fun AuraComposeHost(
    state: AuraNativeUiState,
    callbacks: AuraNativeUiCallbacks,
) {
    if (state.overlayMode == AuraOverlayMode.NONE) return

    AuraLightRedTheme {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = AuraLightRedTokens.Background,
        ) {
            when (state.overlayMode) {
                AuraOverlayMode.ONBOARDING -> AuraOnboardingFlow(state, callbacks)
                AuraOverlayMode.SETTINGS_15 -> AuraSettings15Screen(state, callbacks)
                AuraOverlayMode.NONE -> Unit
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AuraOnboardingFlow(
    state: AuraNativeUiState,
    callbacks: AuraNativeUiCallbacks,
) {
    Scaffold(
        containerColor = AuraLightRedTokens.Background,
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = AuraLightRedTokens.Background,
                    titleContentColor = AuraLightRedTokens.Text,
                ),
                title = {
                    Column {
                        Text(
                            text = "AURA AI · ONBOARDING",
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 16.sp,
                            color = AuraLightRedTokens.Primary,
                        )
                        Text(
                            text = "Now Aura in Your Pocket.",
                            fontSize = 11.sp,
                            color = AuraLightRedTokens.Text,
                        )
                    }
                },
                actions = {
                    IconButton(onClick = callbacks::onDismissOverlay) {
                        Icon(
                            imageVector = Icons.Filled.Close,
                            contentDescription = "Close",
                            tint = AuraLightRedTokens.Text,
                        )
                    }
                },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 16.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            when (state.onboardingStep) {
                AuraOnboardingStep.GOOGLE_LOGIN -> GoogleLoginStep(state, callbacks)
                AuraOnboardingStep.UID_PROVISIONING -> UidProvisioningStep(state, callbacks)
                AuraOnboardingStep.PRIVACY_POLICY -> PrivacyPolicyStep(state, callbacks)
                AuraOnboardingStep.PROFILE_SETUP -> ProfileSetupStep(state, callbacks)
                AuraOnboardingStep.PERMISSION_CENTER -> PermissionOnboardingStep(state, callbacks)
                AuraOnboardingStep.COMPLETED -> {
                    AuraLightCard(title = "AURA Ready") {
                        Text("Your account, privacy consent, and profile are ready.", color = AuraLightRedTokens.Text)
                        PrimaryAuraButton("Enter AURA AI", callbacks::onFinishOnboarding)
                    }
                }
            }
            Spacer(modifier = Modifier.height(24.dp))
        }
    }
}

@Composable
private fun GoogleLoginStep(
    state: AuraNativeUiState,
    callbacks: AuraNativeUiCallbacks,
) {
    AuraLightCard(title = "Step 1 of 5 · Secure account access") {
        Text(
            text = "Make AURA yours.",
            color = AuraLightRedTokens.Text,
            fontWeight = FontWeight.ExtraBold,
            fontSize = 22.sp,
            letterSpacing = (-0.6).sp,
        )
        Text(
            text = "Continue with a verified Google account to create your trusted AURA ID and keep your profile and preferences in sync.",
            color = AuraLightRedTokens.Text,
            fontSize = 14.sp,
            lineHeight = 21.sp,
        )
        Text(
            text = "Google handles account verification in its own sign-in flow; your Google password is never entered into AURA.",
            color = AuraLightRedTokens.Text.copy(alpha = 0.72f),
            fontSize = 11.5.sp,
            lineHeight = 17.sp,
        )
        if (state.signedIn) {
            Text(
                text = "Signed in as ${state.displayName} (${state.email})",
                fontWeight = FontWeight.Bold,
                color = AuraLightRedTokens.Success,
                fontSize = 12.sp,
            )
        }
        PrimaryAuraButton("Continue with Google", callbacks::onTriggerGoogleSignIn)
        SecondaryAuraButton("Configure sign-in settings", callbacks::onOpenNativeSettings)
    }
}

@Composable
private fun UidProvisioningStep(
    state: AuraNativeUiState,
    callbacks: AuraNativeUiCallbacks,
) {
    val stages = listOf(
        "1. Verify Google session & email",
        "2. Authenticate Firebase token",
        "3. Reach AURA backend authority",
        "4. Generate immutable AURA UID",
        "5. Persist & lock onboarding state",
    )
    AuraLightCard(title = "Step 2 of 5 · Trusted AURA UID") {
        Text(
            text = state.uidStageMessage,
            fontWeight = FontWeight.Bold,
            color = AuraLightRedTokens.Text,
        )
        LinearProgressIndicator(
            progress = { (state.uidStageIndex.coerceIn(1, 5)) / 5f },
            modifier = Modifier.fillMaxWidth(),
            color = AuraLightRedTokens.Primary,
            trackColor = AuraLightRedTokens.Accent,
        )
        stages.forEachIndexed { idx, label ->
            val done = idx + 1 < state.uidStageIndex || (!state.auraUid.isNullOrBlank())
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (done) {
                    Icon(Icons.Filled.CheckCircle, contentDescription = null, tint = AuraLightRedTokens.Success)
                } else {
                    CircularProgressIndicator(
                        modifier = Modifier.width(16.dp).height(16.dp),
                        strokeWidth = 2.dp,
                        color = AuraLightRedTokens.Primary,
                    )
                }
                Text(text = label, color = AuraLightRedTokens.Text, fontSize = 13.sp)
            }
        }
        if (!state.uidError.isNullOrBlank()) {
            Text(
                text = state.uidError,
                color = AuraLightRedTokens.Primary,
                fontWeight = FontWeight.SemiBold,
                fontSize = 13.sp,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PrimaryAuraButton("Retry UID Setup", callbacks::onRetryUidProvisioning)
                SecondaryAuraButton("Sign Out", callbacks::onSignOut)
            }
        }
    }
}

@Composable
private fun PrivacyPolicyStep(
    state: AuraNativeUiState,
    callbacks: AuraNativeUiCallbacks,
) {
    var checked by remember(state.privacyAccepted) { mutableStateOf(state.privacyAccepted) }
    var showError by remember { mutableStateOf(false) }

    AuraLightCard(title = "Step 3 of 5 · Privacy Policy (${state.privacyPolicyVersion})") {
        Text(
            text = "1. Local-First Control: API keys, Yaaddasht memories, tasks, and chat history stay under your control.\n\n" +
                "2. Trusted UID & Moderation: Your Google account binds to an immutable backend AURA UID (${state.auraUid ?: "pending"}).\n\n" +
                "3. Profile & Location Privacy: Name, Age (13+), About Me, and optional location are user-controlled.\n\n" +
                "4. Export & Deletion: You can export or clear local data anytime from Settings.",
            color = AuraLightRedTokens.Text,
            fontSize = 13.sp,
        )
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Checkbox(
                checked = checked,
                onCheckedChange = {
                    checked = it
                    showError = false
                },
                colors = CheckboxDefaults.colors(
                    checkedColor = AuraLightRedTokens.Primary,
                    uncheckedColor = AuraLightRedTokens.Primary,
                ),
            )
            Text(
                text = "I have read and accept the AURA AI Privacy Policy (${state.privacyPolicyVersion}).",
                color = AuraLightRedTokens.Text,
                fontSize = 13.sp,
            )
        }
        if (showError) {
            Text(
                text = "Explicit acceptance checkbox is required to continue.",
                color = AuraLightRedTokens.Primary,
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PrimaryAuraButton("Accept & Continue") {
                if (!checked) showError = true else callbacks.onAcceptPrivacyPolicy()
            }
            SecondaryAuraButton("Sign Out", callbacks::onSignOut)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ProfileSetupStep(
    state: AuraNativeUiState,
    callbacks: AuraNativeUiCallbacks,
) {
    var name by remember(state.profileName) { mutableStateOf(state.profileName.ifBlank { state.displayName }) }
    var ageText by remember(state.profileAgeText) { mutableStateOf(state.profileAgeText) }
    var aboutMe by remember(state.profileAboutMe) { mutableStateOf(state.profileAboutMe) }
    var role by remember(state.profileRole) { mutableStateOf(state.profileRole) }
    var shareWithAi by remember(state.shareProfileWithAi) { mutableStateOf(state.shareProfileWithAi) }
    var locationMode by remember(state.locationMode) { mutableStateOf(state.locationMode) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    AuraLightCard(title = "Step 4 of 5 · Profile & Privacy Controls") {
        AuraTextField(value = name, onValueChange = { name = it }, label = "Your Name")
        AuraTextField(
            value = ageText,
            onValueChange = { ageText = it.filter { ch -> ch.isDigit() } },
            label = "Age (13+ optional)",
            keyboardType = KeyboardType.Number,
        )
        AuraTextField(value = aboutMe, onValueChange = { aboutMe = it }, label = "About Me (optional)")

        Text("Role", fontWeight = FontWeight.Bold, color = AuraLightRedTokens.Text, fontSize = 12.sp)
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            listOf("student", "developer", "creator", "other").forEach { item ->
                val selected = role == item
                OutlinedButton(
                    onClick = { role = item },
                    colors = ButtonDefaults.outlinedButtonColors(
                        containerColor = if (selected) AuraLightRedTokens.Primary else AuraLightRedTokens.Background,
                        contentColor = if (selected) AuraLightRedTokens.OnPrimary else AuraLightRedTokens.Text,
                    ),
                    border = BorderStroke(1.dp, AuraLightRedTokens.Accent),
                ) {
                    Text(item.replaceFirstChar { it.uppercase() }, fontSize = 11.sp)
                }
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Share profile context with AI", color = AuraLightRedTokens.Text, fontSize = 13.sp)
            Switch(
                checked = shareWithAi,
                onCheckedChange = { shareWithAi = it },
                colors = SwitchDefaults.colors(checkedThumbColor = AuraLightRedTokens.OnPrimary, checkedTrackColor = AuraLightRedTokens.Primary),
            )
        }

        Text("Location Policy (Optional)", fontWeight = FontWeight.Bold, color = AuraLightRedTokens.Text, fontSize = 12.sp)
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            listOf("none", "approximate", "precise").forEach { mode ->
                val selected = locationMode == mode
                OutlinedButton(
                    onClick = { locationMode = mode },
                    colors = ButtonDefaults.outlinedButtonColors(
                        containerColor = if (selected) AuraLightRedTokens.Primary else AuraLightRedTokens.Background,
                        contentColor = if (selected) AuraLightRedTokens.OnPrimary else AuraLightRedTokens.Text,
                    ),
                    border = BorderStroke(1.dp, AuraLightRedTokens.Accent),
                ) {
                    Text(mode.replaceFirstChar { it.uppercase() }, fontSize = 11.sp)
                }
            }
        }

        if (!errorMsg.isNullOrBlank()) {
            Text(errorMsg!!, color = AuraLightRedTokens.Primary, fontWeight = FontWeight.Bold, fontSize = 12.sp)
        }

        PrimaryAuraButton("Save Profile & Continue") {
            val parsedAge = ageText.trim().toIntOrNull()
            if (ageText.isNotBlank() && (parsedAge == null || parsedAge < 13 || parsedAge > 120)) {
                errorMsg = "Age must be between 13 and 120."
                return@PrimaryAuraButton
            }
            errorMsg = null
            callbacks.onSaveProfile(name.trim(), ageText.trim(), aboutMe.trim(), role, shareWithAi, locationMode)
        }
    }
}

@Composable
private fun PermissionOnboardingStep(
    state: AuraNativeUiState,
    callbacks: AuraNativeUiCallbacks,
) {
    AuraLightCard(title = "Step 5 of 5 · Native Permission Center") {
        Text(
            text = "Real OS permission state is checked below. Nothing is simulated or auto-granted.",
            color = AuraLightRedTokens.Text,
            fontSize = 13.sp,
        )
        PermissionRowsBlock(state.permissions, callbacks)
        PrimaryAuraButton("Finish Setup & Launch Zoya", callbacks::onFinishOnboarding)
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun AuraSettings15Screen(
    state: AuraNativeUiState,
    callbacks: AuraNativeUiCallbacks,
) {
    var appUrlInput by remember(state.appUrl) { mutableStateOf(state.appUrl) }
    var apiUrlInput by remember(state.customApiBase) { mutableStateOf(state.customApiBase) }

    Scaffold(
        containerColor = AuraLightRedTokens.Background,
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = AuraLightRedTokens.Background,
                    titleContentColor = AuraLightRedTokens.Text,
                ),
                title = {
                    Column {
                        Text("AURA AI · 15 SETTINGS", fontWeight = FontWeight.ExtraBold, fontSize = 16.sp, color = AuraLightRedTokens.Primary)
                        Text("Light Red Control Center · ${state.auraUid ?: "Local Mode"}", fontSize = 11.sp, color = AuraLightRedTokens.Text)
                    }
                },
                actions = {
                    IconButton(onClick = callbacks::onRefreshPermissions) {
                        Icon(Icons.Filled.Refresh, contentDescription = "Refresh", tint = AuraLightRedTokens.Primary)
                    }
                    IconButton(onClick = callbacks::onDismissOverlay) {
                        Icon(Icons.Filled.Close, contentDescription = "Close", tint = AuraLightRedTokens.Text)
                    }
                },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 14.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (state.statusBanner.isNotBlank()) {
                AuraLightCard(title = "Status") {
                    Text(state.statusBanner, color = AuraLightRedTokens.Text, fontSize = 13.sp)
                }
            }

            // 1. Account & Trusted UID
            AuraLightCard(title = "1. Google Account & Trusted UID") {
                Text(
                    text = if (state.signedIn) "${state.displayName} (${state.email})\nAURA UID: ${state.auraUid ?: "Pending backend verification"}"
                    else "Not signed in. Sign in with Google to activate trusted UID.",
                    color = AuraLightRedTokens.Text,
                    fontSize = 13.sp,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (state.signedIn) SecondaryAuraButton("Sign Out", callbacks::onSignOut)
                    else PrimaryAuraButton("Google Sign In", callbacks::onTriggerGoogleSignIn)
                }
            }

            // 2. Privacy Policy & Consent
            AuraLightCard(title = "2. Privacy Policy & Consent (${state.privacyPolicyVersion})") {
                Text(
                    text = if (state.privacyAccepted) "Accepted (${state.privacyPolicyVersion})" else "Consent pending",
                    color = AuraLightRedTokens.Text,
                    fontSize = 13.sp,
                )
                SecondaryAuraButton("Review / Accept Privacy Policy", callbacks::onAcceptPrivacyPolicy)
            }

            // 3. Personal Profile Setup
            ProfileSetupStep(state, callbacks)

            // 4. AI Personalities (Ayesha, Abubakkar, Rasheed)
            AuraLightCard(title = "4. AI Personalities (Ayesha · Abubakkar · Rasheed)") {
                state.personalities.forEach { p ->
                    val isActive = state.activePersonalityId == p.id
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(AuraLightRedTokens.Background, RoundedCornerShape(10.dp))
                            .padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text("${p.title} ${if (isActive) "• ACTIVE" else ""}", fontWeight = FontWeight.Bold, color = AuraLightRedTokens.Primary)
                                Text(p.tagline, fontSize = 12.sp, color = AuraLightRedTokens.Text)
                            }
                            Switch(
                                checked = p.enabled,
                                onCheckedChange = { callbacks.onTogglePersonality(p.id, it) },
                                colors = SwitchDefaults.colors(checkedThumbColor = AuraLightRedTokens.OnPrimary, checkedTrackColor = AuraLightRedTokens.Primary),
                            )
                        }
                        Text("\"${p.greeting}\"", fontSize = 11.5.sp, color = AuraLightRedTokens.Text)
                        if (p.enabled && !isActive) {
                            SecondaryAuraButton("Activate ${p.title}") { callbacks.onSelectPersonality(p.id) }
                        }
                    }
                }
            }

            // 5. Zoya 7 Conversation Modes
            AuraLightCard(title = "5. Zoya 7 Conversation Modes") {
                Text("Active mode: ${state.zoyaMode.uppercase()}", color = AuraLightRedTokens.Text, fontSize = 13.sp)
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    listOf("normal", "dost", "professional", "study", "technical", "serious", "funny").forEach { m ->
                        SecondaryAuraButton(m.uppercase()) { callbacks.onSelectZoyaMode(m) }
                    }
                }
            }

            // 6. Voice & Language
            AuraLightCard(title = "6. Voice & Language") {
                Text("Voice: ${state.voiceName} · Language: ${state.language}", color = AuraLightRedTokens.Text, fontSize = 13.sp)
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    SecondaryAuraButton("Hinglish / Kore") { callbacks.onUpdateVoiceAndLang("Kore", "hinglish") }
                    SecondaryAuraButton("Urdu / Puck") { callbacks.onUpdateVoiceAndLang("Puck", "ur") }
                    SecondaryAuraButton("English / Charon") { callbacks.onUpdateVoiceAndLang("Charon", "en") }
                }
            }

            // 7. Wake Word & Voice Controls
            AuraLightCard(title = "7. Wake Word & Voice Controls") {
                SettingToggleRow("Hands-free Wake (Hey Zoya)", state.wakeWordEnabled) {
                    callbacks.onToggleSetting("wakeWordEnabled", it)
                }
            }

            // 8 & 9. AI Providers & Gemini 5 Slots
            AuraLightCard(title = "8 & 9. AI Providers (12) & Gemini 5-Slot Keys") {
                Text("Manage all 12 AI providers and Gemini slots 1–5 directly in the Providers tab.", color = AuraLightRedTokens.Text, fontSize = 13.sp)
                PrimaryAuraButton("Open Providers & Gemini Slots") { callbacks.onOpenWebTab("config") }
            }

            // 10 & 11. Yaaddasht Memory & Tasks
            AuraLightCard(title = "10 & 11. Yaaddasht Memory & Tasks") {
                SettingToggleRow("Auto-Learn Yaaddasht Memory", state.autoMemory) {
                    callbacks.onToggleSetting("autoMemory", it)
                }
                SettingToggleRow("Proactive Task Reminders", state.proactiveMode) {
                    callbacks.onToggleSetting("proactiveMode", it)
                }
                SecondaryAuraButton("Open Memory & Tasks Vault") { callbacks.onOpenWebTab("aura") }
            }

            // 12 & 13. Native Permission Center + Optional Location Policy
            AuraLightCard(title = "12 & 13. Permission Center & Optional Location") {
                PermissionRowsBlock(state.permissions, callbacks)
            }

            // 14. Export & Data Controls
            AuraLightCard(title = "14. Export & Data Controls") {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    SecondaryAuraButton("Export JSON Data", callbacks::onExportData)
                    SecondaryAuraButton("Clear Local Chats", callbacks::onClearChats)
                }
            }

            // 15. Hosted App URL, embedded backend & diagnostics
            AuraLightCard(title = "15. App URL, Backend & Diagnostics") {
                Text(
                    "Android uses the hosted HTTPS AURA page in the system browser for Google sign-in. Leave blank to keep this bundled app page; set a URL if browser sign-in needs a hosted page.",
                    color = AuraLightRedTokens.Text,
                    fontSize = 12.sp,
                    lineHeight = 18.sp,
                )
                AuraTextField(
                    value = appUrlInput,
                    onValueChange = { appUrlInput = it },
                    label = "Optional HTTPS AURA App URL",
                )
                PrimaryAuraButton("Save App URL & Reload") {
                    callbacks.onSaveAppUrl(appUrlInput.trim())
                }
                HorizontalDivider(color = AuraLightRedTokens.Accent)
                Text(
                    "Optional remote API bridge. Leave blank to use the built-in in-app backend.",
                    color = AuraLightRedTokens.Text.copy(alpha = 0.75f),
                    fontSize = 11.5.sp,
                )
                AuraTextField(
                    value = apiUrlInput,
                    onValueChange = { apiUrlInput = it },
                    label = "Optional Remote HTTPS Backend URL",
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    PrimaryAuraButton("Apply Backend URL") { callbacks.onSaveCustomApiBase(apiUrlInput.trim()) }
                    SecondaryAuraButton("Open Diagnostics") { callbacks.onOpenWebTab("aura") }
                }
            }

            Spacer(modifier = Modifier.height(24.dp))
        }
    }
}

@Composable
private fun PermissionRowsBlock(
    perms: AuraPermissionSnapshot,
    callbacks: AuraNativeUiCallbacks,
) {
    PermissionActionRow("Microphone (Voice STT)", perms.mic, callbacks::onRequestMicPermission)
    PermissionActionRow("Floating Overlay", perms.overlay, callbacks::onOpenOverlaySettings)
    PermissionActionRow("Accessibility Service", perms.accessibility, callbacks::onOpenAccessibilitySettings)
    PermissionActionRow("Notifications", perms.notifications, callbacks::onRequestNotifications)
    PermissionActionRow("Notification Reader", perms.notificationListener, callbacks::onOpenNotificationListener)
    PermissionActionRow("Battery Unrestricted", perms.battery, callbacks::onRequestBatteryOptimization)
    PermissionActionRow("Location (Optional)", perms.location, callbacks::onRequestLocationPermission)
}

@Composable
private fun PermissionActionRow(
    title: String,
    granted: Boolean,
    onAction: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(AuraLightRedTokens.Background, RoundedCornerShape(10.dp))
            .padding(horizontal = 10.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(title, fontWeight = FontWeight.SemiBold, color = AuraLightRedTokens.Text, fontSize = 13.sp)
            Text(
                text = if (granted) "GRANTED" else "NOT GRANTED",
                color = if (granted) AuraLightRedTokens.Success else AuraLightRedTokens.Warning,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
            )
        }
        SecondaryAuraButton(if (granted) "Manage" else "Allow", onAction)
    }
}

@Composable
private fun SettingToggleRow(
    label: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, color = AuraLightRedTokens.Text, fontSize = 13.sp)
        Switch(
            checked = checked,
            onCheckedChange = onCheckedChange,
            colors = SwitchDefaults.colors(
                checkedThumbColor = AuraLightRedTokens.OnPrimary,
                checkedTrackColor = AuraLightRedTokens.Primary,
            ),
        )
    }
}

@Composable
private fun AuraLightCard(
    title: String,
    content: @Composable () -> Unit,
) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = AuraLightRedTokens.Card),
        border = BorderStroke(1.dp, AuraLightRedTokens.Accent),
        shape = RoundedCornerShape(16.dp),
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                text = title.uppercase(),
                fontWeight = FontWeight.ExtraBold,
                fontSize = 11.5.sp,
                color = AuraLightRedTokens.Primary,
            )
            HorizontalDivider(color = AuraLightRedTokens.Accent)
            content()
        }
    }
}

@Composable
private fun AuraTextField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    keyboardType: KeyboardType = KeyboardType.Text,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        label = { Text(label) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = keyboardType),
        modifier = Modifier.fillMaxWidth(),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = AuraLightRedTokens.Primary,
            unfocusedBorderColor = AuraLightRedTokens.Accent,
            focusedContainerColor = AuraLightRedTokens.Background,
            unfocusedContainerColor = AuraLightRedTokens.Background,
            focusedTextColor = AuraLightRedTokens.Text,
            unfocusedTextColor = AuraLightRedTokens.Text,
            focusedLabelColor = AuraLightRedTokens.Primary,
        ),
    )
}

@Composable
private fun PrimaryAuraButton(
    text: String,
    onClick: () -> Unit,
) {
    Button(
        onClick = onClick,
        colors = ButtonDefaults.buttonColors(
            containerColor = AuraLightRedTokens.Primary,
            contentColor = AuraLightRedTokens.OnPrimary,
        ),
        shape = RoundedCornerShape(10.dp),
    ) {
        Text(text, fontWeight = FontWeight.Bold, fontSize = 12.sp)
    }
}

@Composable
private fun SecondaryAuraButton(
    text: String,
    onClick: () -> Unit,
) {
    OutlinedButton(
        onClick = onClick,
        colors = ButtonDefaults.outlinedButtonColors(
            containerColor = AuraLightRedTokens.Background,
            contentColor = AuraLightRedTokens.Text,
        ),
        border = BorderStroke(1.dp, AuraLightRedTokens.Accent),
        shape = RoundedCornerShape(10.dp),
    ) {
        Text(text, fontWeight = FontWeight.SemiBold, fontSize = 11.5.sp)
    }
}
