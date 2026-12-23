package com.jarvis.assistant.ui.settings

import android.content.ClipboardManager
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.widget.SwitchCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import com.google.android.material.button.MaterialButton
import com.google.android.material.textfield.TextInputEditText
import com.google.android.material.textfield.TextInputLayout
import com.jarvis.assistant.JarvisApp
import com.jarvis.assistant.R
import com.jarvis.assistant.automation.pc.PcCompanionBridge
import com.jarvis.assistant.automation.secretary.JarvisSecretaryManager
import com.jarvis.assistant.network.McpClientManager
import com.jarvis.assistant.network.McpServerConfig
import com.jarvis.assistant.security.IntruderDefenseManager
import com.jarvis.assistant.util.ThemeManager
import kotlinx.coroutines.launch

/**
 * Native JARVIS-themed Settings Screen for:
 *  1. Connecting & Syncing Model Context Protocol (MCP) Servers (Streamable HTTP & SSE)
 *  2. Configuring Windows / Mac / Linux PC Companion Remote Bridge (Wi-Fi HTTP + Telegram)
 *  3. Quick Toggles for WhatsApp/Call Auto-Secretary Mode & Anti-Theft Touch Guard
 *
 * Built programmatically using JARVIS's @drawable/bg_jarvis_card & ThemeManager attributes
 * so 100% of original XML layouts remain untouched!
 */
class McpSettingsActivity : AppCompatActivity() {

    private val preferences by lazy { JarvisApp.instance.preferences }
    private lateinit var serversContainer: LinearLayout
    private lateinit var etServerName: TextInputEditText
    private lateinit var etServerUrl: TextInputEditText
    private lateinit var etServerToken: TextInputEditText
    private lateinit var etPcUrl: TextInputEditText
    private lateinit var etPcToken: TextInputEditText
    private lateinit var etTgBotToken: TextInputEditText
    private lateinit var etTgChatId: TextInputEditText

