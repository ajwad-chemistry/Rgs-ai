package com.jarvis.assistant.ui.settings

import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.widget.SwitchCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import com.google.android.material.button.MaterialButton
import com.google.android.material.snackbar.Snackbar
import com.google.android.material.textfield.TextInputEditText
import com.google.android.material.textfield.TextInputLayout
import com.jarvis.assistant.JarvisApp
import com.jarvis.assistant.R
import com.jarvis.assistant.audio.EdgeNeuralTtsEngine
import com.jarvis.assistant.data.model.GeminiConstants
import com.jarvis.assistant.databinding.ActivityApiConnectionBinding
import com.jarvis.assistant.network.MultiProviderAiRouter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.TimeUnit

class ApiConnectionActivity : AppCompatActivity() {

    private data class ProviderBoxSpec(
        val providerId: String,
        val title: String,
        val subtitle: String,
        val hintPrefix: String,
        val slotRange: IntRange, // e.g. 1..4 for Gemini extra keys (#2..#5), 0..2 for 3-key providers (#1..#3)
        val extraTextLabel: String? = null,
        val extraTextHint: String? = null,
        val extraGetter: (() -> String)? = null,
        val extraSetter: ((String) -> Unit)? = null
    )

    private lateinit var binding: ActivityApiConnectionBinding
    private val preferences by lazy { JarvisApp.instance.preferences }

    // Keyed by "$providerId#$slotIndex"
    private val slotInputs = LinkedHashMap<String, EditText>()
    private val extraInputs = LinkedHashMap<String, EditText>()

    private var selectedRoutingMode: String = "auto"
    private var tvRoutingModeValue: TextView? = null

    private var edgeTtsEnabledState: Boolean = true
    private var selectedEdgeVoice: String = "auto"
    private var tvEdgeVoiceValue: TextView? = null
    private var switchEdgeTts: SwitchCompat? = null

    private val routingModeOptions = listOf(
        "auto" to "Auto Failover (5x Gemini Live -> 12 Cloud APIs)",
        "omnirouter" to "OmniRouter Primary (3-Key Pool)",
        "groq" to "Groq Primary (3-Key Pool • LPU + Whisper)",
        "openrouter" to "OpenRouter Primary (3-Key Pool • 300+ Models)",
        "claude" to "Claude Primary (3-Key Pool • Sonnet 4)",
        "openai" to "OpenAI Primary (3-Key Pool • GPT-4o + Whisper)",
        "deepseek" to "DeepSeek Primary (3-Key Pool • DeepSeek-V3)",
        "mistral" to "Mistral Primary (3-Key Pool • Mistral Small)",
        "cerebras" to "Cerebras Primary (FREE • 1M Tokens/Day • 3 Keys)",
        "sambanova" to "SambaNova Primary (FREE • Llama 3.3 70B • 3 Keys)",
        "github_models" to "GitHub Models Primary (FREE • GPT-4o-mini • 3 Keys)",
        "nvidia_nim" to "NVIDIA NIM Primary (FREE • Llama 3.3 70B • 3 Keys)",
        "cohere" to "Cohere Primary (FREE • Command-A • 3 Keys)"
    )

    private val testHttpClient = OkHttpClient.Builder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(6, TimeUnit.SECONDS)
        .build()

    // Separate dedicated box per provider!
    private val geminiExtraSlotsSpec = ProviderBoxSpec(
        providerId = "gemini",
        title = "Google Gemini 5-Key Auto-Rotation Pool (Keys #2 – #5)",
        subtitle = "Key #1 is in the top box above. Add up to 4 more Gemini keys here (total 5 separate keys). When Key #1 hits quota, Key #2 connects automatically!",
        hintPrefix = "AIzaSy...",
        slotRange = 1..4
    )

