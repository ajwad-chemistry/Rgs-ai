package com.jarvis.assistant.automation.skills

import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.CopyOnWriteArrayList

data class SavedSkillStep(
    val toolName: String,
    val argsSummary: String
)

data class LearnedSkill(
    val id: String,
    val goal: String,
    val normalizedGoal: String,
    val steps: List<SavedSkillStep>,
    val successCount: Int,
    val updatedAt: Long
)

/**
 * Ported from Classic JARVIS SkillMemoryService + MacroRecorderService:
 * - Automatically records verified multi-step UI workflows during autonomous runs.
 * - Matches future similar goals via token-Jaccard similarity so Gemini replays
 *   learned paths with zero wasted trial-and-error steps.
 * - Supports explicit user commands to save, list, search, or delete learned skills/macros.
 */
object SkillMemoryEngine {
    private const val TAG = "SkillMemoryEngine"
    private const val PREF_FILE = "jarvis_learned_skills_v1"
    private const val KEY_SKILLS = "skills_json"
    private const val MAX_SKILLS = 60

    private val activeRunSteps = CopyOnWriteArrayList<SavedSkillStep>()

    fun normalizeGoal(raw: String): String {
        return raw.lowercase(Locale.ROOT)
            .replace(Regex("[^\\p{L}\\p{N}\\s]+"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
    }

    fun similarity(goalA: String, goalB: String): Double {
        val normA = normalizeGoal(goalA)
        val normB = normalizeGoal(goalB)
        if (normA.isEmpty() || normB.isEmpty()) return 0.0
        if (normA == normB) return 1.0

        val stopWords = setOf("jarvis", "please", "the", "a", "an", "to", "for", "karo", "kar", "do", "mera", "meri")
        val tokensA = normA.split(" ").filter { it.length >= 2 && it !in stopWords }.toSet()
        val tokensB = normB.split(" ").filter { it.length >= 2 && it !in stopWords }.toSet()
        if (tokensA.isEmpty() || tokensB.isEmpty()) return 0.0

        val intersection = tokensA.intersect(tokensB).size.toDouble()
        val union = tokensA.union(tokensB).size.toDouble()
        return if (union > 0.0) intersection / union else 0.0
    }

    fun resetActiveRun() {
        activeRunSteps.clear()
    }

    fun recordVerifiedStep(toolName: String, args: JSONObject) {
        val compactArgs = JSONObject().apply {
            val keys = args.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                // Never persist raw passwords or OTPs inside learned skill templates
                if (k.contains("password", ignoreCase = true) ||
                    k.contains("otp", ignoreCase = true) ||
                    k.contains("token", ignoreCase = true)
                ) {
                    put(k, "<user_secret>")
                } else {
                    put(k, args.opt(k))
                }
            }
        }.toString()
        val last = activeRunSteps.lastOrNull()
        if (last != null && last.toolName == toolName && last.argsSummary == compactArgs) return
        if (activeRunSteps.size < 40) {
            activeRunSteps.add(SavedSkillStep(toolName, compactArgs))
        }
    }

    fun commitActiveRunAsSkill(context: Context, goal: String) {
        val stepsSnapshot = activeRunSteps.toList()
        activeRunSteps.clear()
        if (goal.isBlank() || stepsSnapshot.size < 2) return
        saveOrUpdateSkill(context, goal, stepsSnapshot)
    }

    @Synchronized
    fun saveOrUpdateSkill(context: Context, goal: String, steps: List<SavedSkillStep>): LearnedSkill {
        val all = loadAll(context).toMutableList()
        val norm = normalizeGoal(goal)
        val existingIdx = all.indexOfFirst { similarity(it.normalizedGoal, norm) >= 0.85 }
        val now = System.currentTimeMillis()
        val updated = if (existingIdx >= 0) {
            val prev = all.removeAt(existingIdx)
            prev.copy(
                goal = goal.trim(),
                normalizedGoal = norm,
                steps = steps,
                successCount = prev.successCount + 1,
                updatedAt = now
            )
        } else {
            LearnedSkill(
                id = "skill_$now",
                goal = goal.trim(),
                normalizedGoal = norm,
                steps = steps,
                successCount = 1,
                updatedAt = now
            )
        }
        all.add(0, updated)
        while (all.size > MAX_SKILLS) {
            all.removeAt(all.lastIndex)
        }
        persistAll(context, all)
        Log.i(TAG, "Saved learned skill '${updated.goal}' (${updated.steps.size} steps)")
        return updated
    }

    fun findBestSkillHint(context: Context, goal: String): String? {
        if (goal.isBlank()) return null
        val all = loadAll(context)
        val best = all
            .map { it to similarity(goal, it.goal) }
            .filter { it.second >= 0.62 }
            .maxByOrNull { it.second }
            ?.first ?: return null

        val chain = best.steps.take(10).mapIndexed { idx, s ->
            "${idx + 1}. ${s.toolName}(${s.argsSummary})"
        }.joinToString(" -> ")
        return "[LEARNED SKILL MEMORY MATCH for '${best.goal}' (verified ${best.successCount}x): $chain]"
    }

    fun listSkillsReport(context: Context): String {
        val all = loadAll(context)
        if (all.isEmpty()) return "No learned skills saved yet. Complete any multi-step phone task and JARVIS will memorize it automatically."
        return all.take(12).mapIndexed { i, s ->
            "${i + 1}. \"${s.goal}\" (${s.steps.size} steps, used ${s.successCount}x)"
        }.joinToString("\n")
    }

    @Synchronized
    fun deleteSkill(context: Context, query: String): Boolean {
        val all = loadAll(context).toMutableList()
        val q = normalizeGoal(query)
        if (q == "all" || q == "clear all") {
            persistAll(context, emptyList())
            return true
        }
        val before = all.size
        all.removeAll { it.normalizedGoal.contains(q) || similarity(it.goal, q) >= 0.65 }
        if (all.size != before) {
            persistAll(context, all)
            return true
        }
        return false
    }

    private fun loadAll(context: Context): List<LearnedSkill> {
        val prefs = context.getSharedPreferences(PREF_FILE, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_SKILLS, null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            val list = mutableListOf<LearnedSkill>()
            for (i in 0 until arr.length()) {
                val obj = arr.getJSONObject(i)
                val stepArr = obj.optJSONArray("steps") ?: JSONArray()
                val steps = mutableListOf<SavedSkillStep>()
                for (j in 0 until stepArr.length()) {
                    val so = stepArr.getJSONObject(j)
                    steps.add(
                        SavedSkillStep(
                            toolName = so.optString("tool", ""),
                            argsSummary = so.optString("args", "{}")
                        )
                    )
                }
                if (steps.isNotEmpty()) {
                    list.add(
                        LearnedSkill(
                            id = obj.optString("id", "skill_$i"),
                            goal = obj.optString("goal", ""),
                            normalizedGoal = obj.optString("norm", ""),
                            steps = steps,
                            successCount = obj.optInt("count", 1),
                            updatedAt = obj.optLong("ts", 0L)
                        )
                    )
                }
            }
            list
        } catch (e: Exception) {
            Log.w(TAG, "Failed to parse skills JSON: ${e.message}")
            emptyList()
        }
    }

    private fun persistAll(context: Context, skills: List<LearnedSkill>) {
        val arr = JSONArray()
        for (s in skills) {
            arr.put(JSONObject().apply {
                put("id", s.id)
                put("goal", s.goal)
                put("norm", s.normalizedGoal)
                put("count", s.successCount)
                put("ts", s.updatedAt)
                put("steps", JSONArray().apply {
                    for (st in s.steps) {
                        put(JSONObject().apply {
                            put("tool", st.toolName)
                            put("args", st.argsSummary)
                        })
                    }
                })
            })
        }
        context.getSharedPreferences(PREF_FILE, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_SKILLS, arr.toString())
            .apply()
    }
}
