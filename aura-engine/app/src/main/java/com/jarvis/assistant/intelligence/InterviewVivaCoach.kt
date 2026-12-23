package com.jarvis.assistant.intelligence

import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import org.json.JSONObject
import java.util.Locale

/**
 * Upgrade #55: Live Job Interview, University Viva & Presentation Confidence Co-Pilot.
 *
 * Runs realistic mock interviews/vivas for any job role or academic subject, evaluates the user's
 * spoken answer (clarity, filler words, technical depth /10), gives an improved sample answer,
 * and asks the next progressive question!
 */
object InterviewVivaCoach {
    @Volatile
    private var activeTopic: String = ""

    @Volatile
    private var currentQuestionNumber: Int = 0

    @Volatile
    private var lastAskedQuestion: String = ""

    private val FILLER_WORDS = listOf("um", "uh", "like", "basically", "actually", "matlab", "yani")

    suspend fun handleCommand(
        action: String,
        roleOrTopic: String,
        candidateAnswerOrNotes: String,
        prefs: AppPreferences
    ): JSONObject {
        return when (action.trim().lowercase(Locale.ROOT)) {
            "start", "begin" -> {
                activeTopic = roleOrTopic.ifBlank { "Software Engineering & Problem Solving" }
                currentQuestionNumber = 1
                val prompt = """
                    You are a friendly yet sharp Senior Interviewer / Viva Examiner conducting a session on: $activeTopic.
                    Ask Question #1 — concise, realistic, and engaging (2-3 sentences max).
                """.trimIndent()
                lastAskedQuestion = MultiProviderAiRouter.simpleTextCompletion(prompt, prefs).trim()
                JSONObject().apply {
                    put("status", "success")
                    put("topic", activeTopic)
                    put("question_number", currentQuestionNumber)
                    put("question", lastAskedQuestion)
                }
            }

            "evaluate_answer", "answer", "next" -> {
                if (candidateAnswerOrNotes.isBlank()) {
                    return JSONObject().put("status", "error").put("message", "Candidate answer text is empty.")
                }
                val words = candidateAnswerOrNotes.trim().split(Regex("\\s+"))
                val fillerCount = words.count { w -> FILLER_WORDS.contains(w.lowercase(Locale.ROOT).trim(',', '.')) }
                currentQuestionNumber++
                val topic = activeTopic.ifBlank { roleOrTopic.ifBlank { "General Interview" } }

                val prompt = """
                    You are JARVIS Executive Interview & Viva Coach ($topic).
                    Previous Question: $lastAskedQuestion
                    Candidate's Answer (${words.size} words, $fillerCount filler words): "$candidateAnswerOrNotes"
                    Provide:
                    1) Score (/10) on Confidence, Structure & Technical Depth
                    2) 1 key improvement tip + 1-sentence stronger phrasing
                    3) Question #$currentQuestionNumber to continue the mock interview!
                """.trimIndent()
                val coachReply = MultiProviderAiRouter.simpleTextCompletion(prompt, prefs).trim()
                lastAskedQuestion = coachReply.lines().lastOrNull { it.isNotBlank() } ?: lastAskedQuestion

                JSONObject().apply {
                    put("status", "success")
                    put("word_count", words.size)
                    put("filler_word_count", fillerCount)
                    put("next_question_number", currentQuestionNumber)
                    put("coach_feedback_and_next_question", coachReply)
                }
            }

            "presentation_cues", "teleprompter" -> {
                val prompt = """
                    Convert these presentation notes/topic into 5 ultra-crisp spoken cue cards (<10 words per bullet) for live earbud prompting:
                    Topic/Notes: ${candidateAnswerOrNotes.ifBlank { roleOrTopic }}
                """.trimIndent()
                val cues = MultiProviderAiRouter.simpleTextCompletion(prompt, prefs).trim()
                JSONObject().put("status", "success").put("earbud_cues", cues)
            }

            "stop", "end" -> {
                activeTopic = ""
                currentQuestionNumber = 0
                lastAskedQuestion = ""
                JSONObject().put("status", "success").put("message", "Interview/Viva session ended. Best of luck, Sir!")
            }

            else -> JSONObject().put("status", "success").put("active_topic", activeTopic).put("question_number", currentQuestionNumber)
        }
    }
}
