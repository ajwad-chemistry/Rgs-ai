package com.jarvis.assistant.aura

import org.json.JSONObject

/**
 * Phase 7: bounded AI Brain state model for the preserved engine.
 *
 * Mirrors the backend `brain.ts` contract: a plan is capped by maxSteps and
 * maxWallMs, and a step may advance ONLY when its outcome is verified. This
 * class does not execute archived tools; execution goes through the shared
 * registry on the backend. No uncontrolled loops, no fabricated success.
 */
data class BrainStep(
    val id: String,
    val description: String,
    val toolId: String? = null,
    var status: String = "pending",
    var result: String = "",
    var error: String = "",
    var attempts: Int = 0
)

data class BrainPlan(
    val id: String,
    val goal: String,
    val steps: List<BrainStep>,
    var state: String = "planning",
    var currentStep: Int = 0,
    val createdAt: Long = System.currentTimeMillis(),
    val startedAt: Long = System.currentTimeMillis()
) {
    val maxSteps: Int get() = 8
    val maxWallMs: Long get() = 120_000L
}

object AuraBrain {

    @JvmStatic
    fun createPlan(goal: String, id: String): BrainPlan {
        val chunks = goal.split(Regex("(?i)\\b(?:then|aur phir|uske baad|after that|and then)\\b|;"))
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .take(8)
        val parts = if (chunks.isEmpty()) listOf(goal.trim()) else chunks
        val steps = parts.mapIndexed { index, part ->
            BrainStep(id = "$id-s${index + 1}", description = part.take(200))
        }
        return BrainPlan(id = id, goal = goal.take(500), steps = steps)
    }

    @JvmStatic
    fun withinBudget(plan: BrainPlan, now: Long): Boolean =
        plan.steps.size <= plan.maxSteps && (now - plan.startedAt) <= plan.maxWallMs

    /** A step advances only on an explicitly verified success. */
    @JvmStatic
    fun applyOutcome(plan: BrainPlan, stepIndex: Int, verified: Boolean, detail: String, retryable: Boolean): String {
        if (stepIndex !in plan.steps.indices) return "invalid_step"
        if (!withinBudget(plan, System.currentTimeMillis())) {
            plan.state = "failed"
            return "budget_exceeded"
        }
        val step = plan.steps[stepIndex]
        step.attempts += 1
        if (verified) {
            step.status = "completed"
            step.result = detail.take(300)
            step.error = ""
            plan.currentStep = stepIndex + 1
            plan.state = if (plan.currentStep >= plan.steps.size) "completed" else "executing"
            return "completed"
        }
        step.error = detail.take(300)
        if (retryable && step.attempts <= 1) {
            plan.state = "recovering"
            return "retry"
        }
        step.status = "failed"
        plan.state = "failed"
        return "failed"
    }

    @JvmStatic
    fun compress(plan: BrainPlan, maxChars: Int = 1200): String {
        val lines = mutableListOf("Goal: ${plan.goal.take(160)}", "State: ${plan.state} · Step ${plan.currentStep}/${plan.steps.size}")
        for (step in plan.steps) {
            val detail = (if (step.result.isNotEmpty()) step.result else step.error).replace(Regex("\\s+"), " ").take(140)
            lines += "- [${step.status}] ${step.description.take(100)}${if (detail.isNotEmpty()) ": $detail" else ""}"
        }
        return lines.joinToString("\n").take(maxChars)
    }

    @JvmStatic
    fun toJson(plan: BrainPlan): JSONObject = JSONObject()
        .put("id", plan.id)
        .put("goal", plan.goal)
        .put("state", plan.state)
        .put("currentStep", plan.currentStep)
        .put("steps", plan.steps.size)
        .put("compressed", compress(plan))
}
