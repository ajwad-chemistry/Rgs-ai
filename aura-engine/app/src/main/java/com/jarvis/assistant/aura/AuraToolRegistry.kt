package com.jarvis.assistant.aura

import android.content.Context
import org.json.JSONObject

/**
 * Phase 6: native view of the SAME 91-tool catalog used by the web registry.
 *
 * This object only reads and reports. It never executes an archived tool and
 * never claims one works. Only `active-backend` tools may be dispatched, and
 * those are executed by the Express bridge, not from Kotlin.
 */
data class AuraTool(
    val id: String,
    val function: String,
    val category: String,
    val source: String,
    val status: String,
    val risk: String,
    val requiresConfirmation: Boolean,
    val permissions: List<String>,
    val verification: String
)

object AuraToolRegistry {

    private const val ASSET_NAME = "tool-catalog.json"

    @Volatile
    private var cached: List<AuraTool>? = null

    @JvmStatic
    fun load(context: Context): List<AuraTool> {
        cached?.let { return it }
        val text = context.assets.open(ASSET_NAME).bufferedReader().use { it.readText() }
        val root = JSONObject(text)
        val array = root.getJSONArray("tools")
        val result = ArrayList<AuraTool>(array.length())
        for (i in 0 until array.length()) {
            val t = array.getJSONObject(i)
            val permsArray = t.optJSONArray("permissions")
            val perms = ArrayList<String>()
            if (permsArray != null) {
                for (j in 0 until permsArray.length()) perms.add(permsArray.optString(j))
            }
            val security = t.optJSONObject("security") ?: JSONObject()
            result.add(
                AuraTool(
                    id = t.optString("id"),
                    function = t.optString("function"),
                    category = t.optString("category"),
                    source = t.optString("source"),
                    status = t.optString("status"),
                    risk = security.optString("risk", "low"),
                    requiresConfirmation = security.optBoolean("requiresConfirmation", false),
                    permissions = perms,
                    verification = t.optString("verification")
                )
            )
        }
        cached = result
        return result
    }

    @JvmStatic
    fun get(context: Context, id: String): AuraTool? = load(context).firstOrNull { it.id == id }

    /** Explicit, honest gate. Never returns true for an unverified tool. */
    @JvmStatic
    fun canExecute(context: Context, id: String): Pair<Boolean, String> {
        val tool = get(context, id) ?: return Pair(false, "Unknown tool id.")
        return when (tool.status) {
            "disabled-by-policy" -> Pair(false, "This social/call action is disabled by policy.")
            "native-archived" -> Pair(false, "Tool exists in the preserved JARVIS engine but is not integrated or verified in the active app.")
            "active-backend" -> if (tool.requiresConfirmation) {
                Pair(false, "Explicit confirmation is required for this consequential tool.")
            } else {
                Pair(true, "Verified backend executor.")
            }
            else -> Pair(false, "Unsupported tool status.")
        }
    }

    @JvmStatic
    fun stats(context: Context): JSONObject {
        val tools = load(context)
        val byStatus = JSONObject()
        for (tool in tools) byStatus.put(tool.status, byStatus.optInt(tool.status, 0) + 1)
        return JSONObject()
            .put("total", tools.size)
            .put("activeBackend", byStatus.optInt("active-backend", 0))
            .put("nativeArchived", byStatus.optInt("native-archived", 0))
            .put("disabledByPolicy", byStatus.optInt("disabled-by-policy", 0))
            .put("byStatus", byStatus)
    }
}
