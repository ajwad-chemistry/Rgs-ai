package com.jarvis.assistant.network

import android.util.Log
import com.jarvis.assistant.data.preferences.AppPreferences
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.net.URI
import java.util.Locale
import java.util.UUID
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

data class McpToolSpec(
    val name: String,
    val description: String,
    val inputSchemaJson: String
)

data class McpServerConfig(
    val id: String = UUID.randomUUID().toString().take(8),
    val name: String,
    val url: String,
    val authToken: String = "",
    val customHeaderName: String = "Authorization",
    val enabled: Boolean = true,
    val cachedTools: List<McpToolSpec> = emptyList()
)

data class McpSyncResult(
    val success: Boolean,
    val tools: List<McpToolSpec>,
    val message: String
)

/**
 * Production Model Context Protocol (MCP) Client for JARVIS Android.
 * Supports:
 *  - Streamable HTTP JSON-RPC 2.0 (`application/json` & `text/event-stream` responses)
 *  - SSE MCP Servers (discovers `event: endpoint` + posts JSON-RPC messages)
 * Compatible with Zapier MCP, Composio MCP, n8n MCP Trigger, Home Assistant MCP,
 * Cloudflare Workers MCP, Notion/Supabase remote MCP, and self-hosted FastMCP servers.
 */
