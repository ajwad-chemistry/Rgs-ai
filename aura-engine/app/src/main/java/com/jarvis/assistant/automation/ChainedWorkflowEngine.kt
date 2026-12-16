package com.jarvis.assistant.automation

import android.content.Context
import android.os.Environment
import com.jarvis.assistant.automation.whatsapp.ScheduledMessageManager
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.intelligence.PersonalKnowledgeGraph
import com.jarvis.assistant.network.LiveWebSearchEngine
import com.jarvis.assistant.network.MultiProviderAiRouter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Upgrade #61: Multi-App Chained Workflow Pipeline ("1 Sentence = Up to 5 Connected Tasks").
 *
 * Chains sequential actions (`web_search` -> `ai_summarize` -> `save_report` -> `copy_clipboard`
 * -> `remember_graph` -> `schedule_whatsapp`) automatically passing output from step N to step N+1!
 */
object ChainedWorkflowEngine {

    suspend fun handleCommand(
        context: Context,
        workflowGoal: String,
        stepsCsv: String,
        targetRecipient: String,
        reminderDelayMinutes: Int,
        prefs: AppPreferences
    ): JSONObject = withContext(Dispatchers.IO) {
        if (workflowGoal.isBlank()) {
            return@withContext JSONObject().put("status", "error").put("message", "workflow_goal is required.")
        }

        val steps = stepsCsv.split(",", "->", "|")
            .map { it.trim().lowercase(Locale.ROOT) }
            .filter { it.isNotEmpty() }
            .ifEmpty { listOf("web_search", "ai_summarize", "save_report") }
            .take(5)

        var runningContext = workflowGoal
        val stepLogs = JSONArray()
        var savedReportPath = ""

        for ((idx, step) in steps.withIndex()) {
            when {
                step.contains("search") || step.contains("web") -> {
                    val sRes = LiveWebSearchEngine.searchLive(workflowGoal, "general", prefs)
                    runningContext = "Query: $workflowGoal\nLive Web Data:\n${sRes.toString().take(3500)}"
                    stepLogs.put("Step ${idx + 1} [web_search]: Fetched live web intelligence.")
                }

                step.contains("summar") || step.contains("ai") || step.contains("draft") -> {
                    val prompt = """
                        Synthesize a clean, executive, actionable summary/output for the goal "$workflowGoal" using this context:
                        $runningContext
                    """.trimIndent()
                    val out = MultiProviderAiRouter.simpleTextCompletion(prompt, prefs).trim()
                    if (out.isNotBlank()) runningContext = out
                    stepLogs.put("Step ${idx + 1} [ai_summarize]: Generated structured synthesis (${runningContext.length} chars).")
                }

                step.contains("save") || step.contains("file") || step.contains("report") -> {
                    val dir = File(
                        Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS),
                        "JARVIS_Workflows"
                    ).apply { mkdirs() }
                    val stamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
                    val f = File(dir, "JARVIS_Workflow_$stamp.md")
                    f.writeText("# JARVIS Chained Workflow Report\n\n**Goal:** $workflowGoal\n\n$runningContext\n")
                    savedReportPath = f.absolutePath
                    stepLogs.put("Step ${idx + 1} [save_report]: Saved to ${f.name}.")
                }

                step.contains("clip") || step.contains("copy") -> {
                    SmartClipboardFormFiller.handleCommand(context, "copy_clip", runningContext, "", prefs)
                    stepLogs.put("Step ${idx + 1} [copy_clipboard]: Copied workflow output to Clipboard Vault.")
                }

                step.contains("graph") || step.contains("memory") || step.contains("remember") -> {
                    PersonalKnowledgeGraph.handleCommand(
                        context = context,
                        action = "remember",
                        subject = workflowGoal.take(40),
                        relation = "workflow_result",
                        targetOrNote = runningContext.take(300)
                    )
                    stepLogs.put("Step ${idx + 1} [knowledge_graph]: Stored result in Second-Brain Graph.")
                }

                step.contains("schedule") || step.contains("remind") || step.contains("whatsapp") -> {
                    if (targetRecipient.isNotBlank()) {
                        val mins = if (reminderDelayMinutes > 0) reminderDelayMinutes else 5
                        ScheduledMessageManager.handleCommand(
                            context = context,
                            action = "add",
                            channel = "whatsapp",
                            recipient = targetRecipient,
                            message = runningContext.take(700),
                            delayMinutes = mins,
                            hour = -1,
                            minute = -1
                        )
                        stepLogs.put("Step ${idx + 1} [schedule_whatsapp]: Queued for '$targetRecipient' in ${mins}m.")
                    } else {
                        stepLogs.put("Step ${idx + 1} [schedule_whatsapp]: Skipped (no target_recipient provided).")
                    }
                }
            }
        }

        JSONObject().apply {
            put("status", "success")
            put("steps_executed", stepLogs)
            if (savedReportPath.isNotBlank()) put("saved_report_path", savedReportPath)
            put("final_output", runningContext.take(1800))
        }
    }
}
