package com.jarvis.assistant.network

import android.util.Base64
import android.util.Log
import com.jarvis.assistant.data.model.*
import kotlinx.coroutines.*
import okhttp3.*
import okio.ByteString
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

class GeminiLiveWebSocket(
    private val apiKey: String,
    private val model: String,
    private val voiceName: String,
    private val systemPrompt: String,
    private val listener: Listener,
    private val customEndpoint: String = ""
) {
    interface Listener {
        fun onConnectionStateChanged(status: String)
        fun onAudioDataReceived(pcmData: ByteArray)
        fun onAssistantTextReceived(textChunk: String)
        fun onUserTextReceived(textChunk: String)
        fun onInterrupted()
        fun onTurnCompleted()
        fun onError(message: String, isFatal: Boolean = false, errorCode: String? = null)
        fun onToolCall(callId: String, name: String, args: JSONObject)
    }

    companion object {
        private const val TAG = "GeminiLiveWebSocket"
        // Shared OkHttpClient across all sessions — reuses connection pool, DNS cache, and TLS sessions
        private val sharedClient = OkHttpClient.Builder()
            .readTimeout(0, TimeUnit.MILLISECONDS)
            .connectTimeout(5, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .pingInterval(60, TimeUnit.SECONDS)
            .build()

        private val NOOP_LISTENER = object : Listener {
            override fun onConnectionStateChanged(status: String) {}
            override fun onAudioDataReceived(pcmData: ByteArray) {}
            override fun onAssistantTextReceived(textChunk: String) {}
            override fun onUserTextReceived(textChunk: String) {}
            override fun onInterrupted() {}
            override fun onTurnCompleted() {}
            override fun onError(message: String, isFatal: Boolean, errorCode: String?) {}
            override fun onToolCall(callId: String, name: String, args: JSONObject) {}
        }

        fun createSharedFunctionDeclarations(): JSONArray {
            return GeminiLiveWebSocket("", "", "", "", NOOP_LISTENER).buildJarvisFunctionDeclarations()
        }
    }

    private val client = sharedClient

    private var activeModel: String = when (model.trim()) {
        "models/gemini-3.8-live", GeminiConstants.MODEL_3_8_LIVE -> GeminiConstants.MODEL_3_8_LIVE
        "models/gemini-3.1-flash-agent" -> GeminiConstants.MODEL_3_1_FLASH
        GeminiConstants.MODEL_3_1_FLASH_AGENT -> GeminiConstants.MODEL_3_1_FLASH_AGENT
        else -> if (model.isNotBlank()) model.trim() else GeminiConstants.DEFAULT_MODEL
    }

    private var webSocket: WebSocket? = null
    private val isConnected = AtomicBoolean(false)
    private val isSetupComplete = AtomicBoolean(false)
    private val isManuallyStopped = AtomicBoolean(false)
    private var coroutineScope: CoroutineScope? = null

    private var sessionRenewalJob: Job? = null
    private var reconnectJob: Job? = null
    private val reconnectAttempts = AtomicInteger(0)
    var promptProvider: (() -> String)? = null

    fun isSessionReady(): Boolean = isConnected.get() && isSetupComplete.get()

    fun connect(scope: CoroutineScope) {
        coroutineScope = scope
        isManuallyStopped.set(false)
        reconnectAttempts.set(0)
        initiateConnection()
    }

    private fun resolveWebSocketUrl(): String {
        val ep = customEndpoint.trim()
        if (ep.startsWith("wss://", ignoreCase = true) || ep.startsWith("ws://", ignoreCase = true)) {
            return if (ep.contains("key=")) ep else if (ep.contains("?")) "$ep&key=$apiKey" else "$ep?key=$apiKey"
        }
        return "${GeminiConstants.WS_BASE_URL}?key=$apiKey"
    }

    private fun initiateConnection() {
        if (apiKey.isBlank()) {
            Log.e(TAG, "Gemini API Key is empty. Aborting connection.")
            listener.onError("Gemini API Key is missing. Please configure it in Settings.", isFatal = true, errorCode = "API_KEY_MISSING")
            listener.onConnectionStateChanged("OFFLINE")
            return
        }

        listener.onConnectionStateChanged("CONNECTING...")

        try {
            val url = resolveWebSocketUrl()
            val request = Request.Builder()
                .url(url)
                .build()

            webSocket = client.newWebSocket(request, object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    Log.d(TAG, "WebSocket connected to Gemini Live. Sending BidiSetup...")
                    isConnected.set(true)
                    isSetupComplete.set(false)
                    listener.onConnectionStateChanged("CONFIGURING...")
                    // Send setup message FIRST before enabling audio streaming
                    sendSetupMessage(webSocket)
                }

                override fun onMessage(webSocket: WebSocket, text: String) {
                    handleIncomingMessage(text)
                }

                override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                    handleIncomingMessage(bytes.utf8())
                }

                override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                    Log.d(TAG, "WebSocket closing: $code / $reason")
                    webSocket.close(1000, null)
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    Log.d(TAG, "WebSocket closed: $code / $reason")
                    isConnected.set(false)
                    isSetupComplete.set(false)
                    stopTimers()

                    val isApiKeyError = reason.contains("API_KEY_INVALID", ignoreCase = true) ||
                                       reason.contains("API key not valid", ignoreCase = true) ||
                                       reason.contains("API key", ignoreCase = true) ||
                                       reason.contains("key invalid", ignoreCase = true)
                    if (isApiKeyError) {
                        Log.e(TAG, "Gemini rejected session due to invalid API key (code=$code, reason=$reason)")
                        listener.onError("Invalid API Key: Google rejected the key. Please verify your Gemini API key in Settings.", isFatal = true, errorCode = "API_KEY_INVALID")
                        listener.onConnectionStateChanged("ERROR • INVALID KEY")
                        return
                    }

                    val isQuotaError = reason.contains("RESOURCE_EXHAUSTED", ignoreCase = true) ||
                                       reason.contains("quota", ignoreCase = true)
                    if (isQuotaError) {
                        Log.w(TAG, "Gemini rate-limited or quota exhausted (code=$code, reason=$reason).")
                        listener.onError("Gemini API Quota Exhausted ($reason)", isFatal = false, errorCode = "QUOTA_EXCEEDED")
                        listener.onConnectionStateChanged("COOLDOWN • RETRYING")
                        scheduleReconnect(minDelayMs = 6000L)
                        return
                    }

                    if (code == 1008) {
                        val isModelError = reason.contains("BidiGenerateContent", ignoreCase = true) ||
                                           reason.contains("not found", ignoreCase = true) ||
                                           reason.contains("not supported", ignoreCase = true)
                        if (isModelError) {
                            val nextFallback = when (activeModel) {
                                GeminiConstants.MODEL_3_1_FLASH -> GeminiConstants.MODEL_3_8_LIVE
                                GeminiConstants.MODEL_3_8_LIVE -> GeminiConstants.MODEL_3_1_FLASH_AGENT
                                else -> null
                            }
                            if (nextFallback != null) {
                                Log.w(TAG, "Model $activeModel rejected by Gemini ($reason). Auto-falling back to $nextFallback")
                                activeModel = nextFallback
                                listener.onConnectionStateChanged("RECONNECTING...")
                                scheduleReconnect()
                                return
                            }
                        }
                        listener.onError("Gemini setup was rejected: $reason", isFatal = true, errorCode = "SETUP_REJECTED")
                        listener.onConnectionStateChanged("OFFLINE")
                    } else if (!isManuallyStopped.get()) {
                        listener.onConnectionStateChanged("RECONNECTING...")
                        scheduleReconnect()
                    } else {
                        listener.onConnectionStateChanged("OFFLINE")
                    }
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    val code = response?.code ?: 0
                    val responseBody = try { response?.body?.string() } catch (_: Exception) { null }
                    val errorMsg = t.message ?: "WebSocket connection failure"
                    Log.e(TAG, "WebSocket failure: code=$code, errorMsg=$errorMsg, body=$responseBody", t)
                    isConnected.set(false)
                    isSetupComplete.set(false)
                    stopTimers()

                    val isApiKeyError = code == 400 || code == 401 || code == 403 ||
                            errorMsg.contains("400") || errorMsg.contains("403") || errorMsg.contains("401") ||
                            errorMsg.contains("API_KEY_INVALID", ignoreCase = true) ||
                            errorMsg.contains("API key not valid", ignoreCase = true) ||
                            (responseBody?.contains("API_KEY_INVALID", ignoreCase = true) == true) ||
                            (responseBody?.contains("API key not valid", ignoreCase = true) == true)

                    val isQuotaError = code == 429 ||
                            errorMsg.contains("429") ||
                            errorMsg.contains("RESOURCE_EXHAUSTED", ignoreCase = true) ||
                            errorMsg.contains("quota", ignoreCase = true) ||
                            (responseBody?.contains("RESOURCE_EXHAUSTED", ignoreCase = true) == true)

                    if (isApiKeyError) {
                        Log.e(TAG, "Fatal failure: Invalid API Key (HTTP $code: $errorMsg)")
                        listener.onError("Invalid API Key: Google rejected the key. Please verify your Gemini API key in Settings.", isFatal = true, errorCode = "API_KEY_INVALID")
                        listener.onConnectionStateChanged("ERROR • INVALID KEY")
                        return
                    }

                    if (isQuotaError) {
                        Log.w(TAG, "Quota / rate limit hit (HTTP $code: $errorMsg). Retrying in cooldown...")
                        listener.onError("Gemini API Quota Exhausted (HTTP $code: $errorMsg)", isFatal = false, errorCode = "QUOTA_EXCEEDED")
                        listener.onConnectionStateChanged("COOLDOWN • RETRYING")
                        scheduleReconnect(minDelayMs = 6000L)
                        return
                    }

                    if (!isManuallyStopped.get()) {
                        listener.onError("Connection lost: $errorMsg. Retrying...", isFatal = false, errorCode = "CONNECTION_ERROR")
                        scheduleReconnect()
                    } else {
                        listener.onConnectionStateChanged("OFFLINE")
                    }
                }
            })
        } catch (e: Exception) {
            Log.e(TAG, "Error initiating WebSocket connection: ${e.message}", e)
            listener.onError("Connection failed: ${e.message}", isFatal = true, errorCode = "CONNECTION_FAILED")
            listener.onConnectionStateChanged("OFFLINE")
        }
    }

    private fun sendSetupMessage(ws: WebSocket) {
        val effectivePrompt = systemPrompt
        val setup = JSONObject().apply {
            put("setup", JSONObject().apply {
                put("model", activeModel)
                put("system_instruction", JSONObject().apply {
                    put("parts", JSONArray().put(JSONObject().put("text", effectivePrompt)))
                })
                put("generation_config", JSONObject().apply {
                    put("response_modalities", JSONArray().put("AUDIO"))
                    put("speech_config", JSONObject().apply {
                        put("voice_config", JSONObject().apply {
                            put("prebuilt_voice_config", JSONObject().apply {
                                put("voice_name", voiceName)
                            })
                        })
                    })
                    put("temperature", 0.6)
                    // Gemini 2.5 Flash native audio has thinking enabled by default (budget=2048),
                    // which causes a 2-3 second delay before generating speech.
                    // Setting thinking_budget to 0 disables chain-of-thought, yielding instant (<1s) conversational response.
                    if (activeModel.contains("2.5")) {
                        put("thinking_config", JSONObject().apply {
                            put("thinking_budget", 0)
                        })
                    }
                })
                put("input_audio_transcription", JSONObject())
                put("output_audio_transcription", JSONObject())
                put("tools", JSONArray().put(JSONObject().apply {
                    put("functionDeclarations", buildJarvisFunctionDeclarations())
                }))
            })
        }
        val json = setup.toString()
        Log.d(TAG, "Sending BidiSetup payload to Gemini Live with tools")
        ws.send(json)
    }

    internal fun buildJarvisFunctionDeclarations(): JSONArray = JSONArray().apply {
                        // 1. open_app
                        put(JSONObject().apply {
                            put("name", "open_app")
                            put("description", "Opens an app installed on the user's phone, e.g. YouTube, WhatsApp, Camera, Settings. If multiple instances exist, app_number specifies 1 or 2.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("app_name", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "The name of the app to open (e.g. \"YouTube\", \"WhatsApp\", \"Instagram\").")
                                    })
                                    put("app_number", JSONObject().apply {
                                        put("type", "INTEGER")
                                        put("description", "Optional 1-based index (1 or 2) when opening a dual/cloned app instance.")
                                    })
                                })
                                put("required", JSONArray().put("app_name"))
                            })
                        })

                        // 2. open_website
                        put(JSONObject().apply {
                            put("name", "open_website")
                            put("description", "Opens one or more websites/URLs in Google Chrome in separate tabs. Use whenever the user asks to open a website, visit a URL, or open multiple websites/URLs in different tabs (e.g. \"open github.com and names21st.dev in different tabs\", \"open website google.com\", \"open vercel.com\").")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("urls", JSONObject().apply {
                                        put("type", "ARRAY")
                                        put("description", "Array of website URLs or domain names to open, each in its own tab (e.g. [\"github.com\", \"names21st.dev\"]).")
                                        put("items", JSONObject().apply { put("type", "STRING") })
                                    })
                                    put("query", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Optional string containing the website URL(s) or query.")
                                    })
                                })
                            })
                        })

                        // 3. search_in_chrome
                        put(JSONObject().apply {
                            put("name", "search_in_chrome")
                            put("description", "Opens Google Chrome and searches for a topic/question, or opens a website URL in a tab (e.g. \"search xyz in Chrome\", \"google xyz\").")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("query", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Query or topic to search in Google Chrome, or website URL.")
                                    })
                                })
                                put("required", JSONArray().put("query"))
                            })
                        })

                        // 4. search_and_play_youtube
                        put(JSONObject().apply {
                            put("name", "search_and_play_youtube")
                            put("description", "Searches YouTube and IMMEDIATELY OPENS AND PLAYS the requested video or song. Use whenever the user directly commands you to PLAY a video or song (e.g. \"play Tum Hi Ho\", \"play Believer on YouTube\", \"play XYZ song or youtube\", \"YouTube pe Arijit Singh chalao\", \"Jarvis video play karo\"). CRITICAL RULE: If the user says 'play', ALWAYS use search_and_play_youtube, NEVER use search_youtube. STRICT PROHIBITION: NEVER use this tool when the user is casually conversing or humming without an explicit play command.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("query", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "What video/song to search for and immediately play, e.g. \"Tum Hi Ho Arijit Singh\".")
                                    })
                                })
                                put("required", JSONArray().put("query"))
                            })
                        })

                        // 5. search_youtube
                        put(JSONObject().apply {
                            put("name", "search_youtube")
                            put("description", "Opens YouTube and searches for a topic/query, displaying the SEARCH RESULTS SCREEN ONLY WITHOUT auto-playing or tapping any video. Use ONLY when the user explicitly asks to SEARCH on YouTube without asking to play (e.g. \"search this on YouTube\", \"YouTube pe search karo xyz\", \"search Python tutorial on YouTube\"). NEVER use this tool when the user says to play a video or song.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("query", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "The query/topic to search on YouTube, e.g. \"Python tutorial\", \"latest news\".")
                                    })
                                })
                                put("required", JSONArray().put("query"))
                            })
                        })

                        // 6. youtube_accessibility_action
                        put(JSONObject().apply {
                            put("name", "youtube_accessibility_action")
                            put("description", "Performs an in-app YouTube action using accessibility: skipping an ad ('skip_ad'), liking the video ('like'), subscribing to the channel ('subscribe'), opening the channel ('open_channel'), or toggling fullscreen ('fullscreen').")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().apply {
                                        put("type", "STRING")
                                        put("enum", JSONArray().apply {
                                            put("skip_ad"); put("like"); put("subscribe"); put("open_channel"); put("fullscreen"); put("click_first")
                                        })
                                    })
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 7. media_playback_control
                        put(JSONObject().apply {
                            put("name", "media_playback_control")
                            put("description", "Controls whatever video/audio is currently playing (e.g. YouTube): play, pause, next, previous, stop.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().apply {
                                        put("type", "STRING")
                                        put("enum", JSONArray().apply {
                                            put("play"); put("pause"); put("next"); put("previous"); put("stop")
                                        })
                                    })
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 8. send_whatsapp_message
                        put(JSONObject().apply {
                            put("name", "send_whatsapp_message")
                            put("description", "Opens WhatsApp and queues sending a text to a named contact (e.g. \"message Rahul that I will be late\"). The tool response distinguishes opening/queuing from a verified send; inspect the current chat before claiming the message was sent. If 2 WhatsApp apps exist and app_number is not specified, ask the user which one.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("recipient_name", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Name of the contact as spoken by the user (e.g. \"Rahul\", \"Priya\", \"Dad\").")
                                    })
                                    put("message", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "The text message content to send to the recipient.")
                                    })
                                    put("app_number", JSONObject().apply {
                                        put("type", "INTEGER")
                                        put("description", "Optional 1-based index (1 or 2) if dual WhatsApp is installed.")
                                    })
                                    put("confirmed", JSONObject().apply {
                                        put("type", "BOOLEAN")
                                        put("description", "True if user already confirmed sending.")
                                    })
                                })
                                put("required", JSONArray().apply { put("recipient_name"); put("message") })
                            })
                        })

                        // 9. whatsapp_call
                        put(JSONObject().apply {
                            put("name", "whatsapp_call")
                            put("description", "Initiates a WhatsApp voice call or WhatsApp video call to a contact (e.g. \"WhatsApp call Mom\", \"WhatsApp video call Rahul\").")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("recipient_name", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Name of the contact to call as spoken by the user.")
                                    })
                                    put("call_type", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "\"voice\" for voice call or \"video\" for video call.")
                                    })
                                    put("app_number", JSONObject().apply {
                                        put("type", "INTEGER")
                                        put("description", "Optional 1-based index (1 or 2) if dual WhatsApp is installed.")
                                    })
                                    put("confirmed", JSONObject().apply {
                                        put("type", "BOOLEAN")
                                        put("description", "True if user already confirmed calling.")
                                    })
                                })
                                put("required", JSONArray().apply { put("recipient_name"); put("call_type") })
                            })
                        })

                        // 10. call_contact
                        put(JSONObject().apply {
                            put("name", "call_contact")
                            put("description", "Places a standard phone call to a saved contact by spoken name, e.g. \"call mom\", \"call Rahul\", \"phone Dad\".")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("contact_name", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "The contact's name as the user said it, e.g. \"mom\", \"Rahul\".")
                                    })
                                })
                                put("required", JSONArray().put("contact_name"))
                            })
                        })

                        // 11. set_volume
                        put(JSONObject().apply {
                            put("name", "set_volume")
                            put("description", "Adjusts media volume on device. Supports relative commands ('increase', 'decrease') or exact level ('set').")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Action to perform: 'increase', 'decrease', or 'set'.")
                                    })
                                    put("percentage", JSONObject().apply {
                                        put("type", "INTEGER")
                                        put("description", "Target percentage level from 0 to 100 if specified.")
                                    })
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 12. set_brightness
                        put(JSONObject().apply {
                            put("name", "set_brightness")
                            put("description", "Adjusts screen brightness on device. Supports relative commands ('increase', 'decrease') or exact level ('set').")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Action to perform: 'increase', 'decrease', or 'set'.")
                                    })
                                    put("percentage", JSONObject().apply {
                                        put("type", "INTEGER")
                                        put("description", "Target percentage level from 0 to 100 if specified.")
                                    })
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 13. builtin_chrome_search
                        put(JSONObject().apply {
                            put("name", "builtin_chrome_search")
                            put("description", "Performs invisible, background web research using JARVIS's built-in Chrome engine. Use whenever the user asks a question, topic, real-time factual query, news, weather, or live information that you don't know off-hand.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("query", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Search query or topic to look up on the web.")
                                    })
                                })
                                put("required", JSONArray().put("query"))
                            })
                        })

                        // 14. go_to_background
                        put(JSONObject().apply {
                            put("name", "go_to_background")
                            put("description", "Sends JARVIS to the background, minimizes the app to the home screen, and enters standby wake-word listening. Use immediately whenever user says 'go to background', 'go background', 'minimize', 'close', 'background me jao', 'go to home screen', 'go to sleep', or 'enter standby'.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject())
                            })
                        })

                        // 15. set_flashlight
                        put(JSONObject().apply {
                            put("name", "set_flashlight")
                            put("description", "Turns the phone's torch or flashlight on or off. ALWAYS call this tool unconditionally whenever the user commands to turn on, enable, turn off, or disable the torch/flashlight (e.g. \"turn on flash lite\", \"turn on flashlight\", \"turn off flashlight\", \"torch on\", \"torch off\", \"torch chalu karo\", \"torch band karo\"). NEVER claim it is already on or off without calling this tool.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("enabled", JSONObject().apply {
                                        put("type", "BOOLEAN")
                                        put("description", "True to turn on the torch/flashlight, false to turn it off.")
                                    })
                                })
                                put("required", JSONArray().put("enabled"))
                            })
                        })

                        // 16. click_ui_element
                        put(JSONObject().apply {
                            put("name", "click_ui_element")
                            put("description", "Clicks or toggles a specific UI button, switch, link, icon, tab, or element. Prefer a unique current element_id or target_name. When Screen Share is active, normalized coordinates x/y (0-1000) may be used for a clearly visible unlabeled target; the tool checks the hit target and returns whether a screen change was verified. Never treat a dispatched gesture alone as proof of success.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("target_name", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Label, text, icon name, or description of the UI element to click (e.g., 'Generate', 'Arrow', 'Video', 'Search', 'Install').")
                                    })
                                    put("x", JSONObject().apply {
                                        put("type", "INTEGER")
                                        put("description", "Normalized X coordinate (0-1000) of the visual center of the element on screen.")
                                    })
                                    put("y", JSONObject().apply {
                                        put("type", "INTEGER")
                                        put("description", "Normalized Y coordinate (0-1000) of the visual center of the element on screen.")
                                    })
                                    put("element_id", JSONObject().apply {
                                        put("type", "INTEGER")
                                        put("description", "Optional 1-based element ID if known from current screen state summary.")
                                    })
                                    put("is_toggle", JSONObject().apply {
                                        put("type", "BOOLEAN")
                                        put("description", "True if flipping a toggle switch or checkbox.")
                                    })
                                    put("description", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Additional visual context.")
                                    })
                                })
                                put("required", JSONArray().put("target_name"))
                            })
                        })

                        // 17. type_text
                        put(JSONObject().apply {
                            put("name", "type_text")
                            put("description", "Types text into a grounded input field. The result is successful only when the text is read back from the target; a clipboard paste or dispatched gesture alone is not proof. For Google Flow, use the named prompt field or, only with a confirmed live Screen Share frame, current normalized x/y coordinates of the visible prompt box. Never report text entered unless success=true and verified=true.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("text", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "The exact text query or prompt to type.")
                                    })
                                    put("x", JSONObject().apply {
                                        put("type", "INTEGER")
                                        put("description", "Normalized X coordinate (0-1000) of the text box center on screen.")
                                    })
                                    put("y", JSONObject().apply {
                                        put("type", "INTEGER")
                                        put("description", "Normalized Y coordinate (0-1000) of the text box center on screen.")
                                    })
                                    put("target_input_name", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Optional name or hint of the input field (e.g., 'What do you want to create', 'Search').")
                                    })
                                    put("submit", JSONObject().apply {
                                        put("type", "BOOLEAN")
                                        put("description", "Whether to submit or press enter after typing.")
                                    })
                                })
                                put("required", JSONArray().put("text"))
                            })
                        })

                        // 18. scroll_screen
                        put(JSONObject().apply {
                            put("name", "scroll_screen")
                            put("description", "Scrolls the active screen in a given direction to reveal elements that are offscreen. Supports gentle line-by-line scrolling for inspecting photos and lists.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("direction", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Direction to scroll: 'down', 'up', 'left', or 'right'.")
                                    })
                                    put("distance", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Optional scroll distance: 'small' (gentle line-by-line scroll, moves 1-2 rows at a time with zero fling, mandatory for browsing photos and documents), 'medium' (half screen), or 'large' (full page). Defaults to 'small'.")
                                    })
                                })
                                put("required", JSONArray().put("direction"))
                            })
                        })

                        // 19. press_key
                        put(JSONObject().apply {
                            put("name", "press_key")
                            put("description", "Executes system-level navigation gestures: 'back', 'home', or 'recents'.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("key", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "The system action: 'back', 'home', or 'recents'.")
                                    })
                                })
                                put("required", JSONArray().put("key"))
                            })
                        })

                        // 20. task_completed
                        put(JSONObject().apply {
                            put("name", "task_completed")
                            put("description", "Call this tool only after the user's requested task is visibly confirmed complete. Do not call it right after typing into a search bar; when searching for a chat or file, first open the matching result and verify the resulting screen.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("summary", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Brief summary of what was completed (e.g., 'Opened Bharat's chat on Telegram.').")
                                    })
                                })
                                put("required", JSONArray().put("summary"))
                            })
                        })

                        // 21. inspect_screen
                        put(JSONObject().apply {
                            put("name", "inspect_screen")
                            put("description", "Reads the foreground app, screen title, and accessible UI elements (text, buttons, tabs). This tool returns accessibility text, not a visual image. Only claim live visual access when Screen Share is confirmed active and a recent captured frame has been received. Call when you need current accessible labels or element IDs before interacting, or when the user asks about screen content. Do not use for normal conversation.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject())
                            })
                        })

                        // 22. install_app_play_store
                        put(JSONObject().apply {
                            put("name", "install_app_play_store")
                            put("description", "Searches or opens an app directly on Google Play Store and automatically taps the Install or Update button. Use when the user asks to download or install an app.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("app_name", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "App name (e.g., 'CapCut', 'TikTok', 'Telegram') or Android package name")
                                    })
                                    put("auto_install", JSONObject().apply {
                                        put("type", "BOOLEAN")
                                        put("description", "Whether to automatically tap the Install button (default true)")
                                    })
                                })
                                put("required", JSONArray().put("app_name"))
                            })
                        })

                        // 23. search_inside_app
                        put(JSONObject().apply {
                            put("name", "search_inside_app")
                            put("description", "Performs a direct deep-link search inside popular apps: TikTok, Instagram, Spotify, Google Maps, Play Store, Daraz, Amazon, Reddit, Pinterest, or X/Twitter.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("platform", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Target app/platform: tiktok, instagram, spotify, maps, playstore, daraz, amazon, reddit, pinterest, twitter")
                                    })
                                    put("query", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Search keyword, song, place, or topic")
                                    })
                                })
                                put("required", JSONArray().put("platform").put("query"))
                            })
                        })

                        // 24. control_reels_scroller
                        put(JSONObject().apply {
                            put("name", "control_reels_scroller")
                            put("description", "Controls hands-free scrolling on Instagram Reels, YouTube Shorts, or TikTok. Can start automatic periodic swiping, stop auto-scrolling, or swipe next/previous once.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Action: 'start', 'stop', 'next', or 'previous'")
                                    })
                                    put("interval_seconds", JSONObject().apply {
                                        put("type", "INTEGER")
                                        put("description", "Seconds between automatic swipes when action='start' (default 10)")
                                    })
                                    put("max_count", JSONObject().apply {
                                        put("type", "INTEGER")
                                        put("description", "Maximum videos to auto-scroll (default 25)")
                                    })
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 25. read_live_notifications
                        put(JSONObject().apply {
                            put("name", "read_live_notifications")
                            put("description", "Reads recent live notifications from WhatsApp, Telegram, Instagram, SMS, Gmail, or extracts the latest 4-8 digit verification OTP code.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("filter_app", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Optional app filter such as 'whatsapp', 'instagram', 'messages', or sender name")
                                    })
                                    put("otp_only", JSONObject().apply {
                                        put("type", "BOOLEAN")
                                        put("description", "Set true to extract only the latest verification OTP code")
                                    })
                                    put("open_settings_if_disabled", JSONObject().apply {
                                        put("type", "BOOLEAN")
                                        put("description", "Set true only if user explicitly agreed to open Notification Access settings")
                                    })
                                })
                            })
                        })

                        // 26. send_direct_sms
                        put(JSONObject().apply {
                            put("name", "send_direct_sms")
                            put("description", "Sends a regular cellular SMS text message to a saved contact name or phone number.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("recipient", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Contact name (e.g., 'Ali', 'Mom') or phone number")
                                    })
                                    put("message", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "SMS text message body")
                                    })
                                })
                                put("required", JSONArray().put("recipient").put("message"))
                            })
                        })

                        // 27. control_incoming_call
                        put(JSONObject().apply {
                            put("name", "control_incoming_call")
                            put("description", "Answers an incoming phone call, rejects/ends a call, or toggles speakerphone ON/OFF.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "One of: 'answer', 'reject', 'end', 'speaker_on', 'speaker_off'")
                                    })
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 28. set_alarm_or_timer
                        put(JSONObject().apply {
                            put("name", "set_alarm_or_timer")
                            put("description", "Sets a native Android clock alarm, starts a countdown timer, or opens the alarms list.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("mode", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "'alarm', 'timer', or 'show_alarms'")
                                    })
                                    put("hour", JSONObject().apply {
                                        put("type", "INTEGER")
                                        put("description", "24-hour clock hour (0-23) when mode='alarm'")
                                    })
                                    put("minute", JSONObject().apply {
                                        put("type", "INTEGER")
                                        put("description", "Minute (0-59) when mode='alarm'")
                                    })
                                    put("duration_seconds", JSONObject().apply {
                                        put("type", "INTEGER")
                                        put("description", "Countdown duration in seconds when mode='timer'")
                                    })
                                    put("label", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Alarm or timer label")
                                    })
                                })
                                put("required", JSONArray().put("mode"))
                            })
                        })

                        // 29. device_diagnostics_report
                        put(JSONObject().apply {
                            put("name", "device_diagnostics_report")
                            put("description", "Returns live phone diagnostics: exact battery %, charging state, battery temperature in °C, RAM usage, free/total internal storage, and Wi-Fi/Cellular network status.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject())
                            })
                        })

                        // 30. control_system_modes
                        put(JSONObject().apply {
                            put("name", "control_system_modes")
                            put("description", "Executes system actions: take a screenshot, lock screen, toggle silent/vibrate/ring mode, toggle Do Not Disturb (DND), open Wi-Fi/Bluetooth/Hotspot panels, or copy/read clipboard.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "One of: 'screenshot', 'lock_screen', 'ringer_silent', 'ringer_vibrate', 'ringer_normal', 'dnd_on', 'dnd_off', 'wifi_panel', 'bluetooth_settings', 'hotspot_settings', 'copy_clipboard', 'read_clipboard'")
                                    })
                                    put("value", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Text to copy when action='copy_clipboard'")
                                    })
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 31. manage_todos_and_notes
                        put(JSONObject().apply {
                            put("name", "manage_todos_and_notes")
                            put("description", "Manages the user's persistent JARVIS voice notes and to-do checklist (add, list, complete, delete, clear_all).")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "'add', 'list', 'complete', 'delete', or 'clear_all'")
                                    })
                                    put("content", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Note text to save or keyword to match")
                                    })
                                    put("item_index", JSONObject().apply {
                                        put("type", "INTEGER")
                                        put("description", "Optional 1-based item number for complete/delete")
                                    })
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 32. get_finance_and_currency
                        put(JSONObject().apply {
                            put("name", "get_finance_and_currency")
                            put("description", "Fetches live cryptocurrency prices (BTC, ETH, SOL, BNB, TON, DOGE) or real-time currency exchange rates (USD, PKR, INR, AED, SAR, GBP, EUR).")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("query_type", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "'crypto' or 'currency'")
                                    })
                                    put("symbol_or_from", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Crypto ticker/name (e.g., 'BTC', 'solana') or source currency code (e.g., 'USD')")
                                    })
                                    put("to_currency", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Target currency code such as 'PKR', 'USD', 'INR', 'AED' (default PKR)")
                                    })
                                    put("amount", JSONObject().apply {
                                        put("type", "NUMBER")
                                        put("description", "Amount to convert (default 1.0)")
                                    })
                                })
                                put("required", JSONArray().put("query_type").put("symbol_or_from"))
                            })
                        })

                        // 33. get_prayer_times
                        put(JSONObject().apply {
                            put("name", "get_prayer_times")
                            put("description", "Fetches accurate daily Islamic Namaz / Prayer timings (Fajr, Sunrise, Dhuhr, Asr, Maghrib, Isha) and Hijri date for any city.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("city", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "City name, e.g., 'Lahore', 'Karachi', 'Islamabad', 'Dubai'")
                                    })
                                    put("country", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Country name, e.g., 'Pakistan'")
                                    })
                                })
                            })
                        })

                        // 34. deep_read_website
                        put(JSONObject().apply {
                            put("name", "deep_read_website")
                            put("description", "Fetches and extracts clean readable text from any URL/article in the background without opening Chrome, so you can summarize or answer questions from it.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("url", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Full webpage URL to read")
                                    })
                                })
                                put("required", JSONArray().put("url"))
                            })
                        })

                        // 35. manage_learned_skills
                        put(JSONObject().apply {
                            put("name", "manage_learned_skills")
                            put("description", "Lists, searches, teaches, or deletes learned multi-step automation skills from JARVIS Skill Memory.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "'list', 'match', 'save', or 'delete'")
                                    })
                                    put("goal_or_query", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Task goal name or search query")
                                    })
                                    put("steps_description", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Arrow-separated workflow steps when action='save'")
                                    })
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 36. build_apk_from_zip_github
                        put(JSONObject().apply {
                            put("name", "build_apk_from_zip_github")
                            put("description", "Uploads an Android or Flutter source .zip project from device storage to GitHub and triggers a cloud GitHub Actions APK build.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("zip_path_or_name", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "File name in Downloads or full path to .zip archive")
                                    })
                                    put("github_token", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "GitHub Personal Access Token with repo and workflow scopes")
                                    })
                                    put("repo_name", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Target GitHub repository name (default 'jarvis-cloud-apk-build')")
                                    })
                                })
                                put("required", JSONArray().put("zip_path_or_name").put("github_token"))
                            })
                        })

                        // 37. analyze_camera_view
                        put(JSONObject().apply {
                            put("name", "analyze_camera_view")
                            put("description", "Captures a silent live photo from the phone's back or front camera and uses Vision AI to see objects, read documents/medicine/bills, or solve math questions ('Jarvis dekho ye kya hai?').")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("lens", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Camera lens to use: 'back' (default) or 'front'")
                                    })
                                    put("question", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "What to inspect, read, solve, or answer about the camera view")
                                    })
                                })
                                put("required", JSONArray().put("question"))
                            })
                        })

                        // 38. web_search_live
                        put(JSONObject().apply {
                            put("name", "web_search_live")
                            put("description", "Searches the live internet and breaking news RSS for real-time cricket scores, news, weather, prices, people, or current events.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("query", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Search query for live web or news")
                                    })
                                    put("category", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "'general' or 'news'")
                                    })
                                })
                                put("required", JSONArray().put("query"))
                            })
                        })

                        // 39. read_webpage_url
                        put(JSONObject().apply {
                            put("name", "read_webpage_url")
                            put("description", "Fetches and extracts clean readable text from any webpage URL.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("url", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Full webpage URL or domain to read")
                                    })
                                })
                                put("required", JSONArray().put("url"))
                            })
                        })

                        // 40. analyze_local_document
                        put(JSONObject().apply {
                            put("name", "analyze_local_document")
                            put("description", "Reads and summarizes local PDFs, screenshots, electricity bills, CVs, or text/CSV files in Downloads, Documents, Screenshots, or WhatsApp folders.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("file_query", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "'latest', 'latest pdf', 'screenshot', or part of the filename")
                                    })
                                    put("question", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "What to summarize, extract, or calculate from the file")
                                    })
                                })
                                put("required", JSONArray().put("question"))
                            })
                        })

                        // 41. manage_secretary_mode
                        put(JSONObject().apply {
                            put("name", "manage_secretary_mode")
                            put("description", "Controls WhatsApp/Telegram/SMS & Call Auto-Secretary Mode when the user is busy/driving, or reads the summary of messages/calls received while away.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "'on', 'off', 'summary', or 'clear'")
                                    })
                                    put("status_reason", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Optional busy reason e.g. 'driving right now', 'in a meeting', 'praying Namaz'")
                                    })
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 42. manage_scheduled_routines
                        put(JSONObject().apply {
                            put("name", "manage_scheduled_routines")
                            put("description", "Schedules autonomous daily time routines (e.g. 07:00 morning briefing) or device state triggers ('battery_low', 'charger_connected').")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "'add', 'list', 'delete', or 'clear'")
                                    })
                                    put("title", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Short name for the routine")
                                    })
                                    put("trigger_type", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "'daily_time', 'battery_low', or 'charger_connected'")
                                    })
                                    put("hour", JSONObject().apply {
                                        put("type", "INTEGER")
                                        put("description", "24-hour clock hour (0-23) for daily_time")
                                    })
                                    put("minute", JSONObject().apply {
                                        put("type", "INTEGER")
                                        put("description", "Minute (0-59) for daily_time")
                                    })
                                    put("battery_threshold", JSONObject().apply {
                                        put("type", "INTEGER")
                                        put("description", "Battery percentage threshold (e.g. 15) for battery_low")
                                    })
                                    put("prompt_command", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Autonomous instruction JARVIS should run when triggered")
                                    })
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 43. control_pc_bridge
                        put(JSONObject().apply {
                            put("name", "control_pc_bridge")
                            put("description", "Remotely controls the user's Windows/Mac/Linux PC or Laptop over Wi-Fi Bridge or Telegram relay (lock PC, open URL/Chrome, open VS Code/app, copy clipboard, shutdown, or configure IP).")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "'ping', 'lock', 'open_url', 'vscode', 'open_app', 'set_clipboard', 'shutdown', or 'configure'")
                                    })
                                    put("value", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "URL, app name, clipboard text, or PC IP:port when action='configure'")
                                    })
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 44. control_security_guard
                        put(JSONObject().apply {
                            put("name", "control_security_guard")
                            put("description", "Controls 'Don't Touch My Phone' Anti-Theft Accelerometer Guard (snaps front-camera intruder photo and sounds emergency siren if moved).")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "'arm', 'disarm', 'snap_now', 'logs', or 'clear_logs'")
                                    })
                                    put("enable_siren", JSONObject().apply {
                                        put("type", "BOOLEAN")
                                        put("description", "Whether to sound loud alarm siren upon unauthorized movement")
                                    })
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 45. list_mcp_tools
                        put(JSONObject().apply {
                            put("name", "list_mcp_tools")
                            put("description", "Lists all connected Model Context Protocol (MCP) servers and their available external tools.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject())
                            })
                        })

                        // 46. call_mcp_tool
                        put(JSONObject().apply {
                            put("name", "call_mcp_tool")
                            put("description", "Invokes an external tool on any connected Model Context Protocol (MCP) server.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("server_name", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Name or ID of the target MCP server (optional if tool_name is unique)")
                                    })
                                    put("tool_name", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "Exact MCP tool name to execute")
                                    })
                                    put("arguments_json", JSONObject().apply {
                                        put("type", "STRING")
                                        put("description", "JSON object string of arguments for the MCP tool, e.g. '{\"query\":\"...\"}'")
                                    })
                                })
                                put("required", JSONArray().put("tool_name"))
                            })
                        })

                        // 47. smart_call_commander
                        put(JSONObject().apply {
                            put("name", "smart_call_commander")
                            put("description", "Hands-free call control: answer, accept_speaker, reject, reject_with_sms, speaker_on, speaker_off, announcer_on, announcer_off.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "Action name"))
                                    put("reject_sms_reply", JSONObject().put("type", "STRING").put("description", "Optional polite SMS reply when rejecting"))
                                    put("caller_phone_or_name", JSONObject().put("type", "STRING").put("description", "Optional caller name or number"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 48. schedule_auto_message
                        put(JSONObject().apply {
                            put("name", "schedule_auto_message")
                            put("description", "Schedules an automatic future WhatsApp or SMS message ('schedule', 'list', or 'clear').")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'schedule', 'list', or 'clear'"))
                                    put("channel", JSONObject().put("type", "STRING").put("description", "'whatsapp' or 'sms'"))
                                    put("recipient", JSONObject().put("type", "STRING").put("description", "Contact name or phone number"))
                                    put("message", JSONObject().put("type", "STRING").put("description", "Message body"))
                                    put("delay_minutes", JSONObject().put("type", "INTEGER").put("description", "Minutes from now (optional)"))
                                    put("hour", JSONObject().put("type", "INTEGER").put("description", "24h clock hour (0-23, optional)"))
                                    put("minute", JSONObject().put("type", "INTEGER").put("description", "Minute (0-59, optional)"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 49. analyze_youtube_video
                        put(JSONObject().apply {
                            put("name", "analyze_youtube_video")
                            put("description", "Extracts captions/transcript of any YouTube video URL or ID and summarizes or answers questions about it.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("video_url_or_id", JSONObject().put("type", "STRING").put("description", "YouTube URL or 11-char video ID"))
                                    put("question", JSONObject().put("type", "STRING").put("description", "Question or summary request"))
                                })
                                put("required", JSONArray().put("video_url_or_id"))
                            })
                        })

                        // 50. vision_click_autopilot
                        put(JSONObject().apply {
                            put("name", "vision_click_autopilot")
                            put("description", "Uses Multimodal Vision to locate and tap any unlabeled icon, canvas control, or button on screen.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("target_description", JSONObject().put("type", "STRING").put("description", "Visual description of the UI control to tap"))
                                })
                                put("required", JSONArray().put("target_description"))
                            })
                        })

                        // 51. manage_protocol_voice_lock
                        put(JSONObject().apply {
                            put("name", "manage_protocol_voice_lock")
                            put("description", "Arms, unlocks, or disables the Secret Voice Passphrase Protocol Lock for sensitive actions.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'arm', 'unlock', 'disable', or 'status'"))
                                    put("passphrase", JSONObject().put("type", "STRING").put("description", "Secret voice passphrase"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 52. run_network_system_xray
                        put(JSONObject().apply {
                            put("name", "run_network_system_xray")
                            put("description", "Runs live internet ping, download speed test (Mbps), RAM, storage, and battery thermal X-Ray.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("include_speed_test", JSONObject().put("type", "BOOLEAN").put("description", "True to measure live Mbps"))
                                })
                            })
                        })

                        // 53. analyze_screenshot_or_clipboard
                        put(JSONObject().apply {
                            put("name", "analyze_screenshot_or_clipboard")
                            put("description", "Analyzes, translates, or solves the latest screenshot or current clipboard text.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("source", JSONObject().put("type", "STRING").put("description", "'screenshot' or 'clipboard'"))
                                    put("task_prompt", JSONObject().put("type", "STRING").put("description", "What to do with the content"))
                                })
                                put("required", JSONArray().put("source"))
                            })
                        })

                        // 54. manage_voice_macros
                        put(JSONObject().apply {
                            put("name", "manage_voice_macros")
                            put("description", "Creates, runs, lists, or deletes multi-step Voice Macro Chains ('Gaming Mode', 'Night Protocol', 'Study Mode', or custom).")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'run', 'save', 'list', or 'delete'"))
                                    put("macro_name", JSONObject().put("type", "STRING").put("description", "Name of the macro"))
                                    put("steps_csv", JSONObject().put("type", "STRING").put("description", "Pipe- or comma-separated steps when saving"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 55. transcribe_voice_note_or_audio
                        put(JSONObject().apply {
                            put("name", "transcribe_voice_note_or_audio")
                            put("description", "Decodes and transcribes the latest WhatsApp voice note (.opus/.ogg) or local audio file and summarizes it.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("file_query", JSONObject().put("type", "STRING").put("description", "'latest' or filename keyword"))
                                    put("question", JSONObject().put("type", "STRING").put("description", "Optional summary/translation prompt"))
                                })
                            })
                        })

                        // 56. send_file_on_whatsapp
                        put(JSONObject().apply {
                            put("name", "send_file_on_whatsapp")
                            put("description", "Directly attaches and sends a local PDF, photo, APK, or document to a WhatsApp contact.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("recipient", JSONObject().put("type", "STRING").put("description", "Contact name or phone number"))
                                    put("file_query", JSONObject().put("type", "STRING").put("description", "'latest pdf', 'latest photo', or filename"))
                                    put("caption", JSONObject().put("type", "STRING").put("description", "Optional caption"))
                                })
                                put("required", JSONArray().put("recipient").put("file_query"))
                            })
                        })

                        // 57. github_dev_commander
                        put(JSONObject().apply {
                            put("name", "github_dev_commander")
                            put("description", "Lists GitHub repos, recent commits, GitHub Actions workflow runs, or re-runs a workflow.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'list_repos', 'latest_commits', 'workflow_runs', or 'rerun_workflow'"))
                                    put("repo_full_name", JSONObject().put("type", "STRING").put("description", "owner/repo when needed"))
                                    put("workflow_or_run_id", JSONObject().put("type", "STRING").put("description", "Run ID for rerun_workflow"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 58. deep_multi_site_research
                        put(JSONObject().apply {
                            put("name", "deep_multi_site_research")
                            put("description", "Searches the live web, reads up to 4 websites in parallel, and synthesizes a verified report.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("topic_query", JSONObject().put("type", "STRING").put("description", "Research topic or question"))
                                })
                                put("required", JSONArray().put("topic_query"))
                            })
                        })

                        // 59. scan_qr_or_barcode
                        put(JSONObject().apply {
                            put("name", "scan_qr_or_barcode")
                            put("description", "Scans QR codes, barcodes, or product labels from the back camera or live screen.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("source", JSONObject().put("type", "STRING").put("description", "'camera' or 'screen'"))
                                })
                            })
                        })

                        // 60. execute_notification_action
                        put(JSONObject().apply {
                            put("name", "execute_notification_action")
                            put("description", "Clicks inline action buttons on active notifications (e.g., 'Mark as Read', 'Approve', 'Archive').")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("app_or_sender_filter", JSONObject().put("type", "STRING").put("description", "App or sender keyword"))
                                    put("button_label", JSONObject().put("type", "STRING").put("description", "Action button label to trigger"))
                                })
                            })
                        })

                        // 61. manage_battery_thermal_guardian
                        put(JSONObject().apply {
                            put("name", "manage_battery_thermal_guardian")
                            put("description", "Controls the Battery 100% Overcharge & 43°C Thermal Overheat Guardian ('on', 'off', 'status').")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'on', 'off', or 'status'"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 62. control_bluetooth_cockpit
                        put(JSONObject().apply {
                            put("name", "control_bluetooth_cockpit")
                            put("description", "Enables or disables automatic hands-free welcome briefing when Bluetooth earbuds or car audio connect.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'on', 'off', or 'status'"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 63. manage_permanent_vault
                        put(JSONObject().apply {
                            put("name", "manage_permanent_vault")
                            put("description", "Saves, recalls, lists, or deletes items inside the AES-256 Permanent Encrypted Memory Vault.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'save', 'get', 'list', or 'delete'"))
                                    put("label", JSONObject().put("type", "STRING").put("description", "Item key/label"))
                                    put("secret_value", JSONObject().put("type", "STRING").put("description", "Value to encrypt and store"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 64. configure_voice_lockscreen_unlock
                        put(JSONObject().apply {
                            put("name", "configure_voice_lockscreen_unlock")
                            put("description", "Configures 'Hey Jarvis' Lock-Screen Wake & Voice Unlock ('enable', 'disable', 'set_pin', 'clear_pin', 'status').")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'enable', 'disable', 'set_pin', 'clear_pin', or 'status'"))
                                    put("pin", JSONObject().put("type", "STRING").put("description", "Numeric lock-screen PIN when action is set_pin"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 65. control_memory_screen_mode
                        put(JSONObject().apply {
                            put("name", "control_memory_screen_mode")
                            put("description", "Controls 'Jarvis MemoryScreen ON' mode: records every app opened, search typed, and content viewed until 'Hey Jarvis' is spoken, or recalls full activity timeline.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'start', 'stop', 'recall', or 'clear'"))
                                    put("question", JSONObject().put("type", "STRING").put("description", "Optional question when recalling timeline"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 66. control_live_screen_coach
                        put(JSONObject().apply {
                            put("name", "control_live_screen_coach")
                            put("description", "Starts or stops Live Screen Commentator & Gaming/Trading/Coding Coach.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'start', 'stop', or 'status'"))
                                    put("focus_domain", JSONObject().put("type", "STRING").put("description", "e.g. 'chess', 'trading chart', 'coding', 'battle royale'"))
                                    put("interval_seconds", JSONObject().put("type", "INTEGER").put("description", "Seconds between live tips (8-60)"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 67. run_multi_agent_swarm
                        put(JSONObject().apply {
                            put("name", "run_multi_agent_swarm")
                            put("description", "Deploys 3 parallel AI agents (Researcher + System Planner + Chief Critic) to solve complex problems.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("goal", JSONObject().put("type", "STRING").put("description", "Complex objective or project to solve"))
                                })
                                put("required", JSONArray().put("goal"))
                            })
                        })

                        // 68. scrape_and_compare_websites
                        put(JSONObject().apply {
                            put("name", "scrape_and_compare_websites")
                            put("description", "Scrapes multiple shopping/tech websites in parallel to compare live prices and specs.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("product_or_query", JSONObject().put("type", "STRING").put("description", "Product or item to compare"))
                                    put("urls_csv", JSONObject().put("type", "STRING").put("description", "Optional comma-separated URLs"))
                                })
                                put("required", JSONArray().put("product_or_query"))
                            })
                        })

                        // 69. edit_local_media
                        put(JSONObject().apply {
                            put("name", "edit_local_media")
                            put("description", "Edits local video/audio on-device using hardware MediaMuxer: 'extract_audio' (.m4a), 'trim', or 'mute_video'.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("operation", JSONObject().put("type", "STRING").put("description", "'extract_audio', 'trim', or 'mute_video'"))
                                    put("file_query", JSONObject().put("type", "STRING").put("description", "'latest' or filename keyword"))
                                    put("start_sec", JSONObject().put("type", "NUMBER").put("description", "Trim start in seconds"))
                                    put("end_sec", JSONObject().put("type", "NUMBER").put("description", "Trim end in seconds"))
                                })
                                put("required", JSONArray().put("operation"))
                            })
                        })

                        // 70. switch_jarvis_persona
                        put(JSONObject().apply {
                            put("name", "switch_jarvis_persona")
                            put("description", "Switches JARVIS personality and neural voice: 'jarvis', 'friday', 'desi_dost', 'detective', or 'architect'.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("persona_name", JSONObject().put("type", "STRING").put("description", "Target persona name"))
                                })
                                put("required", JSONArray().put("persona_name"))
                            })
                        })

                        // 71. scan_and_doctor_code_zip
                        put(JSONObject().apply {
                            put("name", "scan_and_doctor_code_zip")
                            put("description", "Scans any local .zip source project in Downloads for syntax/brace errors, missing Gradle files, or broken Manifest.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("zip_query", JSONObject().put("type", "STRING").put("description", "'latest' or zip filename keyword"))
                                })
                            })
                        })

                        // 72. manage_conversation_notetaker
                        put(JSONObject().apply {
                            put("name", "manage_conversation_notetaker")
                            put("description", "Starts, stops, clears, or summarizes live conversation & meeting notes with action items.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'start', 'stop', 'summarize', or 'clear'"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 73. manage_visual_object_memory
                        put(JSONObject().apply {
                            put("name", "manage_visual_object_memory")
                            put("description", "Uses back camera Vision to remember where physical objects (keys, wallet, medicine) were placed or recall their location.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'remember', 'find', or 'clear'"))
                                    put("item_name", JSONObject().put("type", "STRING").put("description", "Object name e.g. 'car keys', 'wallet'"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 74. generate_social_media_post
                        put(JSONObject().apply {
                            put("name", "generate_social_media_post")
                            put("description", "Analyzes the latest camera/gallery photo to generate a viral social media caption + hashtags and copies to clipboard.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("platform", JSONObject().put("type", "STRING").put("description", "'Instagram', 'YouTube', 'LinkedIn', or 'X'"))
                                    put("tone", JSONObject().put("type", "STRING").put("description", "Desired tone/style"))
                                    put("open_share_sheet", JSONObject().put("type", "BOOLEAN").put("description", "True to open share sheet with photo"))
                                })
                            })
                        })

                        // 75. configure_shake_trigger
                        put(JSONObject().apply {
                            put("name", "configure_shake_trigger")
                            put("description", "Enables or disables the Silent Double-Shake Gesture Trigger.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'on', 'off', or 'status'"))
                                    put("custom_command", JSONObject().put("type", "STRING").put("description", "Optional custom command to run on shake"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 76. control_pro_gaming_engine (Upgrade #41: Autonomous Pro-Level AI Gaming Engine)
                        put(JSONObject().apply {
                            put("name", "control_pro_gaming_engine")
                            put("description", "Controls JARVIS Autonomous Pro Gaming Engine to play any Android game at a pro level using <25ms local pixel reflex (Piano Tiles, 3-Lane Endless Runners), Unbeatable Alpha-Beta Minimax (Tic-Tac-Toe), Depth-4 Snake Expectimax (2048), and Multimodal Vision-Grandmaster + Simultaneous 2-Thumb Virtual Joystick/Touch synthesis (Chess, Ludo, Checkers, Card, Match-3, Strategy, RPG).")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'start', 'stop', 'play_single_move', 'solve_2048', 'solve_tictactoe', or 'status'"))
                                    put("game_mode", JSONObject().put("type", "STRING").put("description", "'auto', 'chess_board', 'puzzle_2048', 'piano_tiles', 'endless_runner', or 'strategy_rpg'"))
                                    put("target_app_or_package", JSONObject().put("type", "STRING").put("description", "Optional game name or package to launch first (e.g. 'Chess', 'Subway Surfers', 'Ludo', '2048')"))
                                    put("board_state_raw", JSONObject().put("type", "STRING").put("description", "Optional raw board string when calling solve_tictactoe or solve_2048 directly"))
                                    put("max_moves", JSONObject().put("type", "INTEGER").put("description", "Maximum autonomous moves before pausing safely (default 120, max 600)"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 77. offline_chess_grandmaster (Upgrade #42)
                        put(JSONObject().apply {
                            put("name", "offline_chess_grandmaster")
                            put("description", "Built-in Offline 2000+ ELO Chess Grandmaster Engine (PeSTO piece-square + Alpha-Beta search): computes best legal move from FEN or live screen board and optionally drags the piece automatically.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("fen", JSONObject().put("type", "STRING").put("description", "Optional FEN string; leave blank to scan the live Chess board on screen"))
                                    put("depth", JSONObject().put("type", "INTEGER").put("description", "Search depth 2-4 (default 3)"))
                                    put("auto_play_on_screen", JSONObject().put("type", "BOOLEAN").put("description", "True to drag the best piece on screen automatically"))
                                })
                            })
                        })

                        // 78. imitation_playstyle_cloner (Upgrade #43)
                        put(JSONObject().apply {
                            put("name", "imitation_playstyle_cloner")
                            put("description", "'Watch & Clone My Playstyle' Imitation Learning Ghost Player: records the owner's touches/combos/timing ('learn', 'save') and replays them ('play_clone', 'stop', 'list').")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'learn', 'save', 'play_clone', 'stop', or 'list'"))
                                    put("profile_name", JSONObject().put("type", "STRING").put("description", "Playstyle profile name e.g. 'my_combo', 'racing_style'"))
                                    put("loops", JSONObject().put("type", "INTEGER").put("description", "Replay loop count (default 3, max 25)"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 79. map_game_hud_controls (Upgrade #44)
                        put(JSONObject().apply {
                            put("name", "map_game_hud_controls")
                            put("description", "Auto-scans and saves per-game HUD button coordinates (joystick, attack, jump, heal, ultimate, nitro, reload, map) for <30ms instant execution.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'auto_scan', 'set_button', 'status', or 'clear'"))
                                    put("button_name", JSONObject().put("type", "STRING").put("description", "Button key when setting manually"))
                                    put("norm_x", JSONObject().put("type", "INTEGER").put("description", "Normalized X [0..1000]"))
                                    put("norm_y", JSONObject().put("type", "INTEGER").put("description", "Normalized Y [0..1000]"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 80. control_pixel_reflex_trigger (Upgrade #45)
                        put(JSONObject().apply {
                            put("name", "control_pixel_reflex_trigger")
                            put("description", "Arms <20ms local pixel reflex watcher: 'auto_heal_hp' (auto-taps Heal when HP bar drops below threshold%) or 'perfect_timing' (taps instant green/gold timing zone appears).")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'start', 'stop', or 'status'"))
                                    put("reflex_mode", JSONObject().put("type", "STRING").put("description", "'auto_heal_hp' or 'perfect_timing'"))
                                    put("hp_threshold_percent", JSONObject().put("type", "INTEGER").put("description", "HP % trigger threshold (default 35)"))
                                    put("watch_x", JSONObject().put("type", "INTEGER").put("description", "Normalized X [0..1000] for perfect_timing"))
                                    put("watch_y", JSONObject().put("type", "INTEGER").put("description", "Normalized Y [0..1000] for perfect_timing"))
                                    put("tap_x", JSONObject().put("type", "INTEGER").put("description", "Optional custom tap X"))
                                    put("tap_y", JSONObject().put("type", "INTEGER").put("description", "Optional custom tap Y"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 81. control_afk_quest_farmer (Upgrade #46)
                        put(JSONObject().apply {
                            put("name", "control_afk_quest_farmer")
                            put("description", "Starts or stops Safe AFK Loot Grinder, Daily-Quest & Stage Auto-Farmer (strictly blocks real-money/gem purchases and stops automatically when Stamina is empty).")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'start', 'stop', or 'status'"))
                                    put("max_minutes", JSONObject().put("type", "INTEGER").put("description", "Farming timer in minutes (1-60, default 15)"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 82. control_esports_callout_copilot (Upgrade #47)
                        put(JSONObject().apply {
                            put("name", "control_esports_callout_copilot")
                            put("description", "Hands-off Live Esports Earbud Co-Pilot: never touches the screen while the user plays, whispering <12-word pro IGL callouts into earbuds.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'start', 'stop', or 'status'"))
                                    put("game_title", JSONObject().put("type", "STRING").put("description", "Game being played"))
                                    put("interval_seconds", JSONObject().put("type", "INTEGER").put("description", "Seconds between callouts (7-45, default 12)"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 83. execute_voice_coop_combo (Upgrade #48)
                        put(JSONObject().apply {
                            put("name", "execute_voice_coop_combo")
                            put("description", "Voice + Touch Hybrid Co-Op ('3rd & 4th Invisible Finger'): arms instant voice button triggers ('arm', 'disarm') or immediately fires mapped HUD buttons/combos ('trigger' with combo_or_button e.g. 'heal', 'nitro', 'jump+attack').")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'arm', 'disarm', 'trigger', or 'status'"))
                                    put("combo_or_button", JSONObject().put("type", "STRING").put("description", "Button or '+' separated combo e.g. 'heal', 'ultimate', 'jump+fire'"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 84. control_game_turbo_booster (Upgrade #49)
                        put(JSONObject().apply {
                            put("name", "control_game_turbo_booster")
                            put("description", "Activates or restores Game-Turbo Performance Booster: mutes distracting notifications, monitors live Ping (ms) + Temp (°C) + Free RAM, and restores normal phone settings on stop.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'on', 'off', or 'status'"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 85. control_clutch_highlight_clipper (Upgrade #50)
                        put(JSONObject().apply {
                            put("name", "control_clutch_highlight_clipper")
                            put("description", "'Jarvis Clip That!' Rolling 20-Second Clutch Replay Buffer & Hardware H.264 MP4 Encoder ('start' buffer, 'save' clip to Movies/JARVIS_Highlights, 'stop', 'status').")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'start', 'save', 'stop', or 'status'"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 86. generate_post_match_analytics (Upgrade #51)
                        put(JSONObject().apply {
                            put("name", "generate_post_match_analytics")
                            put("description", "Generates Post-Match Pro Esports Coach Scorecard (Rating /10, APM, reaction ms, best play, blunders to fix) and tracks persistent Win-Rate history.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'analyze', 'history', or 'clear'"))
                                    put("game_name", JSONObject().put("type", "STRING").put("description", "Game title"))
                                    put("match_outcome", JSONObject().put("type", "STRING").put("description", "'win', 'loss', 'draw', or blank to auto-detect"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 87. control_live_interpreter (Upgrade #52)
                        put(JSONObject().apply {
                            put("name", "control_live_interpreter")
                            put("description", "Controls Live Two-Way Face-to-Face Interpreter ('start', 'stop', 'translate_once') across Urdu, Hindi, English, Arabic, Chinese, Turkish, Spanish, Punjabi, Pashto, French, German, Russian, Japanese & Korean.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'start', 'stop', 'translate_once', or 'status'"))
                                    put("language_a", JSONObject().put("type", "STRING").put("description", "First language e.g. 'Urdu'"))
                                    put("language_b", JSONObject().put("type", "STRING").put("description", "Second language e.g. 'English', 'Arabic', 'Chinese'"))
                                    put("text_to_translate", JSONObject().put("type", "STRING").put("description", "Optional text for one-shot translation"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 88. scan_scam_phishing_payment (Upgrade #53)
                        put(JSONObject().apply {
                            put("name", "scan_scam_phishing_payment")
                            put("description", "Cyber-Shield: detects Scam SMS, OTP phishing links, or fake/edited JazzCash/EasyPaisa/Bank payment screenshots on screen.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("mode", JSONObject().put("type", "STRING").put("description", "'text_or_url' or 'scan_payment_screen'"))
                                    put("suspicious_text_or_url", JSONObject().put("type", "STRING").put("description", "Optional SMS/URL/hint"))
                                })
                                put("required", JSONArray().put("mode"))
                            })
                        })

                        // 89. smart_clipboard_and_autofill (Upgrade #54)
                        put(JSONObject().apply {
                            put("name", "smart_clipboard_and_autofill")
                            put("description", "Manages 50-item Clipboard History Vault ('list_clips', 'search_clips', 'copy_clip', 'clear_clips') and 1-command Screen Form Filler ('save_profile', 'autofill_screen' — never clicks Submit/Pay).")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'list_clips', 'search_clips', 'copy_clip', 'save_profile', 'autofill_screen', or 'clear_clips'"))
                                    put("query_or_text", JSONObject().put("type", "STRING").put("description", "Search keyword or text to copy"))
                                    put("profile_json", JSONObject().put("type", "STRING").put("description", "JSON string for save_profile with full_name, email, phone, city, address, company"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 90. run_interview_viva_coach (Upgrade #55)
                        put(JSONObject().apply {
                            put("name", "run_interview_viva_coach")
                            put("description", "Runs Mock Job Interview / University Viva ('start', 'evaluate_answer', 'stop') or generates earbud presentation cue cards ('presentation_cues').")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'start', 'evaluate_answer', 'presentation_cues', or 'stop'"))
                                    put("role_or_topic", JSONObject().put("type", "STRING").put("description", "Job role, viva subject, or presentation topic"))
                                    put("candidate_answer_or_notes", JSONObject().put("type", "STRING").put("description", "Spoken answer to score or raw presentation notes"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 91. manage_personal_expenses (Upgrade #56)
                        put(JSONObject().apply {
                            put("name", "manage_personal_expenses")
                            put("description", "Personal Expense, Bank-Alert & Receipt Photo Accountant ('add', 'scan_receipt_screen', 'summary', 'export_csv', 'clear').")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'add', 'scan_receipt_screen', 'summary', 'export_csv', or 'clear'"))
                                    put("amount", JSONObject().put("type", "NUMBER").put("description", "Amount spent when action='add'"))
                                    put("currency", JSONObject().put("type", "STRING").put("description", "Currency code e.g. 'PKR', 'USD'"))
                                    put("category", JSONObject().put("type", "STRING").put("description", "'Food', 'Fuel & Transport', 'Bills & Utilities', 'Shopping', 'Transfer', or 'Other'"))
                                    put("note", JSONObject().put("type", "STRING").put("description", "Merchant or description"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 92. weather_prayer_smart_alarm (Upgrade #57)
                        put(JSONObject().apply {
                            put("name", "weather_prayer_smart_alarm")
                            put("description", "Fetches live keyless Weather + Air Quality AQI ('weather'), 5-Time Namaz & Sehri/Iftar timings ('prayer'), combined briefing ('full_briefing'), or Voice Mission Smart Alarm ('set_mission_alarm', 'solve_mission').")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'weather', 'prayer', 'full_briefing', 'set_mission_alarm', or 'solve_mission'"))
                                    put("city", JSONObject().put("type", "STRING").put("description", "City name (default 'Lahore')"))
                                    put("country", JSONObject().put("type", "STRING").put("description", "Country name (default 'Pakistan')"))
                                    put("delay_minutes", JSONObject().put("type", "INTEGER").put("description", "Minutes until Mission Alarm rings"))
                                    put("mission_answer_attempt", JSONObject().put("type", "STRING").put("description", "Math answer to silence Mission Alarm"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 93. control_wifi_file_drop (Upgrade #58)
                        put(JSONObject().apply {
                            put("name", "control_wifi_file_drop")
                            put("description", "Starts or stops Offline Local Wi-Fi File Drop Portal on port 8899 ('start', 'stop', 'status') with 4-digit PIN for wireless PC/Laptop/iPhone file transfer.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'start', 'stop', or 'status'"))
                                    put("custom_pin", JSONObject().put("type", "STRING").put("description", "Optional 4-digit PIN"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 94. control_pomodoro_bio_guardian (Upgrade #59)
                        put(JSONObject().apply {
                            put("name", "control_pomodoro_bio_guardian")
                            put("description", "Runs Study/Coding Pomodoro Focus Sprints + 20-20-20 Eye-Strain & Hydration Bio-Guardian ('start', 'stop', 'status').")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'start', 'stop', or 'status'"))
                                    put("focus_minutes", JSONObject().put("type", "INTEGER").put("description", "Focus duration in minutes (default 25)"))
                                    put("break_minutes", JSONObject().put("type", "INTEGER").put("description", "Break duration in minutes (default 5)"))
                                    put("cycles", JSONObject().put("type", "INTEGER").put("description", "Number of sprints (default 4)"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 95. run_storage_duplicate_doctor (Upgrade #60)
                        put(JSONObject().apply {
                            put("name", "run_storage_duplicate_doctor")
                            put("description", "SHA-256 Exact Duplicate File Finder, APK Scanner & Storage Analyzer ('scan' is 100% read-only; 'clean_confirmed_duplicates' deletes only verified extra copies after user approval).")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'scan' or 'clean_confirmed_duplicates'"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 96. execute_chained_workflow (Upgrade #61)
                        put(JSONObject().apply {
                            put("name", "execute_chained_workflow")
                            put("description", "Executes a multi-step Chained Workflow Pipeline connecting web_search -> ai_summarize -> save_report -> copy_clipboard -> remember_graph -> schedule_whatsapp in a single command.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("workflow_goal", JSONObject().put("type", "STRING").put("description", "Topic or goal of the workflow"))
                                    put("steps_csv", JSONObject().put("type", "STRING").put("description", "Comma-separated steps e.g. 'web_search,ai_summarize,save_report,schedule_whatsapp'"))
                                    put("target_recipient", JSONObject().put("type", "STRING").put("description", "Optional WhatsApp contact name/number"))
                                    put("reminder_delay_minutes", JSONObject().put("type", "INTEGER").put("description", "Optional delay in minutes for scheduled WhatsApp step"))
                                })
                                put("required", JSONArray().put("workflow_goal"))
                            })
                        })

                        // 97. currency_crypto_math_solver (Upgrade #62)
                        put(JSONObject().apply {
                            put("name", "currency_crypto_math_solver")
                            put("description", "Live Currency Converter ('currency' e.g. USD<->PKR/SAR/AED), Live Crypto Ticker ('crypto' e.g. BTC/ETH/SOL), Loan EMI Calculator ('emi'), and Vision Screen/Handwritten Math-Physics Solver ('solve_screen_math', 'solve_math').")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("mode", JSONObject().put("type", "STRING").put("description", "'currency', 'crypto', 'emi', 'solve_screen_math', or 'solve_math'"))
                                    put("amount", JSONObject().put("type", "NUMBER").put("description", "Amount, coin quantity, or loan principal"))
                                    put("from_symbol", JSONObject().put("type", "STRING").put("description", "Source currency/coin e.g. 'USD', 'BTC'"))
                                    put("to_symbol", JSONObject().put("type", "STRING").put("description", "Target currency e.g. 'PKR', 'USD'"))
                                    put("annual_rate_percent", JSONObject().put("type", "NUMBER").put("description", "Annual interest % for 'emi'"))
                                    put("months", JSONObject().put("type", "INTEGER").put("description", "Loan tenure months for 'emi'"))
                                    put("math_query", JSONObject().put("type", "STRING").put("description", "Equation or problem hint"))
                                })
                                put("required", JSONArray().put("mode"))
                            })
                        })

                        // 98. control_antitheft_guard (Upgrade #63)
                        put(JSONObject().apply {
                            put("name", "control_antitheft_guard")
                            put("description", "Arms or disarms Charger-Unplug & Pocket-Snatch Anti-Theft Guard ('arm', 'disarm', 'status') with 4-second grace countdown and intruder siren.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'arm', 'disarm', or 'status'"))
                                    put("guard_type", JSONObject().put("type", "STRING").put("description", "'charger', 'pocket', or 'both'"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 99. query_knowledge_graph (Upgrade #64)
                        put(JSONObject().apply {
                            put("name", "query_knowledge_graph")
                            put("description", "JARVIS Second-Brain Personal Knowledge Graph: links and recalls People, Projects, Promises, Udhaar/Balances, and Dates ('remember', 'query', 'remove', 'list').")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'remember', 'query', 'remove', or 'list'"))
                                    put("subject", JSONObject().put("type", "STRING").put("description", "Person, project, or entity e.g. 'Ali'"))
                                    put("relation", JSONObject().put("type", "STRING").put("description", "Relationship e.g. 'working_on', 'owes_me', 'promised', 'birthday'"))
                                    put("target_or_note", JSONObject().put("type", "STRING").put("description", "Connected value/fact"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })

                        // 100. scan_rank_api_keys (Upgrade #65)
                        put(JSONObject().apply {
                            put("name", "scan_rank_api_keys")
                            put("description", "Concurrently benchmarks all saved API keys across the 47-slot vault (Gemini, Groq, OpenRouter, OmniRouter, etc.), measures live latency ms, cools down 429/invalid keys, and optionally promotes the fastest key to Slot #1.")
                            put("parameters", JSONObject().apply {
                                put("type", "OBJECT")
                                put("properties", JSONObject().apply {
                                    put("action", JSONObject().put("type", "STRING").put("description", "'scan_and_rank' or 'summary_only'"))
                                    put("auto_promote_fastest", JSONObject().put("type", "BOOLEAN").put("description", "True to promote lowest-latency healthy key to Slot #1 per provider"))
                                })
                                put("required", JSONArray().put("action"))
                            })
                        })
    }

    private fun handleIncomingMessage(jsonText: String) {
        try {
            val json = JSONObject(jsonText)

            // Check if server returned an error payload
            if (json.has("error")) {
                val errObj = json.optJSONObject("error")
                val errMsg = errObj?.optString("message", "") ?: json.optString("error", "Unknown error")
                val errCode = errObj?.optInt("code", 0) ?: 0
                Log.e(TAG, "Server returned error: code=$errCode, message=$errMsg")
                val isApiKey = errMsg.contains("API_KEY_INVALID", ignoreCase = true) ||
                               errMsg.contains("API key not valid", ignoreCase = true) ||
                               errCode == 400 || errCode == 403
                val isQuota = errMsg.contains("RESOURCE_EXHAUSTED", ignoreCase = true) ||
                              errMsg.contains("quota", ignoreCase = true) ||
                              errCode == 429
                if (isApiKey) {
                    listener.onError("Invalid API Key: $errMsg", isFatal = true, errorCode = "API_KEY_INVALID")
                    listener.onConnectionStateChanged("ERROR • INVALID KEY")
                } else if (isQuota) {
                    listener.onError("API Quota Exceeded: $errMsg", isFatal = true, errorCode = "QUOTA_EXCEEDED")
                    listener.onConnectionStateChanged("ERROR • QUOTA EXCEEDED")
                } else {
                    listener.onError("Gemini Error ($errCode): $errMsg", isFatal = false)
                }
                return
            }

            // 0. Server setupComplete handshake acknowledgment
            if (json.has("setupComplete")) {
                Log.i(TAG, "Server acknowledged setup: setupComplete received. Session is now LIVE!")
                reconnectAttempts.set(0)
                if (!isSetupComplete.getAndSet(true)) {
                    listener.onConnectionStateChanged("LIVE")
                    startSessionRenewal()
                }
                return
            }

            // Ensure session is marked ready if server sends content before explicit setupComplete
            if (!isSetupComplete.get() && (json.has("serverContent") || json.has("toolCall"))) {
                reconnectAttempts.set(0)
                isSetupComplete.set(true)
                listener.onConnectionStateChanged("LIVE")
                startSessionRenewal()
            }

            // 1. Top-level toolCall
            val topToolCall = json.optJSONObject("toolCall")
            if (topToolCall != null) {
                val functionCalls = topToolCall.optJSONArray("functionCalls")
                if (functionCalls != null) {
                    for (i in 0 until functionCalls.length()) {
                        val call = functionCalls.getJSONObject(i)
                        val name = call.optString("name", "")
                        val id = call.optString("id", "")
                        val args = call.optJSONObject("args") ?: JSONObject()
                        if (name.isNotEmpty()) {
                            Log.i(TAG, "Gemini invoked toolCall: $name (id=$id)")
                            listener.onToolCall(id, name, args)
                        }
                    }
                }
                return
            }

            // 2. serverContent
            val serverContent = json.optJSONObject("serverContent")
            if (serverContent != null) {
                val scToolCall = serverContent.optJSONObject("toolCall")
                if (scToolCall != null) {
                    val functionCalls = scToolCall.optJSONArray("functionCalls")
                    if (functionCalls != null) {
                        for (i in 0 until functionCalls.length()) {
                            val call = functionCalls.getJSONObject(i)
                            val name = call.optString("name", "")
                            val id = call.optString("id", "")
                            val args = call.optJSONObject("args") ?: JSONObject()
                            if (name.isNotEmpty()) {
                                Log.i(TAG, "Gemini invoked toolCall (serverContent): $name (id=$id)")
                                listener.onToolCall(id, name, args)
                            }
                        }
                    }
                }

                val inputTrans = serverContent.optJSONObject("inputTranscription")
                if (inputTrans != null) {
                    var userText = inputTrans.optString("text", "").trim()
                    if (userText.isEmpty()) {
                        val parts = inputTrans.optJSONArray("parts")
                        if (parts != null) {
                            val sb = StringBuilder()
                            for (p in 0 until parts.length()) {
                                val pObj = parts.optJSONObject(p)
                                sb.append(pObj?.optString("text", "") ?: "")
                            }
                            userText = sb.toString().trim()
                        }
                    }
                    if (userText.isNotBlank()) {
                        listener.onUserTextReceived(userText)
                    }
                }

                var hasOutputTranscriptionText = false
                val outputTrans = serverContent.optJSONObject("outputTranscription")
                if (outputTrans != null) {
                    var outText = outputTrans.optString("text", "")
                    if (outText.isEmpty()) {
                        val parts = outputTrans.optJSONArray("parts")
                        if (parts != null) {
                            val sb = StringBuilder()
                            for (p in 0 until parts.length()) {
                                val pObj = parts.optJSONObject(p)
                                sb.append(pObj?.optString("text", "") ?: "")
                            }
                            outText = sb.toString()
                        }
                    }
                    if (outText.isNotEmpty()) {
                        hasOutputTranscriptionText = true
                        listener.onAssistantTextReceived(outText)
                    }
                }

                if (serverContent.optBoolean("interrupted", false)) {
                    Log.d(TAG, "Server signaled turn interrupted")
                    listener.onInterrupted()
                }

                val modelTurn = serverContent.optJSONObject("modelTurn")
                if (modelTurn != null) {
                    val parts = modelTurn.optJSONArray("parts")
                    if (parts != null) {
                        for (i in 0 until parts.length()) {
                            val part = parts.getJSONObject(i)
                            // Filter out internal thinking/reasoning parts (Gemini 2.5 thinking tokens)
                            val isThought = part.optBoolean("thought", false)
                            if (isThought) {
                                Log.d(TAG, "Suppressed model thought part: ${part.optString("text").take(40)}")
                                continue
                            }
                            val text = part.optString("text", "")
                            val isThinkingLeak = text.startsWith("**") && (
                                    text.contains("thinking", ignoreCase = true) ||
                                    text.contains("crafting", ignoreCase = true) ||
                                    text.contains("formulating", ignoreCase = true) ||
                                    text.contains("acknowledge", ignoreCase = true) ||
                                    text.contains("inquire", ignoreCase = true) ||
                                    text.contains("greeting", ignoreCase = true)
                            )
                            if (text.isNotEmpty() && !isThinkingLeak && !hasOutputTranscriptionText) {
                                listener.onAssistantTextReceived(text)
                            }

                            val inlineData = part.optJSONObject("inlineData")
                            if (inlineData != null) {
                                val base64Data = inlineData.optString("data", "")
                                if (base64Data.length > 8) {
                                    val pcmBytes = Base64.decode(base64Data, Base64.DEFAULT)
                                    if (pcmBytes.size >= 16) {
                                        val validLen = pcmBytes.size and 1.inv()
                                        val aligned = if (validLen == pcmBytes.size) pcmBytes else pcmBytes.copyOf(validLen)
                                        listener.onAudioDataReceived(aligned)
                                    }
                                }
                            }
                        }
                    }
                }

                val isTurnDone = serverContent.optBoolean("turnComplete", false) ||
                                 serverContent.optBoolean("generationComplete", false) ||
                                 serverContent.optBoolean("endOfTurn", false)
                if (isTurnDone) {
                    Log.d(TAG, "Server signaled turnComplete/generationComplete")
                    listener.onTurnCompleted()
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error parsing incoming server JSON: ${e.message}", e)
        }
    }

    fun sendToolResponse(callId: String, functionName: String, result: JSONObject) {
        try {
            val msg = JSONObject().apply {
                put("tool_response", JSONObject().apply {
                    put("function_responses", JSONArray().put(JSONObject().apply {
                        put("id", callId)
                        put("name", functionName)
                        put("response", result)
                    }))
                })
            }
            webSocket?.send(msg.toString())
            Log.d(TAG, "Sent tool_response for $functionName: $result")
        } catch (e: Exception) {
            Log.e(TAG, "sendToolResponse failed: ${e.message}", e)
        }
    }

    fun sendAudioChunk(pcm16k: ByteArray) {
        if (!isConnected.get() || !isSetupComplete.get() || pcm16k.isEmpty()) return

        try {
            val base64Audio = Base64.encodeToString(pcm16k, Base64.NO_WRAP)
            val json = "{\"realtimeInput\":{\"audio\":{\"mimeType\":\"audio/pcm;rate=16000\",\"data\":\"$base64Audio\"}}}"
            webSocket?.send(json)
        } catch (e: Exception) {
            Log.e(TAG, "Error sending audio chunk: ${e.message}")
        }
    }

    private var mediaChunksSent = 0
    private val lastVideoFrameSentAt = AtomicLong(0L)

    /**
     * Streams real-time screen frames to Gemini Live (BidiGenerateContent).
     */
    fun sendMediaChunk(jpegBytes: ByteArray) {
        if (!isConnected.get() || !isSetupComplete.get() || jpegBytes.isEmpty()) return
        // Gemini Live accepts video as a continuous realtimeInput stream at up to 1 FPS.
        // Enforce the cap here so periodic and post-action frames share one rate limiter.
        val now = android.os.SystemClock.elapsedRealtime()
        while (true) {
            val previous = lastVideoFrameSentAt.get()
            if (now - previous < 1000L) return
            if (lastVideoFrameSentAt.compareAndSet(previous, now)) break
        }
        try {
            val base64Image = Base64.encodeToString(jpegBytes, Base64.NO_WRAP)
            val json = "{\"realtimeInput\":{\"video\":{\"mimeType\":\"image/jpeg\",\"data\":\"$base64Image\"}}}"
            val sent = webSocket?.send(json) ?: false
            mediaChunksSent++
            if (mediaChunksSent % 10 == 1) {
                Log.i(TAG, "Sent video frame #$mediaChunksSent to Gemini Live (sent=$sent, size=${jpegBytes.size / 1024} KB)")
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error sending media chunk: ${e.message}")
        }
    }

    /**
     * In Gemini Live BidiGenerateContent, streaming audio via realtimeInput handles turn-taking
     * natively via server-side neural VAD. Sending empty client_content cancels active generation.
     */
    fun sendAudioStreamEnd() {
        // No-op: server-side VAD handles turn completion smoothly
    }

    /**
     * Sends a text prompt to Gemini Live using the client_content turn protocol.
     */
    fun sendClientContent(text: String) {
        if (!isConnected.get() || !isSetupComplete.get() || text.isBlank()) return
        try {
            val msg = JSONObject().apply {
                put("client_content", JSONObject().apply {
                    put("turns", JSONArray().put(JSONObject().apply {
                        put("role", "user")
                        put("parts", JSONArray().put(JSONObject().apply {
                            put("text", text)
                        }))
                    }))
                    put("turn_complete", true)
                })
            }
            webSocket?.send(msg.toString())
            Log.d(TAG, "Sent client_content: $text")
        } catch (e: Exception) {
            Log.e(TAG, "sendClientContent failed: ${e.message}", e)
        }
    }

    private fun startSessionRenewal() {
        sessionRenewalJob?.cancel()
        sessionRenewalJob = coroutineScope?.launch(Dispatchers.IO) {
            delay(GeminiConstants.SESSION_RENEWAL_MS)
            if (isActive && !isManuallyStopped.get()) {
                Log.d(TAG, "9-minute session threshold reached. Seamlessly renewing session...")
                webSocket?.close(1000, "Session renewal")
            }
        }
    }

    private fun scheduleReconnect(minDelayMs: Long = 1000L) {
        reconnectJob?.cancel()
        val attempt = reconnectAttempts.incrementAndGet().coerceAtMost(6)
        val expDelay = (1000L shl (attempt - 1)).coerceAtMost(25_000L)
        val backoffMs = maxOf(minDelayMs, expDelay)
        reconnectJob = coroutineScope?.launch(Dispatchers.IO) {
            Log.d(TAG, "Scheduling reconnect attempt #$attempt in ${backoffMs}ms...")
            delay(backoffMs)
            if (!isManuallyStopped.get()) {
                Log.d(TAG, "Attempting auto-reconnect #$attempt...")
                initiateConnection()
            }
        }
    }

    private fun stopTimers() {
        sessionRenewalJob?.cancel()
        sessionRenewalJob = null
    }

    fun disconnect() {
        isManuallyStopped.set(true)
        stopTimers()
        reconnectJob?.cancel()
        reconnectJob = null
        isConnected.set(false)

        try {
            webSocket?.close(1000, "Client stopped session")
        } catch (e: Exception) {
            Log.e(TAG, "Error closing webSocket: ${e.message}")
        } finally {
            webSocket = null
        }
        listener.onConnectionStateChanged("OFFLINE")
    }
}