    private val mainProviderBoxes by lazy {
        listOf(
            ProviderBoxSpec(
                providerId = "omnirouter",
                title = "OmniRouter API Box (3 Separate Keys)",
                subtitle = "Unified multi-model router — saves 3 independent keys with instant quota rotation",
                hintPrefix = "omni- / sk-...",
                slotRange = 0..2,
                extraTextLabel = "OmniRouter Endpoint URL",
                extraTextHint = "https://api.omnirouter.ai/v1/chat/completions",
                extraGetter = { preferences.omniRouterEndpoint },
                extraSetter = { preferences.omniRouterEndpoint = it }
            ),
            ProviderBoxSpec(
                providerId = "groq",
                title = "Groq API Box — LPU + Whisper Voice STT (3 Keys)",
                subtitle = "Ultra-fast ~250ms Llama 3.3 70B & multilingual Urdu/Hindi/English Whisper STT",
                hintPrefix = "gsk_...",
                slotRange = 0..2
            ),
            ProviderBoxSpec(
                providerId = "openrouter",
                title = "OpenRouter API Box (3 Separate Keys)",
                subtitle = "Routes across DeepSeek V3 (:free), Llama 3.3 (:free), Qwen-VL & 300+ models",
                hintPrefix = "sk-or-v1-...",
                slotRange = 0..2
            ),
            ProviderBoxSpec(
                providerId = "claude",
                title = "Claude (Anthropic) API Box (3 Separate Keys)",
                subtitle = "Claude Sonnet 4 & Haiku with native Vision + 46 JARVIS tool calls",
                hintPrefix = "sk-ant-...",
                slotRange = 0..2
            ),
            ProviderBoxSpec(
                providerId = "openai",
                title = "OpenAI API Box — GPT-4o + Whisper (3 Keys)",
                subtitle = "GPT-4o-mini / GPT-4o Vision & Whisper-1 voice transcription",
                hintPrefix = "sk-proj-...",
                slotRange = 0..2
            ),
            ProviderBoxSpec(
                providerId = "deepseek",
                title = "DeepSeek API Box (3 Separate Keys)",
                subtitle = "Official DeepSeek-V3 reasoning & tool automation engine",
                hintPrefix = "sk-...",
                slotRange = 0..2
            ),
            ProviderBoxSpec(
                providerId = "mistral",
                title = "Mistral AI API Box (3 Separate Keys)",
                subtitle = "Mistral Small & Ministral fast tool-calling fallback",
                hintPrefix = "Mistral key...",
                slotRange = 0..2
            ),
            ProviderBoxSpec(
                providerId = "elevenlabs",
                title = "ElevenLabs Neural Voice Box (3 Separate Keys)",
                subtitle = "24kHz PCM real-time 3D Orb voice streaming — auto-rotates Key #1 -> #2 -> #3",
                hintPrefix = "sk_...",
                slotRange = 0..2,
                extraTextLabel = "ElevenLabs Voice ID (Default: George — JBFqnCBsd6RMkjVDRZzb)",
                extraTextHint = "JBFqnCBsd6RMkjVDRZzb",
                extraGetter = { preferences.elevenLabsVoiceId },
                extraSetter = { preferences.elevenLabsVoiceId = it }
            )
        )
    }

