package com.jarvis.assistant.aura

import org.json.JSONObject
import kotlin.math.ceil

/**
 * Phase 14: bounded performance budgets for the preserved native engine.
 * Measurements must be supplied by a real device/profiler; this object does
 * not invent startup, battery, voice, Compose or DB results.
 */
object AuraPerformance {

    data class Budget(val metric: String, val max: Double, val unit: String, val deviceMeasured: Boolean)
    data class Sample(val metric: String, val value: Double, val at: Long)

    val BUDGETS = listOf(
        Budget("startup", 3000.0, "ms", false),
        Budget("memory", 96.0, "MB", false),
        Budget("cpu", 80.0, "%", false),
        Budget("battery", 2.0, "%/h", false),
        Budget("voice", 1800.0, "ms", false),
        Budget("ai", 8000.0, "ms", false),
        Budget("db", 250.0, "ms", false),
        Budget("network", 5000.0, "ms", false),
        Budget("background", 10000.0, "ms", false),
        Budget("compose", 16.0, "ms", false),
        Budget("tool", 15000.0, "ms", false)
    )

    private val samples = ArrayDeque<Sample>()
    private const val MAX_SAMPLES = 500
    private const val WINDOW_MS = 15L * 60L * 1000L

    @JvmStatic
    @Synchronized
    fun record(metric: String, value: Double, at: Long = System.currentTimeMillis()) {
        if (value < 0 || value.isNaN() || value.isInfinite()) return
        samples.addLast(Sample(metric, value, at))
        prune(at)
        while (samples.size > MAX_SAMPLES) samples.removeFirst()
    }

    @JvmStatic
    @Synchronized
    fun prune(now: Long = System.currentTimeMillis()) {
        while (samples.isNotEmpty() && now - samples.first().at >= WINDOW_MS) samples.removeFirst()
    }

    @JvmStatic
    @Synchronized
    fun p95(metric: String, now: Long = System.currentTimeMillis()): Double {
        val values = samples.filter { it.metric == metric && now - it.at < WINDOW_MS }
            .map { it.value }.sorted()
        if (values.isEmpty()) return 0.0
        val index = (ceil(values.size * 0.95).toInt() - 1).coerceIn(0, values.size - 1)
        return values[index]
    }

    @JvmStatic
    fun status(metric: String, now: Long = System.currentTimeMillis()): String {
        val budget = BUDGETS.firstOrNull { it.metric == metric } ?: return "unknown-metric"
        if (p95(metric, now) == 0.0 && samples.none { it.metric == metric }) return "no-data"
        return if (p95(metric, now) <= budget.max) "ok" else "exceeded"
    }

    /** Conservative, explicit battery-saver advice; no background work started here. */
    @JvmStatic
    fun shouldDeferBackground(batterySaver: Boolean, batteryPercent: Int): Boolean =
        batterySaver || batteryPercent in 1..15

    @JvmStatic
    fun policy(): JSONObject = JSONObject()
        .put("boundedSamples", MAX_SAMPLES)
        .put("slidingWindowMs", WINDOW_MS)
        .put("noUnmeasuredClaims", true)
        .put("deviceVerified", false)
        .put("budgets", BUDGETS.size)
}
