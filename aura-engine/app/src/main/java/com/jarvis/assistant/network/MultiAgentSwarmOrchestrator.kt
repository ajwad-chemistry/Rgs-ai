package com.jarvis.assistant.network

import com.jarvis.assistant.data.preferences.AppPreferences
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import org.json.JSONObject

/**
 * Upgrade #32: Multi-Agent Parallel Worker Swarm (Researcher + Architect/Planner + Critic).
 */
object MultiAgentSwarmOrchestrator {

    suspend fun runSwarm(goal: String, prefs: AppPreferences): JSONObject = coroutineScope {
        val researcherDeferred = async(Dispatchers.IO) {
            val web = LiveWebSearchEngine.searchLive(goal, "general", prefs)
            MultiProviderAiRouter.simpleTextCompletion(
                systemPrompt = "Agent #1 (Deep Researcher): Extract hard facts, benchmarks, and current real-world data.",
                userPrompt = "Goal: $goal\nWeb Context: ${web.toString().take(3500)}",
                prefs = prefs
            ).replyText
        }

        val plannerDeferred = async(Dispatchers.IO) {
            MultiProviderAiRouter.simpleTextCompletion(
                systemPrompt = "Agent #2 (Lead System Planner): Design a concrete step-by-step execution blueprint.",
                userPrompt = "Goal: $goal",
                prefs = prefs
            ).replyText
        }

        val researchOut = researcherDeferred.await()
        val planOut = plannerDeferred.await()

        val criticSynthesis = MultiProviderAiRouter.simpleTextCompletion(
            systemPrompt = "Agent #3 (Chief Critic & Synthesizer): Audit the Researcher and Planner outputs, fix blind spots, and deliver the final authoritative master plan.",
            userPrompt = "Goal: $goal\n\n[Researcher]:\n$researchOut\n\n[Planner]:\n$planOut",
            prefs = prefs
        )

        JSONObject().apply {
            put("status", "success")
            put("agents_deployed", 3)
            put("master_synthesis", if (criticSynthesis.success) criticSynthesis.replyText else "$researchOut\n\n$planOut")
        }
    }
}