    private val freeProviderBoxes by lazy {
        listOf(
            ProviderBoxSpec(
                providerId = "cerebras",
                title = "1. Cerebras Cloud Box (FREE • 1M Tokens/Day • 3 Keys)",
                subtitle = "cloud.cerebras.ai — 3 keys = up to 3,000,000 FREE tokens/day at ~2,200 tok/s!",
                hintPrefix = "csk-...",
                slotRange = 0..2
            ),
            ProviderBoxSpec(
                providerId = "sambanova",
                title = "2. SambaNova Cloud Box (FREE • Llama 3.3 70B • 3 Keys)",
                subtitle = "cloud.sambanova.ai — Free Llama 3.3 70B & DeepSeek-V3",
                hintPrefix = "SambaNova key...",
                slotRange = 0..2
            ),
            ProviderBoxSpec(
                providerId = "github_models",
                title = "3. GitHub Models Box (FREE • GPT-4o-mini • 3 Tokens)",
                subtitle = "github.com/settings/tokens — Free GPT-4o-mini Vision & Llama 3.3 70B",
                hintPrefix = "ghp_... or github_pat_...",
                slotRange = 0..2
            ),
            ProviderBoxSpec(
                providerId = "nvidia_nim",
                title = "4. NVIDIA NIM Box (FREE Credits • 3 Separate Keys)",
                subtitle = "build.nvidia.com — Free Llama 3.3 70B & DeepSeek endpoints",
                hintPrefix = "nvapi-...",
                slotRange = 0..2
            ),
            ProviderBoxSpec(
                providerId = "cohere",
                title = "5. Cohere Trial Box (FREE • 1,000 Calls/Mo • 3 Keys)",
                subtitle = "dashboard.cohere.com — 3 Trial keys = 3,000 free Command-A calls/month!",
                hintPrefix = "Cohere key...",
                slotRange = 0..2
            ),
            ProviderBoxSpec(
                providerId = "tavily",
                title = "Bonus: Tavily Live Search Box (Optional • 3 Keys)",
                subtitle = "Optional AI search boost (DuckDuckGo + Google News RSS already works 100% FREE without key)",
                hintPrefix = "tvly-...",
                slotRange = 0..2
            )
        )
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        com.jarvis.assistant.util.ThemeManager.applyTheme(this)
        super.onCreate(savedInstanceState)
        binding = ActivityApiConnectionBinding.inflate(layoutInflater)
        setContentView(binding.root)
        com.jarvis.assistant.util.ThemeManager.applyDynamicBackground(binding.root)

        binding.btnBack.setOnClickListener { finish() }
        buildMultiSlotBoxesUI()
        loadCurrentPreferences()
        setupListeners()
    }

    private fun buildMultiSlotBoxesUI() {
        val scrollLinear = binding.rgModelGroup.parent as? LinearLayout ?: return
        val textPrimary = resolveAttrColor(R.attr.themeTextPrimary, Color.WHITE)
        val textMuted = resolveAttrColor(R.attr.themeTextMuted, Color.LTGRAY)
        val accent = resolveAttrColor(R.attr.themeAccent, Color.parseColor("#38BDF8"))

        // 1. Gemini 5-Key Rotation Box (Slots #2..#5)
        scrollLinear.addView(createSectionHeader("Google Gemini 5-Key Pool (Separate Saved Slots)", textMuted))
        scrollLinear.addView(createSingleProviderBox(geminiExtraSlotsSpec, textPrimary, textMuted, accent))

        // 2. MCP Servers & PC Bridge Quick Card + AI Routing Priority + Free Edge Neural TTS
        scrollLinear.addView(createSectionHeader("MCP Protocol, Free Neural Voice & Routing", textMuted))
        scrollLinear.addView(createMcpShortcutCard(textPrimary, textMuted, accent))
        scrollLinear.addView(createEdgeTtsCard(textPrimary, textMuted, accent))
        scrollLinear.addView(createRoutingModeCard(textPrimary, textMuted, accent))

        // 3. Separate Dedicated Box for Each Main Cloud Provider (3 Keys Each)
        scrollLinear.addView(createSectionHeader("Dedicated Multi-Key API Boxes (3 Keys Each)", textMuted))
        for (spec in mainProviderBoxes) {
            scrollLinear.addView(createSingleProviderBox(spec, textPrimary, textMuted, accent))
        }

        // 4. Separate Dedicated Box for Each Free Provider (3 Keys Each)
        scrollLinear.addView(createSectionHeader("5 Free Cloud AI Boxes + Search (3 Keys Each)", textMuted))
        for (spec in freeProviderBoxes) {
            scrollLinear.addView(createSingleProviderBox(spec, textPrimary, textMuted, accent))
        }
    }

