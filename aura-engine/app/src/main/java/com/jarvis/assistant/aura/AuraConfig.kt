package com.jarvis.assistant.aura

import android.content.Context
import org.json.JSONObject

/**
 * Loads the shared AURA configuration shipped as an Android asset.
 * The asset is a byte-identical copy of `aura-core/aura-config.json`, verified
 * by `scripts/verify-aura-config.mjs`. Nothing here renames or removes any
 * existing JARVIS / NAYRA identifier.
 */
object AuraConfig {

    private const val ASSET_NAME = "aura-config.json"

    @Volatile
    private var cached: JSONObject? = null

    @JvmStatic
    fun load(context: Context): JSONObject {
        cached?.let { return it }
        val text = context.assets.open(ASSET_NAME).bufferedReader().use { it.readText() }
        val parsed = JSONObject(text)
        if (parsed.optInt("schemaVersion") != 1) {
            throw IllegalStateException("Unsupported AURA config version")
        }
        cached = parsed
        return parsed
    }

    @JvmStatic
    fun brand(config: JSONObject): JSONObject = config.getJSONObject("brand")

    @JvmStatic
    fun assistantName(config: JSONObject): String = brand(config).optString("assistant", "Zoya")

    @JvmStatic
    fun tagline(config: JSONObject): String = brand(config).optString("tagline", "Now Aura in Your Pocket.")

    @JvmStatic
    fun creatorOwner(config: JSONObject): String = brand(config).optString("creatorOwner", "Abdurrehman Sir")

    @JvmStatic
    fun modes(config: JSONObject): List<JSONObject> {
        val array = config.getJSONObject("persona").getJSONArray("modes")
        return (0 until array.length()).map { array.getJSONObject(it) }
    }

    @JvmStatic
    fun limits(config: JSONObject): JSONObject = config.getJSONObject("limits")

    @JvmStatic
    fun subscriptionPolicy(config: JSONObject): String =
        config.getJSONObject("subscription").optString("policy", "free")

    @JvmStatic
    fun paymentEnforced(config: JSONObject): Boolean =
        config.getJSONObject("subscription").optBoolean("enforcePayment", false)

    @JvmStatic
    fun ownerEnforcement(config: JSONObject): String =
        config.getJSONObject("owner").optString("enforcement", "server-side-only")
}