    override fun onCreate(savedInstanceState: Bundle?) {
        ThemeManager.applyTheme(this)
        super.onCreate(savedInstanceState)

        val textPrimary = resolveAttrColor(R.attr.themeTextPrimary, Color.WHITE)
        val textMuted = resolveAttrColor(R.attr.themeTextMuted, Color.LTGRAY)
        val accent = resolveAttrColor(R.attr.themeAccent, Color.parseColor("#38BDF8"))

        val rootScroll = ScrollView(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            isFillViewport = true
        }
        ThemeManager.applyDynamicBackground(rootScroll)

        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(22), dp(18), dp(36))
        }
        rootScroll.addView(content)
        setContentView(rootScroll)

        // Top Bar
        val headerRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(18) }
        }
        headerRow.addView(MaterialButton(
            this,
            null,
            com.google.android.material.R.attr.materialButtonOutlinedStyle
        ).apply {
            text = "← Back"
            isAllCaps = false
            setTextColor(textPrimary)
            strokeColor = ColorStateList.valueOf(textMuted)
            setOnClickListener { finish() }
        })
        headerRow.addView(TextView(this).apply {
            text = "MCP Servers & Iron-Man Hub"
            setTextColor(textPrimary)
            textSize = 18f
            setTypeface(typeface, Typeface.BOLD)
            setPadding(dp(14), 0, 0, 0)
        })
        content.addView(headerRow)

        // Section 1: Add New MCP Server Card
        content.addView(sectionLabel("1. Connect Model Context Protocol (MCP) Server", textMuted))
        content.addView(buildAddMcpCard(textPrimary, textMuted, accent))

        // Section 2: Connected MCP Servers List
        content.addView(sectionLabel("Connected MCP Servers", textMuted))
        serversContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        content.addView(serversContainer)
        refreshMcpServersList(textPrimary, textMuted, accent)

        // Section 3: PC / Laptop Companion Bridge Card
        content.addView(sectionLabel("2. PC / Laptop Remote Control Bridge", textMuted))
        content.addView(buildPcBridgeCard(textPrimary, textMuted, accent))

        // Section 4: Secretary Mode & Anti-Theft Guard Quick Controls
        content.addView(sectionLabel("3. Auto-Secretary & Anti-Theft Touch Guard", textMuted))
        content.addView(buildQuickGuardsCard(textPrimary, textMuted, accent))
    }

    private fun buildAddMcpCard(textPrimary: Int, textMuted: Int, accent: Int): LinearLayout {
        return jarvisCard().apply {
            addView(TextView(this@McpSettingsActivity).apply {
                text = "Add HTTP JSON-RPC or SSE MCP Server"
                setTextColor(textPrimary)
                textSize = 14.5f
                setTypeface(typeface, Typeface.BOLD)
            })
            addView(TextView(this@McpSettingsActivity).apply {
                text = "Works with Zapier MCP, Composio MCP, n8n MCP Trigger, Home Assistant MCP, Cloudflare MCP, or any FastMCP URL."
                setTextColor(textMuted)
                textSize = 11.5f
                setPadding(0, dp(3), 0, dp(10))
            })

            val presetBtn = MaterialButton(
                this@McpSettingsActivity,
                null,
                com.google.android.material.R.attr.materialButtonOutlinedStyle
            ).apply {
                text = "Quick Preset Templates"
                isAllCaps = false
                setTextColor(accent)
                strokeColor = ColorStateList.valueOf(accent)
                setOnClickListener { showMcpPresetsDialog() }
            }
            addView(presetBtn)

            etServerName = createStyledInput("Server Name (e.g. Zapier / n8n / Home)", textPrimary, textMuted, false)
            etServerUrl = createStyledInput("MCP URL (https://.../mcp or https://.../sse)", textPrimary, textMuted, false)
            etServerToken = createStyledInput("Optional Bearer Token / API Key", textPrimary, textMuted, true)

            val btnRow = LinearLayout(this@McpSettingsActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = dp(10) }
            }

            val pasteUrlBtn = MaterialButton(
                this@McpSettingsActivity,
                null,
                com.google.android.material.R.attr.materialButtonOutlinedStyle
            ).apply {
                text = "Paste URL"
                isAllCaps = false
                setTextColor(accent)
                strokeColor = ColorStateList.valueOf(accent)
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                    marginEnd = dp(8)
                }
                setOnClickListener {
                    val clip = readClipboard()
                    if (clip.isNotBlank()) etServerUrl.setText(clip)
                }
            }

            val connectBtn = MaterialButton(this@McpSettingsActivity).apply {
                text = "Connect & Sync Tools"
                isAllCaps = false
                backgroundTintList = ColorStateList.valueOf(accent)
                setTextColor(Color.WHITE)
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1.4f)
                setOnClickListener {
                    val name = etServerName.text?.toString()?.trim().orEmpty().ifEmpty { "MCP Server" }
                    val url = etServerUrl.text?.toString()?.trim().orEmpty()
                    val token = etServerToken.text?.toString()?.trim().orEmpty()
                    if (url.isEmpty()) {
                        Toast.makeText(this@McpSettingsActivity, "Enter MCP Server URL first", Toast.LENGTH_SHORT).show()
                        return@setOnClickListener
                    }
                    isEnabled = false
                    text = "Syncing..."
                    val draft = McpServerConfig(name = name, url = url, authToken = token, enabled = true)
                    lifecycleScope.launch {
                        val syncRes = McpClientManager.connectAndSyncTools(draft)
                        isEnabled = true
                        text = "Connect & Sync Tools"
                        val finalCfg = draft.copy(cachedTools = syncRes.tools)
                        val list = McpClientManager.loadServers(preferences)
                        list.add(finalCfg)
                        McpClientManager.saveServers(preferences, list)
                        etServerName.setText("")
                        etServerUrl.setText("")
                        etServerToken.setText("")
                        Toast.makeText(this@McpSettingsActivity, syncRes.message, Toast.LENGTH_LONG).show()
                        refreshMcpServersList(textPrimary, textMuted, accent)
                    }
                }
            }

            btnRow.addView(pasteUrlBtn)
            btnRow.addView(connectBtn)
            addView(btnRow)
        }
    }

    private fun refreshMcpServersList(textPrimary: Int, textMuted: Int, accent: Int) {
        serversContainer.removeAllViews()
        val servers = McpClientManager.loadServers(preferences)
        if (servers.isEmpty()) {
            serversContainer.addView(jarvisCard().apply {
                addView(TextView(this@McpSettingsActivity).apply {
                    text = "No MCP servers connected yet. Add any MCP endpoint above to give JARVIS external cloud tools."
                    setTextColor(textMuted)
                    textSize = 12.5f
                })
            })
            return
        }

        for (srv in servers) {
            serversContainer.addView(jarvisCard().apply {
                val top = LinearLayout(this@McpSettingsActivity).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                }
                top.addView(TextView(this@McpSettingsActivity).apply {
                    text = "${srv.name} (${srv.cachedTools.size} tools)"
                    setTextColor(textPrimary)
                    textSize = 14f
                    setTypeface(typeface, Typeface.BOLD)
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                })
                top.addView(SwitchCompat(this@McpSettingsActivity).apply {
                    isChecked = srv.enabled
                    setOnCheckedChangeListener { _, checked ->
                        val updated = McpClientManager.loadServers(preferences).map {
                            if (it.id == srv.id) it.copy(enabled = checked) else it
                        }
                        McpClientManager.saveServers(preferences, updated)
                    }
                })
                addView(top)

                addView(TextView(this@McpSettingsActivity).apply {
                    text = srv.url
                    setTextColor(accent)
                    textSize = 11.5f
                    setPadding(0, dp(2), 0, dp(4))
                })

                val toolNames = if (srv.cachedTools.isEmpty()) {
                    "No tools cached yet — tap Sync Tools to refresh."
                } else {
                    "Tools: " + srv.cachedTools.joinToString(", ") { it.name }
                }
                addView(TextView(this@McpSettingsActivity).apply {
                    text = toolNames
                    setTextColor(textMuted)
                    textSize = 11.5f
                })

                val actions = LinearLayout(this@McpSettingsActivity).apply {
                    orientation = LinearLayout.HORIZONTAL
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT
                    ).apply { topMargin = dp(8) }
                }
                actions.addView(MaterialButton(
                    this@McpSettingsActivity,
                    null,
                    com.google.android.material.R.attr.materialButtonOutlinedStyle
                ).apply {
                    text = "Sync Tools"
                    isAllCaps = false
                    textSize = 11.5f
                    setTextColor(accent)
                    strokeColor = ColorStateList.valueOf(accent)
                    setOnClickListener {
                        isEnabled = false
                        lifecycleScope.launch {
                            val res = McpClientManager.connectAndSyncTools(srv)
                            val updated = McpClientManager.loadServers(preferences).map {
                                if (it.id == srv.id && res.success) it.copy(cachedTools = res.tools) else it
                            }
                            McpClientManager.saveServers(preferences, updated)
                            Toast.makeText(this@McpSettingsActivity, res.message, Toast.LENGTH_LONG).show()
                            refreshMcpServersList(textPrimary, textMuted, accent)
                        }
                    }
                })
                actions.addView(MaterialButton(
                    this@McpSettingsActivity,
                    null,
                    com.google.android.material.R.attr.materialButtonOutlinedStyle
                ).apply {
                    text = "Remove"
                    isAllCaps = false
                    textSize = 11.5f
                    setTextColor(Color.parseColor("#EF4444"))
                    strokeColor = ColorStateList.valueOf(Color.parseColor("#EF4444"))
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT
                    ).apply { marginStart = dp(8) }
                    setOnClickListener {
                        val updated = McpClientManager.loadServers(preferences).filterNot { it.id == srv.id }
                        McpClientManager.saveServers(preferences, updated)
                        refreshMcpServersList(textPrimary, textMuted, accent)
                    }
                })
                addView(actions)
            })
        }
    }

    private fun buildPcBridgeCard(textPrimary: Int, textMuted: Int, accent: Int): LinearLayout {
        return jarvisCard().apply {
            addView(TextView(this@McpSettingsActivity).apply {
                text = "JARVIS Desktop Companion (Wi-Fi or Telegram)"
                setTextColor(textPrimary)
                textSize = 14f
                setTypeface(typeface, Typeface.BOLD)
            })
            addView(TextView(this@McpSettingsActivity).apply {
                text = "Run pc_companion/jarvis_pc_server.py on your Windows/Mac/Linux computer to lock PC, open Chrome/VS Code, or send clipboard by voice."
                setTextColor(textMuted)
                textSize = 11.5f
                setPadding(0, dp(2), 0, dp(8))
            })

            etPcUrl = createStyledInput("PC Wi-Fi IP:Port (e.g. http://192.168.1.25:8765)", textPrimary, textMuted, false).apply {
                setText(preferences.pcBridgeUrl)
            }
            etPcToken = createStyledInput("Optional PC Bridge Secret Token", textPrimary, textMuted, true).apply {
                setText(preferences.pcBridgeToken)
            }
            etTgBotToken = createStyledInput("Optional Telegram Bot Token (4G/5G Relay)", textPrimary, textMuted, true).apply {
                setText(preferences.pcTelegramBotToken)
            }
            etTgChatId = createStyledInput("Optional Telegram Chat ID", textPrimary, textMuted, false).apply {
                setText(preferences.pcTelegramChatId)
            }

            val row = LinearLayout(this@McpSettingsActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = dp(10) }
            }

            row.addView(MaterialButton(
                this@McpSettingsActivity,
                null,
                com.google.android.material.R.attr.materialButtonOutlinedStyle
            ).apply {
                text = "Test Ping PC"
                isAllCaps = false
                setTextColor(accent)
                strokeColor = ColorStateList.valueOf(accent)
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(8) }
                setOnClickListener {
                    savePcFields()
                    lifecycleScope.launch {
                        val res = PcCompanionBridge.executePcCommand(preferences, "ping", "")
                        Toast.makeText(this@McpSettingsActivity, res.optString("message"), Toast.LENGTH_LONG).show()
                    }
                }
            })

            row.addView(MaterialButton(this@McpSettingsActivity).apply {
                text = "Save PC Bridge"
                isAllCaps = false
                backgroundTintList = ColorStateList.valueOf(accent)
                setTextColor(Color.WHITE)
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                setOnClickListener {
                    savePcFields()
                    Toast.makeText(this@McpSettingsActivity, "PC Bridge settings saved!", Toast.LENGTH_SHORT).show()
                }
            })

            addView(row)
        }
    }

    private fun buildQuickGuardsCard(textPrimary: Int, textMuted: Int, @Suppress("UNUSED_PARAMETER") accent: Int): LinearLayout {
        return jarvisCard().apply {
            val secRow = LinearLayout(this@McpSettingsActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }
            secRow.addView(TextView(this@McpSettingsActivity).apply {
                text = "WhatsApp & Call Auto-Secretary Mode"
                setTextColor(textPrimary)
                textSize = 13.5f
                setTypeface(typeface, Typeface.BOLD)
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            })
            secRow.addView(SwitchCompat(this@McpSettingsActivity).apply {
                isChecked = preferences.isSecretaryModeEnabled
                setOnCheckedChangeListener { _, checked ->
                    JarvisSecretaryManager.manageSecretaryMode(this@McpSettingsActivity, if (checked) "on" else "off")
                }
            })
            addView(secRow)

            addView(TextView(this@McpSettingsActivity).apply {
                text = "Auto-replies politely on WhatsApp/Telegram/SMS when you are busy or driving, and records a full summary."
                setTextColor(textMuted)
                textSize = 11.5f
                setPadding(0, dp(2), 0, dp(12))
            })

            val guardRow = LinearLayout(this@McpSettingsActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }
            guardRow.addView(TextView(this@McpSettingsActivity).apply {
                text = "Anti-Theft 'Touch My Phone' Guard"
                setTextColor(textPrimary)
                textSize = 13.5f
                setTypeface(typeface, Typeface.BOLD)
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            })
            guardRow.addView(SwitchCompat(this@McpSettingsActivity).apply {
                isChecked = preferences.isIntruderGuardArmed
                setOnCheckedChangeListener { _, checked ->
                    val res = IntruderDefenseManager.manageSecurityGuard(
                        this@McpSettingsActivity,
                        if (checked) "arm" else "disarm"
                    )
                    Toast.makeText(this@McpSettingsActivity, res.optString("message"), Toast.LENGTH_SHORT).show()
                }
            })
            addView(guardRow)

            addView(TextView(this@McpSettingsActivity).apply {
                text = "Snaps a silent front-camera intruder photo and plays emergency siren if your phone is picked up."
                setTextColor(textMuted)
                textSize = 11.5f
                setPadding(0, dp(2), 0, dp(12))
            })

            val lockWakeRow = LinearLayout(this@McpSettingsActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }
            lockWakeRow.addView(TextView(this@McpSettingsActivity).apply {
                text = "'Hey Jarvis' Lock-Screen Wake & Unlock"
                setTextColor(textPrimary)
                textSize = 13.5f
                setTypeface(typeface, Typeface.BOLD)
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            })
            lockWakeRow.addView(SwitchCompat(this@McpSettingsActivity).apply {
                isChecked = preferences.isVoiceLockscreenWakeEnabled
                setOnCheckedChangeListener { _, checked ->
                    preferences.isVoiceLockscreenWakeEnabled = checked
                }
            })
            addView(lockWakeRow)

            val quickStopBtn = MaterialButton(
                this@McpSettingsActivity,
                null,
                com.google.android.material.R.attr.materialButtonOutlinedStyle
            ).apply {
                text = "Stop MemoryScreen & Pro Gaming Engine"
                isAllCaps = false
                setTextColor(accent)
                strokeColor = ColorStateList.valueOf(accent)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = dp(10) }
                setOnClickListener {
                    com.jarvis.assistant.vision.MemoryScreenRecorder.stopRecording(preferences)
                    com.jarvis.assistant.gaming.JarvisProGamingEngine.stopAllEsportsSubsystems(
                        this@McpSettingsActivity,
                        "Stopped from Power Hub"
                    )
                    com.jarvis.assistant.gaming.ClutchHighlightClipper.stopBuffer()
                    com.jarvis.assistant.network.LocalWifiFileDropServer.stopServer()
                    com.jarvis.assistant.automation.PomodoroBioGuardian.stopAll()
                    com.jarvis.assistant.security.AntiTheftPocketChargerGuard.disarmAll(this@McpSettingsActivity)
                    com.jarvis.assistant.vision.LiveScreenCoachManager.stopCoach()
                    Toast.makeText(this@McpSettingsActivity, "All background guards, servers, Coach & Esports loops halted.", Toast.LENGTH_SHORT).show()
                }
            }
            addView(quickStopBtn)
        }
    }

    private fun showMcpPresetsDialog() {
        val presets = listOf(
            Triple("n8n MCP Server", "https://your-n8n-domain.app/mcp/jarvis", ""),
            Triple("Zapier MCP", "https://actions.zapier.com/mcp/YOUR_KEY/sse", ""),
            Triple("Composio MCP", "https://mcp.composio.dev/YOUR_APP/sse", ""),
            Triple("Home Assistant MCP", "http://192.168.1.50:8123/mcp_server/sse", ""),
            Triple("Local Python FastMCP", "http://192.168.1.25:8000/mcp", "")
        )
        AlertDialog.Builder(this)
            .setTitle("Choose MCP Server Template")
            .setItems(presets.map { it.first }.toTypedArray()) { _, which ->
                val p = presets[which]
                etServerName.setText(p.first)
                etServerUrl.setText(p.second)
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun savePcFields() {
        preferences.pcBridgeUrl = etPcUrl.text?.toString()?.trim().orEmpty()
        preferences.pcBridgeToken = etPcToken.text?.toString()?.trim().orEmpty()
        preferences.pcTelegramBotToken = etTgBotToken.text?.toString()?.trim().orEmpty()
        preferences.pcTelegramChatId = etTgChatId.text?.toString()?.trim().orEmpty()
    }

    private fun LinearLayout.createStyledInput(
        hintText: String,
        textPrimary: Int,
        textMuted: Int,
        isSecret: Boolean
    ): TextInputEditText {
        val til = TextInputLayout(this@McpSettingsActivity).apply {
            boxBackgroundMode = TextInputLayout.BOX_BACKGROUND_OUTLINE
            val r = dp(10).toFloat()
            setBoxCornerRadii(r, r, r, r)
            hint = hintText
            if (isSecret) endIconMode = TextInputLayout.END_ICON_PASSWORD_TOGGLE
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(8) }
        }
        val et = TextInputEditText(til.context).apply {
            setTextColor(textPrimary)
            setHintTextColor(textMuted)
            textSize = 12.5f
            maxLines = 1
            inputType = if (isSecret) {
                InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            } else {
                InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            }
        }
        til.addView(et)
        addView(til)
        return et
    }

    private fun jarvisCard(): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = ContextCompat.getDrawable(this@McpSettingsActivity, R.drawable.bg_jarvis_card)
            setPadding(dp(18), dp(16), dp(18), dp(16))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(16) }
        }
    }

    private fun sectionLabel(title: String, muted: Int): TextView {
        return TextView(this).apply {
            text = title
            setTextColor(muted)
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

    private fun readClipboard(): String {
        val cb = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return ""
        val clip = cb.primaryClip
        if (clip == null || clip.itemCount == 0) return ""
        return clip.getItemAt(0)?.coerceToText(this)?.toString()?.trim().orEmpty()
    }

    private fun resolveAttrColor(attrRes: Int, fallback: Int): Int {
        val tv = TypedValue()
        return if (theme.resolveAttribute(attrRes, tv, true)) tv.data else fallback
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()
}