    private fun createMcpShortcutCard(textPrimary: Int, textMuted: Int, accent: Int): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = ContextCompat.getDrawable(this@ApiConnectionActivity, R.drawable.bg_jarvis_card)
            setPadding(dp(18), dp(16), dp(18), dp(16))
            isClickable = true
            isFocusable = true
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(16) }

            addView(TextView(this@ApiConnectionActivity).apply {
                text = "Connect MCP Servers & PC Remote Bridge  →"
                setTextColor(accent)
                textSize = 14.5f
                setTypeface(typeface, Typeface.BOLD)
            })
            addView(TextView(this@ApiConnectionActivity).apply {
                text = "Tap to add Model Context Protocol (MCP) URLs (Zapier, n8n, Composio, Home Assistant, Custom SSE/HTTP) & Windows/Mac PC Wi-Fi Bridge."
                setTextColor(textMuted)
                textSize = 12f
                setPadding(0, dp(4), 0, 0)
            })
            setOnClickListener {
                startActivity(Intent(this@ApiConnectionActivity, McpSettingsActivity::class.java))
            }
        }
    }

    private fun createEdgeTtsCard(textPrimary: Int, textMuted: Int, accent: Int): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = ContextCompat.getDrawable(this@ApiConnectionActivity, R.drawable.bg_jarvis_card)
            setPadding(dp(18), dp(16), dp(18), dp(16))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(16) }

            val topRow = LinearLayout(this@ApiConnectionActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }
            topRow.addView(TextView(this@ApiConnectionActivity).apply {
                text = "Free Microsoft Edge Neural Voice (0 Key • Unlimited)"
                setTextColor(textPrimary)
                textSize = 13.5f
                setTypeface(typeface, Typeface.BOLD)
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            })
            val sw = SwitchCompat(this@ApiConnectionActivity).apply {
                isChecked = true
                setOnCheckedChangeListener { _, checked -> edgeTtsEnabledState = checked }
            }
            switchEdgeTts = sw
            topRow.addView(sw)
            addView(topRow)

            addView(TextView(this@ApiConnectionActivity).apply {
                text = "Realistic Urdu (Asad/Uzma) & Hindi (Madhur/Swara) neural voices with 3D Orb sync when ElevenLabs is empty."
                setTextColor(textMuted)
                textSize = 11.5f
                setPadding(0, dp(2), 0, dp(8))
            })

            val voiceTv = TextView(this@ApiConnectionActivity).apply {
                text = edgeVoiceLabel("auto")
                setTextColor(accent)
                textSize = 12.5f
                setTypeface(typeface, Typeface.BOLD)
                setPadding(dp(10), dp(8), dp(10), dp(8))
                background = ContextCompat.getDrawable(this@ApiConnectionActivity, R.drawable.bg_jarvis_status_badge)
                setOnClickListener {
                    val labels = EdgeNeuralTtsEngine.SUPPORTED_VOICES.map { it.second }.toTypedArray()
                    val idx = EdgeNeuralTtsEngine.SUPPORTED_VOICES.indexOfFirst { it.first == selectedEdgeVoice }.coerceAtLeast(0)
                    AlertDialog.Builder(this@ApiConnectionActivity)
                        .setTitle("Select Free Edge Neural Voice")
                        .setSingleChoiceItems(labels, idx) { d, which ->
                            selectedEdgeVoice = EdgeNeuralTtsEngine.SUPPORTED_VOICES[which].first
                            text = EdgeNeuralTtsEngine.SUPPORTED_VOICES[which].second
                            d.dismiss()
                        }
                        .setNegativeButton("Cancel", null)
                        .show()
                }
            }
            tvEdgeVoiceValue = voiceTv
            addView(voiceTv)
        }
    }

    private fun createRoutingModeCard(textPrimary: Int, textMuted: Int, accent: Int): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = ContextCompat.getDrawable(this@ApiConnectionActivity, R.drawable.bg_jarvis_card)
            setPadding(dp(18), dp(16), dp(18), dp(16))
            isClickable = true
            isFocusable = true
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(20) }

            addView(TextView(this@ApiConnectionActivity).apply {
                text = "Tap to Select Primary AI Routing Engine"
                setTextColor(textPrimary)
                textSize = 14f
                setTypeface(typeface, Typeface.BOLD)
            })

            val valueTv = TextView(this@ApiConnectionActivity).apply {
                text = routingModeLabel(selectedRoutingMode)
                setTextColor(accent)
                textSize = 12.5f
                setTypeface(typeface, Typeface.BOLD)
                setPadding(0, dp(4), 0, dp(2))
            }
            tvRoutingModeValue = valueTv
            addView(valueTv)

            addView(TextView(this@ApiConnectionActivity).apply {
                text = "Every key slot is saved separately. If Key #1 runs out of quota, Key #2 activates automatically without stopping JARVIS."
                setTextColor(textMuted)
                textSize = 11.5f
            })

            setOnClickListener {
                val labels = routingModeOptions.map { it.second }.toTypedArray()
                val currentIdx = routingModeOptions.indexOfFirst { it.first == selectedRoutingMode }.coerceAtLeast(0)
                AlertDialog.Builder(this@ApiConnectionActivity)
                    .setTitle("Select Primary AI Routing Mode")
                    .setSingleChoiceItems(labels, currentIdx) { dialog, which ->
                        selectedRoutingMode = routingModeOptions[which].first
                        tvRoutingModeValue?.text = routingModeOptions[which].second
                        dialog.dismiss()
                    }
                    .setNegativeButton("Cancel", null)
                    .show()
            }
        }
    }

    private fun createSingleProviderBox(
        spec: ProviderBoxSpec,
        textPrimary: Int,
        textMuted: Int,
        accent: Int
    ): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = ContextCompat.getDrawable(this@ApiConnectionActivity, R.drawable.bg_jarvis_card)
            setPadding(dp(16), dp(16), dp(16), dp(16))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(16) }

            addView(TextView(this@ApiConnectionActivity).apply {
                text = spec.title
                setTextColor(textPrimary)
                textSize = 14f
                setTypeface(typeface, Typeface.BOLD)
            })

            addView(TextView(this@ApiConnectionActivity).apply {
                text = spec.subtitle
                setTextColor(textMuted)
                textSize = 11.5f
                setPadding(0, dp(2), 0, dp(10))
            })

            for (slotIdx in spec.slotRange) {
                val humanNum = slotIdx + 1
                val row = LinearLayout(this@ApiConnectionActivity).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT
                    ).apply { bottomMargin = dp(6) }
                }

                val til = TextInputLayout(this@ApiConnectionActivity).apply {
                    boxBackgroundMode = TextInputLayout.BOX_BACKGROUND_OUTLINE
                    val boxRadius = dp(10).toFloat()
                    setBoxCornerRadii(boxRadius, boxRadius, boxRadius, boxRadius)
                    hint = "Key #$humanNum (${spec.hintPrefix})"
                    endIconMode = TextInputLayout.END_ICON_PASSWORD_TOGGLE
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                }

                val edit = TextInputEditText(til.context).apply {
                    setTextColor(textPrimary)
                    setHintTextColor(textMuted)
                    textSize = 12.5f
                    maxLines = 1
                    inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
                }
                til.addView(edit)
                slotInputs["${spec.providerId}#$slotIdx"] = edit

                val pasteBtn = MaterialButton(
                    this@ApiConnectionActivity,
                    null,
                    com.google.android.material.R.attr.materialButtonOutlinedStyle
                ).apply {
                    text = "Paste"
                    isAllCaps = false
                    textSize = 11f
                    setTextColor(accent)
                    strokeColor = ColorStateList.valueOf(accent)
                    insetTop = 0
                    insetBottom = 0
                    minimumWidth = 0
                    minWidth = dp(58)
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                        dp(42)
                    ).apply { marginStart = dp(6) }
                    setOnClickListener {
                        val clip = readClipboardText()
                        if (clip.isNotBlank()) {
                            edit.setText(clip)
                            Toast.makeText(this@ApiConnectionActivity, "Pasted into Key #$humanNum", Toast.LENGTH_SHORT).show()
                        } else {
                            Toast.makeText(this@ApiConnectionActivity, "Clipboard is empty", Toast.LENGTH_SHORT).show()
                        }
                    }
                }

                row.addView(til)
                row.addView(pasteBtn)
                addView(row)
            }

            if (spec.extraTextLabel != null && spec.extraGetter != null) {
                addView(TextView(this@ApiConnectionActivity).apply {
                    text = spec.extraTextLabel
                    setTextColor(textMuted)
                    textSize = 11.5f
                    setPadding(0, dp(6), 0, dp(2))
                })
                val extraTil = TextInputLayout(this@ApiConnectionActivity).apply {
                    boxBackgroundMode = TextInputLayout.BOX_BACKGROUND_OUTLINE
                    val r = dp(10).toFloat()
                    setBoxCornerRadii(r, r, r, r)
                    hint = spec.extraTextHint
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT
                    )
                }
                val extraEt = TextInputEditText(extraTil.context).apply {
                    setTextColor(textPrimary)
                    setHintTextColor(textMuted)
                    textSize = 12.5f
                    maxLines = 1
                    inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
                }
                extraTil.addView(extraEt)
                extraInputs[spec.providerId] = extraEt
                addView(extraTil)
            }
        }
    }

    private fun createSectionHeader(title: String, mutedColor: Int): TextView {
        return TextView(this).apply {
            text = title
            setTextColor(mutedColor)
            textSize = 13f
            setTypeface(typeface, Typeface.BOLD)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(4)
                bottomMargin = dp(8)
            }
        }
    }

    private fun loadCurrentPreferences() {
        // Gemini Slot #1 in top native box
        binding.etApiKey.setText(preferences.getProviderKeySlot("gemini", 0))
        binding.etCustomEndpoint.setText(preferences.customEndpoint)

        selectedRoutingMode = preferences.preferredProviderMode
        tvRoutingModeValue?.text = routingModeLabel(selectedRoutingMode)

        edgeTtsEnabledState = preferences.edgeTtsEnabled
        selectedEdgeVoice = preferences.edgeTtsVoice
        switchEdgeTts?.isChecked = edgeTtsEnabledState
        tvEdgeVoiceValue?.text = edgeVoiceLabel(selectedEdgeVoice)

        val allSpecs = listOf(geminiExtraSlotsSpec) + mainProviderBoxes + freeProviderBoxes
        for (spec in allSpecs) {
            for (slotIdx in spec.slotRange) {
                slotInputs["${spec.providerId}#$slotIdx"]?.setText(
                    preferences.getProviderKeySlot(spec.providerId, slotIdx)
                )
            }
            spec.extraGetter?.let { getter ->
                extraInputs[spec.providerId]?.setText(getter())
            }
        }

        when (preferences.aiModel) {
            GeminiConstants.MODEL_3_8_LIVE -> binding.rbModelFlash20.isChecked = true
            GeminiConstants.MODEL_3_1_FLASH_AGENT -> binding.rbModelFlash15.isChecked = true
            else -> binding.rbModelFlashThinking.isChecked = true
        }

        val totalProviders = MultiProviderAiRouter.countConfiguredProviders(preferences)
        val totalKeys = MultiProviderAiRouter.countTotalSavedKeys(preferences)
        if (totalKeys > 0) {
            binding.tvLiveStatus.text = "$totalKeys KEYS ACROSS $totalProviders APIS • ZERO-STOP READY"
            binding.viewStatusDot.backgroundTintList = ColorStateList.valueOf(Color.parseColor("#22C55E"))
        } else {
            binding.tvLiveStatus.text = "NO API KEY • ADD GEMINI OR FREE KEYS BELOW"
            binding.viewStatusDot.backgroundTintList = ColorStateList.valueOf(Color.parseColor("#EAB308"))
        }

        if (preferences.customEndpoint.isNotBlank()) {
            binding.tvEndpointSummary.text = "Active Endpoint: ${preferences.customEndpoint}"
        }
    }

    private fun setupListeners() {
        binding.btnPasteKey.setOnClickListener {
            val pasted = readClipboardText()
            if (pasted.isNotBlank()) {
                binding.etApiKey.setText(pasted)
                Toast.makeText(this, "Gemini Key #1 pasted from clipboard", Toast.LENGTH_SHORT).show()
            } else {
                Toast.makeText(this, "Clipboard is empty", Toast.LENGTH_SHORT).show()
            }
        }

        binding.btnClearKey.setOnClickListener {
            binding.etApiKey.setText("")
        }

        binding.btnTestConnection.setOnClickListener {
            val g1 = binding.etApiKey.text?.toString()?.trim().orEmpty()
            val g2 = slotInputs["gemini#1"]?.text?.toString()?.trim().orEmpty()
            val groq1 = slotInputs["groq#0"]?.text?.toString()?.trim().orEmpty()
            val or1 = slotInputs["openrouter#0"]?.text?.toString()?.trim().orEmpty()

            when {
                g1.isNotBlank() -> testGeminiConnection("Gemini #1", g1)
                g2.isNotBlank() -> testGeminiConnection("Gemini #2", g2)
                groq1.isNotBlank() -> testBearerModelsEndpoint("Groq #1", "https://api.groq.com/openai/v1/models", groq1)
                or1.isNotBlank() -> testBearerModelsEndpoint("OpenRouter #1", "https://openrouter.ai/api/v1/models", or1)
                else -> Snackbar.make(binding.root, "Enter a Gemini, Groq, or OpenRouter key first to test ping", Snackbar.LENGTH_LONG).show()
            }
        }

        binding.btnSaveConnection.setOnClickListener {
            saveAndApply()
        }
    }

    private fun testGeminiConnection(label: String, apiKey: String) {
        binding.btnTestConnection.isEnabled = false
        binding.tvPingResult.text = "Testing $label..."
        binding.viewStatusDot.backgroundTintList = ColorStateList.valueOf(Color.parseColor("#3B82F6"))

        lifecycleScope.launch {
            val startTime = System.currentTimeMillis()
            val result = withContext(Dispatchers.IO) {
                try {
                    val url = "https://generativelanguage.googleapis.com/v1beta/models?key=$apiKey"
                    val request = Request.Builder().url(url).build()
                    testHttpClient.newCall(request).execute().use { response ->
                        val duration = System.currentTimeMillis() - startTime
                        if (response.isSuccessful) Pair(true, duration) else Pair(false, response.code.toLong())
                    }
                } catch (_: Exception) {
                    Pair(false, -1L)
                }
            }
            renderTestResult(label, result.first, result.second)
        }
    }

    private fun testBearerModelsEndpoint(providerLabel: String, url: String, apiKey: String) {
        binding.btnTestConnection.isEnabled = false
        binding.tvPingResult.text = "Testing $providerLabel..."
        binding.viewStatusDot.backgroundTintList = ColorStateList.valueOf(Color.parseColor("#3B82F6"))

        lifecycleScope.launch {
            val startTime = System.currentTimeMillis()
            val result = withContext(Dispatchers.IO) {
                try {
                    val request = Request.Builder()
                        .url(url)
                        .header("Authorization", "Bearer $apiKey")
                        .build()
                    testHttpClient.newCall(request).execute().use { response ->
                        val duration = System.currentTimeMillis() - startTime
                        if (response.isSuccessful) Pair(true, duration) else Pair(false, response.code.toLong())
                    }
                } catch (_: Exception) {
                    Pair(false, -1L)
                }
            }
            renderTestResult(providerLabel, result.first, result.second)
        }
    }

    private fun renderTestResult(label: String, ok: Boolean, metric: Long) {
        binding.btnTestConnection.isEnabled = true
        if (ok) {
            binding.tvPingResult.text = "$label: ${metric}ms • OK"
            binding.tvLiveStatus.text = "$label CONNECTED • HANDSHAKE OK"
            binding.viewStatusDot.backgroundTintList = ColorStateList.valueOf(Color.parseColor("#22C55E"))
            Snackbar.make(binding.root, "$label verified! Ping: ${metric}ms", Snackbar.LENGTH_LONG).show()
        } else {
            binding.tvPingResult.text = if (metric == -1L) "Network Timeout" else "HTTP $metric Error"
            binding.tvLiveStatus.text = "FAILED • CHECK $label KEY"
            binding.viewStatusDot.backgroundTintList = ColorStateList.valueOf(Color.parseColor("#EF4444"))
            Snackbar.make(binding.root, "$label connection failed.", Snackbar.LENGTH_LONG).show()
        }
    }

    private fun saveAndApply() {
        val gKey1 = binding.etApiKey.text?.toString()?.trim().orEmpty()
        val customEp = binding.etCustomEndpoint.text?.toString()?.trim().orEmpty()

        val selectedModel = when (binding.rgModelGroup.checkedRadioButtonId) {
            binding.rbModelFlash20.id -> GeminiConstants.MODEL_3_8_LIVE
            binding.rbModelFlash15.id -> GeminiConstants.MODEL_3_1_FLASH_AGENT
            else -> GeminiConstants.MODEL_3_1_FLASH
        }

        preferences.setProviderKeySlot("gemini", 0, gKey1)
        preferences.aiModel = selectedModel
        preferences.customEndpoint = customEp
        preferences.preferredProviderMode = selectedRoutingMode
        preferences.edgeTtsEnabled = edgeTtsEnabledState
        preferences.edgeTtsVoice = selectedEdgeVoice

        val allSpecs = listOf(geminiExtraSlotsSpec) + mainProviderBoxes + freeProviderBoxes
        for (spec in allSpecs) {
            for (slotIdx in spec.slotRange) {
                val value = slotInputs["${spec.providerId}#$slotIdx"]?.text?.toString()?.trim().orEmpty()
                preferences.setProviderKeySlot(spec.providerId, slotIdx, value)
            }
            spec.extraSetter?.let { setter ->
                val extraVal = extraInputs[spec.providerId]?.text?.toString()?.trim().orEmpty()
                setter(extraVal)
            }
        }

        com.jarvis.assistant.background.JarvisConversationService.clearLiveError()
        com.jarvis.assistant.background.JarvisConversationService.restartSession()

        val totalKeys = MultiProviderAiRouter.countTotalSavedKeys(preferences)
        val activeApis = MultiProviderAiRouter.countConfiguredProviders(preferences)
        Toast.makeText(
            this,
            "Saved $totalKeys key(s) across $activeApis provider(s) in separate slots!",
            Toast.LENGTH_SHORT
        ).show()
        finish()
    }

    private fun routingModeLabel(mode: String): String {
        return routingModeOptions.firstOrNull { it.first == mode }?.second
            ?: routingModeOptions.first().second
    }

    private fun edgeVoiceLabel(voiceId: String): String {
        return EdgeNeuralTtsEngine.SUPPORTED_VOICES.firstOrNull { it.first == voiceId }?.second
            ?: EdgeNeuralTtsEngine.SUPPORTED_VOICES.first().second
    }

    private fun readClipboardText(): String {
        val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return ""
        val clip = clipboard.primaryClip
        if (clip == null || clip.itemCount == 0) return ""
        val item = clip.getItemAt(0) ?: return ""
        return item.coerceToText(this)?.toString()?.trim().orEmpty()
    }

    private fun resolveAttrColor(attrRes: Int, fallback: Int): Int {
        val tv = TypedValue()
        return if (theme.resolveAttribute(attrRes, tv, true)) tv.data else fallback
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