object McpClientManager {
    private const val TAG = "McpClientManager"
    private val rpcCounter = AtomicInteger(1)

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .build()
    }

    fun loadServers(prefs: AppPreferences): MutableList<McpServerConfig> {
        val raw = prefs.mcpServersJson.trim()
        if (raw.isEmpty()) return mutableListOf()
        return try {
            val arr = JSONArray(raw)
            val list = ArrayList<McpServerConfig>(arr.length())
            for (i in 0 until arr.length()) {
                val obj = arr.getJSONObject(i)
                val toolsArr = obj.optJSONArray("cachedTools") ?: JSONArray()
                val tools = ArrayList<McpToolSpec>(toolsArr.length())
                for (j in 0 until toolsArr.length()) {
                    val t = toolsArr.getJSONObject(j)
                    tools.add(
                        McpToolSpec(
                            name = t.optString("name", ""),
                            description = t.optString("description", ""),
                            inputSchemaJson = t.optString("inputSchemaJson", "{\"type\":\"object\",\"properties\":{}}")
                        )
                    )
                }
                list.add(
                    McpServerConfig(
                        id = obj.optString("id", UUID.randomUUID().toString().take(8)),
                        name = obj.optString("name", "MCP Server"),
                        url = obj.optString("url", ""),
                        authToken = obj.optString("authToken", ""),
                        customHeaderName = obj.optString("customHeaderName", "Authorization"),
                        enabled = obj.optBoolean("enabled", true),
                        cachedTools = tools.filter { it.name.isNotBlank() }
                    )
                )
            }
            list
        } catch (e: Exception) {
            Log.w(TAG, "Failed parsing saved MCP servers: ${e.message}")
            mutableListOf()
        }
    }

    fun saveServers(prefs: AppPreferences, servers: List<McpServerConfig>) {
        val arr = JSONArray()
        for (s in servers) {
            val toolsArr = JSONArray()
            for (t in s.cachedTools) {
                toolsArr.put(
                    JSONObject().apply {
                        put("name", t.name)
                        put("description", t.description)
                        put("inputSchemaJson", t.inputSchemaJson)
                    }
                )
            }
            arr.put(
                JSONObject().apply {
                    put("id", s.id)
                    put("name", s.name.trim())
                    put("url", s.url.trim())
                    put("authToken", s.authToken.trim())
                    put("customHeaderName", s.customHeaderName.trim().ifEmpty { "Authorization" })
                    put("enabled", s.enabled)
                    put("cachedTools", toolsArr)
                }
            )
        }
        prefs.mcpServersJson = arr.toString()
    }

    fun getEnabledToolSummary(prefs: AppPreferences): JSONObject {
        val servers = loadServers(prefs).filter { it.enabled && it.url.isNotBlank() }
        val serverArray = JSONArray()
        var totalTools = 0
        for (s in servers) {
            val tNames = JSONArray()
            for (t in s.cachedTools) {
                tNames.put(JSONObject().apply {
                    put("tool_name", t.name)
                    put("description", t.description)
                })
                totalTools++
            }
            serverArray.put(
                JSONObject().apply {
                    put("server_id", s.id)
                    put("server_name", s.name)
                    put("url", s.url)
                    put("tools", tNames)
                }
            )
        }
        return JSONObject().apply {
            put("status", "success")
            put("enabled_servers", servers.size)
            put("total_cached_tools", totalTools)
            put("servers", serverArray)
            put(
                "message",
                if (servers.isEmpty()) "No MCP servers connected yet. User can add MCP servers in Settings -> MCP Servers."
                else "Connected to ${servers.size} MCP server(s) with $totalTools available tool(s)."
            )
        }
    }

    suspend fun connectAndSyncTools(server: McpServerConfig): McpSyncResult = withContext(Dispatchers.IO) {
        val cleanUrl = server.url.trim()
        if (!cleanUrl.startsWith("http://") && !cleanUrl.startsWith("https://")) {
            return@withContext McpSyncResult(false, emptyList(), "URL must start with https:// or http://")
        }

        try {
            val (postEndpoint, sessionId) = resolveEndpointAndInitialize(server)
            val listPayload = JSONObject().apply {
                put("jsonrpc", "2.0")
                put("id", rpcCounter.incrementAndGet())
                put("method", "tools/list")
                put("params", JSONObject())
            }

            val (respJson, _) = sendJsonRpcPost(server, postEndpoint, listPayload, sessionId)
            if (respJson.has("error")) {
                val err = respJson.optJSONObject("error")?.optString("message") ?: "MCP error"
                return@withContext McpSyncResult(false, emptyList(), "MCP tools/list error: $err")
            }

            val toolsArr = respJson.optJSONObject("result")?.optJSONArray("tools") ?: JSONArray()
            val discovered = ArrayList<McpToolSpec>(toolsArr.length())
            for (i in 0 until toolsArr.length()) {
                val item = toolsArr.getJSONObject(i)
                val name = item.optString("name", "").trim()
                if (name.isEmpty()) continue
                val desc = item.optString("description", "MCP tool from ${server.name}").trim()
                val schema = item.optJSONObject("inputSchema")
                    ?: JSONObject().put("type", "object").put("properties", JSONObject())
                discovered.add(McpToolSpec(name = name, description = desc, inputSchemaJson = schema.toString()))
            }

            McpSyncResult(
                success = true,
                tools = discovered,
                message = "Connected! Synced ${discovered.size} MCP tool(s) from '${server.name}'."
            )
        } catch (e: Exception) {
            Log.w(TAG, "MCP sync failed for ${server.url}: ${e.message}")
            McpSyncResult(false, emptyList(), "Connection failed: ${e.message?.take(140)}")
        }
    }

    suspend fun executeMcpTool(
        prefs: AppPreferences,
        serverQuery: String,
        toolName: String,
        arguments: JSONObject
    ): JSONObject = withContext(Dispatchers.IO) {
        val enabledServers = loadServers(prefs).filter { it.enabled && it.url.isNotBlank() }
        if (enabledServers.isEmpty()) {
            return@withContext JSONObject()
                .put("status", "error")
                .put("message", "No enabled MCP servers configured. Open Settings -> MCP Servers to connect one.")
        }

        val q = serverQuery.trim().lowercase(Locale.ROOT)
        val targetServer = enabledServers.firstOrNull { s ->
            (q.isNotEmpty() && (s.name.lowercase(Locale.ROOT).contains(q) || s.id.lowercase(Locale.ROOT) == q)) &&
                (s.cachedTools.isEmpty() || s.cachedTools.any { it.name.equals(toolName, ignoreCase = true) })
        } ?: enabledServers.firstOrNull { s ->
            s.cachedTools.any { it.name.equals(toolName, ignoreCase = true) }
        } ?: enabledServers.first()

        try {
            val (postEndpoint, sessionId) = resolveEndpointAndInitialize(targetServer)
            val callPayload = JSONObject().apply {
                put("jsonrpc", "2.0")
                put("id", rpcCounter.incrementAndGet())
                put("method", "tools/call")
                put("params", JSONObject().apply {
                    put("name", toolName.trim())
                    put("arguments", arguments)
                })
            }

            val (respJson, _) = sendJsonRpcPost(targetServer, postEndpoint, callPayload, sessionId)
            if (respJson.has("error")) {
                val errMsg = respJson.optJSONObject("error")?.optString("message") ?: "MCP tool execution failed"
                return@withContext JSONObject().put("status", "error").put("server", targetServer.name).put("message", errMsg)
            }

            val resultObj = respJson.optJSONObject("result") ?: JSONObject()
            val contentArr = resultObj.optJSONArray("content")
            val textOut = StringBuilder()
            if (contentArr != null) {
                for (i in 0 until contentArr.length()) {
                    val part = contentArr.optJSONObject(i) ?: continue
                    val t = part.optString("text", "")
                    if (t.isNotBlank()) {
                        if (textOut.isNotEmpty()) textOut.append("\n")
                        textOut.append(t)
                    }
                }
            }
            JSONObject().apply {
                put("status", if (resultObj.optBoolean("isError", false)) "error" else "success")
                put("server", targetServer.name)
                put("tool", toolName)
                put("output", if (textOut.isNotEmpty()) textOut.toString().take(8000) else resultObj.toString().take(8000))
            }
        } catch (e: Exception) {
            JSONObject()
                .put("status", "error")
                .put("server", targetServer.name)
                .put("message", "MCP tool call failed: ${e.message}")
        }
    }

    /**
     * Converts all cached tools across enabled MCP servers into OpenAI-compatible function specs
     * (`mcp__<serverId>__<toolName>`) so MultiProviderAiRouter can invoke them directly too!
     */
    fun buildDynamicOpenAiTools(prefs: AppPreferences): List<JSONObject> {
        val out = mutableListOf<JSONObject>()
        val servers = loadServers(prefs).filter { it.enabled && it.url.isNotBlank() }
        for (server in servers) {
            val safeServerId = server.id.replace(Regex("[^a-zA-Z0-9_-]"), "").take(10).ifEmpty { "srv" }
            for (tool in server.cachedTools.take(15)) {
                val safeTool = tool.name.replace(Regex("[^a-zA-Z0-9_-]"), "_").take(45)
                if (safeTool.isEmpty()) continue
                val schema = try {
                    JSONObject(tool.inputSchemaJson)
                } catch (_: Exception) {
                    JSONObject().put("type", "object").put("properties", JSONObject())
                }
                out.add(
                    JSONObject().apply {
                        put("type", "function")
                        put("function", JSONObject().apply {
                            put("name", "mcp__${safeServerId}__${safeTool}")
                            put("description", "[MCP:${server.name}] ${tool.description}".take(400))
                            put("parameters", schema)
                        })
                    }
                )
            }
        }
        return out
    }

    fun parseDynamicMcpFunctionName(fnName: String, prefs: AppPreferences): Pair<String, String>? {
        if (!fnName.startsWith("mcp__")) return null
        val rest = fnName.removePrefix("mcp__")
        val sep = rest.indexOf("__")
        if (sep <= 0) return null
        val srvPrefix = rest.substring(0, sep)
        val sanitizedTool = rest.substring(sep + 2)
        val server = loadServers(prefs).firstOrNull {
            it.id.replace(Regex("[^a-zA-Z0-9_-]"), "").take(10).equals(srvPrefix, ignoreCase = true)
        }
        val originalTool = server?.cachedTools?.firstOrNull {
            it.name.replace(Regex("[^a-zA-Z0-9_-]"), "_").take(45) == sanitizedTool
        }?.name ?: sanitizedTool
        return (server?.id ?: srvPrefix) to originalTool
    }

    private fun resolveEndpointAndInitialize(server: McpServerConfig): Pair<String, String?> {
        var targetUrl = server.url.trim()
        // If user explicitly provided an /sse endpoint, probe SSE first for an event: endpoint line
        if (targetUrl.endsWith("/sse", ignoreCase = true)) {
            discoverSsePostEndpoint(server, targetUrl)?.let { targetUrl = it }
        }

        val initPayload = JSONObject().apply {
            put("jsonrpc", "2.0")
            put("id", rpcCounter.incrementAndGet())
            put("method", "initialize")
            put("params", JSONObject().apply {
                put("protocolVersion", "2024-11-05")
                put("capabilities", JSONObject())
                put("clientInfo", JSONObject().put("name", "JARVIS-Android").put("version", "1.8.8"))
            })
        }

        val (initResp, sessionId) = sendJsonRpcPost(server, targetUrl, initPayload, null)
        if (!initResp.has("error")) {
            // Best-effort initialized notification
            try {
                val notifyPayload = JSONObject().apply {
                    put("jsonrpc", "2.0")
                    put("method", "notifications/initialized")
                }
                sendJsonRpcPost(server, targetUrl, notifyPayload, sessionId, expectJsonBody = false)
            } catch (_: Exception) {}
        }
        return targetUrl to sessionId
    }

    private fun discoverSsePostEndpoint(server: McpServerConfig, sseUrl: String): String? {
        return try {
            val reqBuilder = Request.Builder()
                .url(sseUrl)
                .header("Accept", "text/event-stream")
                .get()
            applyAuthHeader(reqBuilder, server)
            httpClient.newCall(reqBuilder.build()).execute().use { resp ->
                if (!resp.isSuccessful) return null
                val reader = resp.body?.charStream()?.buffered() ?: return null
                var eventType = ""
                for (lineIdx in 0 until 25) {
                    val line = reader.readLine() ?: break
                    when {
                        line.startsWith("event:") -> eventType = line.removePrefix("event:").trim()
                        line.startsWith("data:") -> {
                            val data = line.removePrefix("data:").trim()
                            if (eventType.equals("endpoint", ignoreCase = true) && data.isNotEmpty()) {
                                return if (data.startsWith("http://") || data.startsWith("https://")) {
                                    data
                                } else {
                                    URI(sseUrl).resolve(data).toString()
                                }
                            }
                        }
                    }
                }
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun sendJsonRpcPost(
        server: McpServerConfig,
        endpointUrl: String,
        payload: JSONObject,
        sessionId: String?,
        expectJsonBody: Boolean = true
    ): Pair<JSONObject, String?> {
        val builder = Request.Builder()
            .url(endpointUrl)
            .header("Content-Type", "application/json")
            .header("Accept", "application/json, text/event-stream")

        if (!sessionId.isNullOrBlank()) {
            builder.header("Mcp-Session-Id", sessionId)
        }
        applyAuthHeader(builder, server)
        builder.post(payload.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))

        httpClient.newCall(builder.build()).execute().use { resp ->
            val newSessionId = resp.header("Mcp-Session-Id") ?: resp.header("mcp-session-id") ?: sessionId
            val rawBody = resp.body?.string().orEmpty().trim()
            if (!resp.isSuccessful && resp.code != 202 && resp.code != 204) {
                throw IllegalStateException("HTTP ${resp.code}: ${rawBody.take(150)}")
            }
            if (!expectJsonBody || rawBody.isEmpty()) {
                return JSONObject() to newSessionId
            }
            // Handle Streamable HTTP servers that wrap JSON-RPC in SSE `data: {...}` lines
            if (rawBody.startsWith("event:") || rawBody.startsWith("data:")) {
                val jsonLines = rawBody.lineSequence()
                    .map { it.trim() }
                    .filter { it.startsWith("data:") }
                    .map { it.removePrefix("data:").trim() }
                    .filter { it.startsWith("{") }
                    .toList()
                val lastJson = jsonLines.lastOrNull() ?: "{}"
                return JSONObject(lastJson) to newSessionId
            }
            return JSONObject(rawBody) to newSessionId
        }
    }

    private fun applyAuthHeader(builder: Request.Builder, server: McpServerConfig) {
        val token = server.authToken.trim()
        if (token.isEmpty()) return
        val headerName = server.customHeaderName.trim().ifEmpty { "Authorization" }
        val headerVal = if (headerName.equals("Authorization", ignoreCase = true) &&
            !token.startsWith("Bearer ", ignoreCase = true) &&
            !token.startsWith("Basic ", ignoreCase = true)
        ) {
            "Bearer $token"
        } else {
            token
        }
        builder.header(headerName, headerVal)
    }
}
