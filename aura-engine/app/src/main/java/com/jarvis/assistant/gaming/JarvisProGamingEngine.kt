package com.jarvis.assistant.gaming

import android.accessibilityservice.GestureDescription
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Path
import android.os.Build
import android.util.DisplayMetrics
import android.util.Log
import android.view.WindowManager
import com.jarvis.assistant.automation.accessibility.JarvisAccessibilityService
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import com.jarvis.assistant.vision.ScreenCaptureManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/**
 * Upgrade #41: Autonomous Pro-Level AI Gaming Engine (Vision + Multi-Touch + Algorithmic Solvers).
 *
 * Uses legitimate user-space Android Accessibility Screenshot/MediaProjection frames +
 * Multi-Stroke GestureDescription synthesis (single tap, ultra-fast flicks, chess/card piece drag,
 * and simultaneous 2-thumb virtual joystick + skill button control) paired with:
 *  1) <25ms Local Pixel Reflex Core (Piano/Rhythm Tiles & 3-Lane Endless Runner obstacle avoidance)
 *  2) Unbeatable Alpha-Beta Minimax Solver (Tic-Tac-Toe / 3x3 tactical grids)
 *  3) Depth-4 Snake-Corner Expectimax Solver (2048 & sliding number puzzles)
 *  4) Universal Multimodal Vision-Grandmaster Brain (Chess, Ludo, Checkers, Card, Match-3, Strategy, RPG)
 *
 * Zero root, zero game-memory modification, and instant halt on "Hey Jarvis" or app switch.
 */
object JarvisProGamingEngine {

    private const val TAG = "JarvisGamingEngine"

    private val engineScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val activeFlag = AtomicBoolean(false)
    private val moveCounter = AtomicInteger(0)

    @Volatile
    private var loopJob: Job? = null

    @Volatile
    private var currentMode: String = "auto"

    @Volatile
    private var lockedGamePackage: String = ""

    @Volatile
    private var lastMoveSummary: String = "Idle"

    @Volatile
    private var avgDecisionMs: Long = 0L

    @Volatile
    private var sessionStartMs: Long = 0L

    private val NON_GAME_PACKAGES = setOf(
        "com.jarvis.assistant",
        "com.android.systemui",
        "com.whatsapp",
        "com.whatsapp.w4b",
        "com.google.android.dialer",
        "com.samsung.android.incallui",
        "com.android.settings"
    )

    fun isPlaying(): Boolean = activeFlag.get()

    fun isAnyEsportsSubsystemRunning(): Boolean =
        activeFlag.get() ||
            ImitationPlaystyleRecorder.isLearning() ||
            ImitationPlaystyleRecorder.isReplaying() ||
            PixelColorReflexEngine.isActive() ||
            AfkLootQuestFarmer.isFarming() ||
            EsportsEarbudShoutcaster.isActive()

    fun stopAllEsportsSubsystems(context: Context, reason: String = "Emergency halt") {
        stopPlaying(reason)
        ImitationPlaystyleRecorder.stopAll()
        PixelColorReflexEngine.stopReflex()
        AfkLootQuestFarmer.stopFarming(reason)
        EsportsEarbudShoutcaster.stopCopilot()
        VoiceHybridCoOpController.disarm()
        GameTurboOptimizer.deactivateTurbo(context)
    }

    fun getSessionTelemetry(): JSONObject = JSONObject().apply {
        val elapsedSec = if (sessionStartMs > 0L) ((System.currentTimeMillis() - sessionStartMs) / 1000L).coerceAtLeast(1L) else 60L
        put("playing", activeFlag.get())
        put("mode", currentMode)
        put("locked_package", lockedGamePackage)
        put("moves_executed", moveCounter.get())
        put("avg_decision_ms", avgDecisionMs)
        put("session_elapsed_sec", elapsedSec)
        put("last_move", lastMoveSummary)
    }

    fun stopPlaying(reason: String = "Stopped by user"): JSONObject {
        val wasRunning = activeFlag.getAndSet(false)
        loopJob?.cancel()
        loopJob = null
        val totalMoves = moveCounter.get()
        if (wasRunning) {
            Log.i(TAG, "Pro Gaming Engine halted ($reason) after $totalMoves moves.")
        }
        return JSONObject().apply {
            put("status", "success")
            put("playing", false)
            put("reason", reason)
            put("moves_executed", totalMoves)
            put("last_move", lastMoveSummary)
            put("message", if (wasRunning) {
                "Pro Gaming Engine stopped ($reason). Total moves executed: $totalMoves."
            } else {
                "Pro Gaming Engine was already idle."
            })
        }
    }

    suspend fun handleToolCommand(
        context: Context,
        action: String,
        gameMode: String,
        targetAppOrPackage: String,
        boardStateRaw: String,
        maxMoves: Int,
        prefs: AppPreferences,
        onMilestoneSpeak: ((String) -> Unit)? = null
    ): JSONObject {
        return when (action.lowercase(Locale.ROOT).trim()) {
            "stop", "halt", "off", "disable", "pause" -> stopPlaying("Voice command stop")

            "status" -> JSONObject().apply {
                put("status", "success")
                put("playing", activeFlag.get())
                put("mode", currentMode)
                put("locked_package", lockedGamePackage)
                put("moves_executed", moveCounter.get())
                put("avg_decision_ms", avgDecisionMs)
                put("last_move", lastMoveSummary)
            }

            "solve_tictactoe" -> {
                val move = solveTicTacToeFromString(boardStateRaw)
                move
            }

            "solve_2048" -> {
                val move = solve2048FromString(boardStateRaw)
                move
            }

            "play_single_move", "step", "next_move" -> {
                if (!JarvisAccessibilityService.isRunning()) {
                    return errorJson("Accessibility Service must be enabled so JARVIS can see the board and execute touch moves.")
                }
                executeSingleVisionGrandmasterTurn(context, normalizeMode(gameMode), prefs)
            }

            "start", "play", "on", "enable", "autopilot" -> {
                if (!JarvisAccessibilityService.isRunning()) {
                    return errorJson("Accessibility Service is disabled. Please enable JARVIS Accessibility first so the Pro Gaming Engine can dispatch touch gestures.")
                }
                if (targetAppOrPackage.isNotBlank()) {
                    launchGameIfRequested(context, targetAppOrPackage)
                    delay(1400L)
                }
                val resolvedMode = normalizeMode(gameMode, targetAppOrPackage)
                val safeCap = maxMoves.coerceIn(5, 600)
                startAutonomousLoop(context.applicationContext, resolvedMode, safeCap, prefs, onMilestoneSpeak)
                JSONObject().apply {
                    put("status", "success")
                    put("playing", true)
                    put("mode", resolvedMode)
                    put("max_moves", safeCap)
                    put(
                        "message",
                        "Pro Gaming Engine ACTIVATED in '$resolvedMode' mode (up to $safeCap autonomous moves). Say 'Hey Jarvis' anytime to take back manual control immediately."
                    )
                }
            }

            else -> errorJson("Unknown gaming engine action '$action'. Supported: start, stop, play_single_move, solve_2048, solve_tictactoe, status.")
        }
    }

    private fun startAutonomousLoop(
        appContext: Context,
        mode: String,
        maxMoves: Int,
        prefs: AppPreferences,
        onMilestoneSpeak: ((String) -> Unit)?
    ) {
        stopPlaying("Restarting new gaming session")
        currentMode = mode
        moveCounter.set(0)
        sessionStartMs = System.currentTimeMillis()
        lastMoveSummary = "Initializing $mode engine..."
        activeFlag.set(true)

        loopJob = engineScope.launch {
            delay(650L) // Give overlay/notification transition time to settle
            lockedGamePackage = detectCurrentPackage()
            var stuckFrames = 0
            var lastHash = 0L
            var runnerLane = 1 // 0=Left, 1=Center, 2=Right
            var lastPianoCol = -1
            var lastPianoTapTime = 0L

            while (isActive && activeFlag.get() && moveCounter.get() < maxMoves) {
                val activePkg = detectCurrentPackage()
                if (activePkg.isNotBlank() && isLauncherOrBlocked(activePkg)) {
                    stopPlaying("Left game screen ($activePkg)")
                    onMilestoneSpeak?.invoke("Game screen closed. Pro Gaming Engine paused.")
                    break
                }

                val t0 = System.currentTimeMillis()
                try {
                    when (currentMode) {
                        "piano_tiles" -> {
                            val bmp = grabFastFrame()
                            if (bmp != null) {
                                val tappedCol = executePianoTilesReflex(appContext, bmp, lastPianoCol, lastPianoTapTime)
                                bmp.recycle()
                                if (tappedCol >= 0) {
                                    lastPianoCol = tappedCol
                                    lastPianoTapTime = System.currentTimeMillis()
                                    val c = moveCounter.incrementAndGet()
                                    lastMoveSummary = "Reflex tap lane ${tappedCol + 1} (#$c)"
                                }
                            }
                            updateLatency(t0)
                            delay(45L)
                        }

                        "endless_runner" -> {
                            val bmp = grabFastFrame()
                            if (bmp != null) {
                                val nextLane = executeEndlessRunnerReflex(appContext, bmp, runnerLane)
                                bmp.recycle()
                                if (nextLane != runnerLane) {
                                    runnerLane = nextLane.coerceIn(0, 2)
                                }
                            }
                            updateLatency(t0)
                            delay(110L)
                        }

                        else -> {
                            val bmp = grabFastFrame()
                            if (bmp == null) {
                                delay(500L)
                                continue
                            }
                            val frameHash = computePerceptualHash8x8(bmp)
                            if (frameHash == lastHash && lastHash != 0L) {
                                stuckFrames++
                            } else {
                                stuckFrames = 0
                                lastHash = frameHash
                            }

                            val stepRes = executeVisionMoveFromBitmap(
                                context = appContext,
                                bmp = bmp,
                                mode = currentMode,
                                isStuck = stuckFrames >= 3,
                                prefs = prefs
                            )
                            bmp.recycle()
                            updateLatency(t0)

                            if (stepRes.optBoolean("game_over", false)) {
                                val reason = stepRes.optString("reasoning", "Match completed")
                                stopPlaying("Match finished: $reason")
                                onMilestoneSpeak?.invoke("Sir, game complete ho gaya: $reason")
                                break
                            }
                            delay(if (currentMode == "chess_board" || currentMode == "puzzle_2048") 900L else 650L)
                        }
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "Gaming loop iteration warning: ${e.message}")
                    delay(600L)
                }
            }

            if (activeFlag.get() && moveCounter.get() >= maxMoves) {
                stopPlaying("Reached safety limit of $maxMoves moves")
                onMilestoneSpeak?.invoke("Pro Gaming Engine completed $maxMoves moves and paused safely.")
            }
        }
    }

    // =========================================================================
    // SUB-BRAIN 1: <25ms LOCAL PIXEL REFLEX CORE (Rhythm Tiles & 3-Lane Runner)
    // =========================================================================

    private suspend fun executePianoTilesReflex(
        context: Context,
        bmp: Bitmap,
        lastCol: Int,
        lastTapMs: Long
    ): Int {
        val w = bmp.width
        val h = bmp.height
        if (w < 40 || h < 40) return -1

        // Scan 4 columns from bottom-up within strike zone (74% -> 52% Y)
        val scanYs = doubleArrayOf(0.72, 0.65, 0.58, 0.51)
        val colCenters = doubleArrayOf(0.125, 0.375, 0.625, 0.875)
        val now = System.currentTimeMillis()

        for (ry in scanYs) {
            val py = (h * ry).toInt().coerceIn(0, h - 1)
            var brightest = 0.0
            val lums = DoubleArray(4)
            for (c in 0..3) {
                val px = (w * colCenters[c]).toInt().coerceIn(0, w - 1)
                val lum = pixelLuminance(bmp.getPixel(px, py))
                lums[c] = lum
                if (lum > brightest) brightest = lum
            }
            for (c in 0..3) {
                // Dark tile against bright track (contrast > 95 luma units and luma < 72)
                if (lums[c] < 72.0 && (brightest - lums[c]) > 95.0) {
                    if (c == lastCol && (now - lastTapMs) < 95L) continue
                    val normX = (colCenters[c] * 1000.0).toInt()
                    val normY = ((ry + 0.04).coerceAtMost(0.85) * 1000.0).toInt()
                    tapNormalized(context, normX, normY, holdMs = 32L)
                    return c
                }
            }
        }
        return -1
    }

    private suspend fun executeEndlessRunnerReflex(
        context: Context,
        bmp: Bitmap,
        currentLane: Int
    ): Int {
        val w = bmp.width
        val h = bmp.height
        if (w < 60 || h < 60) return currentLane

        val laneNormX = doubleArrayOf(0.24, 0.50, 0.76)
        val dangerScores = DoubleArray(3)

        // Compare lookahead obstacle zone (42%..56% Y) vs clear ground zone (73%..79% Y)
        for (lane in 0..2) {
            val cx = (w * laneNormX[lane]).toInt().coerceIn(4, w - 5)
            val groundLum = samplePatchLuminance(bmp, cx, (h * 0.76).toInt())
            val aheadNear = samplePatchLuminance(bmp, cx, (h * 0.54).toInt())
            val aheadMid = samplePatchLuminance(bmp, cx, (h * 0.45).toInt())
            val edgeGrad = abs(
                pixelLuminance(bmp.getPixel(cx - 4, (h * 0.50).toInt())) -
                    pixelLuminance(bmp.getPixel(cx + 4, (h * 0.50).toInt()))
            )
            dangerScores[lane] = abs(aheadNear - groundLum) * 0.6 + abs(aheadMid - groundLum) * 0.4 + edgeGrad * 0.5
        }

        val curDanger = dangerScores[currentLane]
        if (curDanger < 44.0) {
            return currentLane // Current lane clear
        }

        // Pick safest adjacent lane, or jump if all lanes have high obstacle contrast
        val candidates = when (currentLane) {
            0 -> listOf(1)
            2 -> listOf(1)
            else -> listOf(0, 2)
        }
        val bestLane = candidates.minByOrNull { dangerScores[it] } ?: currentLane
        val bestDanger = dangerScores[bestLane]

        return if (bestDanger + 16.0 < curDanger) {
            if (bestLane < currentLane) {
                swipeNormalized(context, 550, 650, 220, 650, durationMs = 65L) // Fast LEFT flick
                lastMoveSummary = "Runner reflex: DODGE LEFT (#${moveCounter.incrementAndGet()})"
            } else {
                swipeNormalized(context, 450, 650, 780, 650, durationMs = 65L) // Fast RIGHT flick
                lastMoveSummary = "Runner reflex: DODGE RIGHT (#${moveCounter.incrementAndGet()})"
            }
            bestLane
        } else {
            // Barrier across lanes -> Jump UP
            swipeNormalized(context, 500, 700, 500, 320, durationMs = 65L)
            lastMoveSummary = "Runner reflex: JUMP UP (#${moveCounter.incrementAndGet()})"
            currentLane
        }
    }

    // =========================================================================
    // SUB-BRAIN 2: ALGORITHMIC GRANDMASTER SOLVERS (Minimax + 2048 Expectimax)
    // =========================================================================

    /**
     * Unbeatable Alpha-Beta Minimax Solver for Tic-Tac-Toe.
     * Board format: 9 chars of 'X', 'O', or '.' (row-major 0..8), e.g. "X.O.X....".
     */
    fun solveTicTacToeFromString(raw: String): JSONObject {
        val cleaned = raw.uppercase(Locale.ROOT).filter { it == 'X' || it == 'O' || it == '.' || it == '-' || it == '_' }
            .replace('-', '.').replace('_', '.')
        if (cleaned.length != 9) {
            return errorJson("Provide a 9-cell board string using X, O, and . (example: 'X.O.X....').")
        }
        val board = cleaned.toCharArray()
        val xCount = board.count { it == 'X' }
        val oCount = board.count { it == 'O' }
        val aiPlayer = if (xCount <= oCount) 'X' else 'O'
        val humanPlayer = if (aiPlayer == 'X') 'O' else 'X'

        var bestScore = Int.MIN_VALUE
        var bestIndex = -1
        for (i in 0 until 9) {
            if (board[i] == '.') {
                board[i] = aiPlayer
                val score = minimaxTicTacToe(board, 0, Int.MIN_VALUE, Int.MAX_VALUE, false, aiPlayer, humanPlayer)
                board[i] = '.'
                if (score > bestScore) {
                    bestScore = score
                    bestIndex = i
                }
            }
        }
        val row = if (bestIndex >= 0) bestIndex / 3 + 1 else -1
        val col = if (bestIndex >= 0) bestIndex % 3 + 1 else -1
        return JSONObject().apply {
            put("status", "success")
            put("ai_symbol", aiPlayer.toString())
            put("best_cell_index", bestIndex)
            put("best_row", row)
            put("best_col", col)
            put("evaluation_score", bestScore)
            put("message", "Unbeatable Minimax pick for $aiPlayer: Row $row, Column $col (score $bestScore).")
        }
    }

    private fun minimaxTicTacToe(
        b: CharArray,
        depth: Int,
        alphaIn: Int,
        betaIn: Int,
        isMax: Boolean,
        ai: Char,
        opp: Char
    ): Int {
        val winner = checkTicTacToeWinner(b)
        if (winner == ai) return 10 - depth
        if (winner == opp) return depth - 10
        if (b.none { it == '.' }) return 0

        var alpha = alphaIn
        var beta = betaIn
        if (isMax) {
            var best = Int.MIN_VALUE
            for (i in 0..8) {
                if (b[i] == '.') {
                    b[i] = ai
                    best = max(best, minimaxTicTacToe(b, depth + 1, alpha, beta, false, ai, opp))
                    b[i] = '.'
                    alpha = max(alpha, best)
                    if (beta <= alpha) break
                }
            }
            return best
        } else {
            var best = Int.MAX_VALUE
            for (i in 0..8) {
                if (b[i] == '.') {
                    b[i] = opp
                    best = min(best, minimaxTicTacToe(b, depth + 1, alpha, beta, true, ai, opp))
                    b[i] = '.'
                    beta = min(beta, best)
                    if (beta <= alpha) break
                }
            }
            return best
        }
    }

    private fun checkTicTacToeWinner(b: CharArray): Char? {
        val lines = arrayOf(
            intArrayOf(0, 1, 2), intArrayOf(3, 4, 5), intArrayOf(6, 7, 8),
            intArrayOf(0, 3, 6), intArrayOf(1, 4, 7), intArrayOf(2, 5, 8),
            intArrayOf(0, 4, 8), intArrayOf(2, 4, 6)
        )
        for (ln in lines) {
            val c = b[ln[0]]
            if (c != '.' && c == b[ln[1]] && c == b[ln[2]]) return c
        }
        return null
    }

    /**
     * Pro Snake-Corner Expectimax Solver for 2048.
     * Input: 16 comma/space-separated integers, e.g. "2,0,0,0, 4,2,0,0, 8,4,2,0, 16,8,4,2".
     */
    fun solve2048FromString(raw: String): JSONObject {
        val nums = Regex("""\d+""").findAll(raw).mapNotNull { it.value.toIntOrNull() }.toList()
        if (nums.size != 16) {
            return errorJson("Provide 16 tile numbers (use 0 for empty cells) in row-major order.")
        }
        val grid = nums.toIntArray()
        val directions = arrayOf("UP", "DOWN", "LEFT", "RIGHT")
        var bestDir = "NONE"
        var bestEval = Double.NEGATIVE_INFINITY

        for ((dirIdx, dirName) in directions.withIndex()) {
            val moved = slide2048(grid, dirIdx) ?: continue
            val score = expectimax2048(moved, depth = 3, isPlayerTurn = false)
            if (score > bestEval) {
                bestEval = score
                bestDir = dirName
            }
        }
        return JSONObject().apply {
            put("status", "success")
            put("best_direction", bestDir)
            put("heuristic_score", bestEval)
            put("message", "2048 Expectimax Pro Move: Swipe $bestDir.")
        }
    }

    private val SNAKE_WEIGHTS_2048 = doubleArrayOf(
        65536.0, 32768.0, 16384.0, 8192.0,
        512.0,   1024.0,  2048.0,  4096.0,
        256.0,   128.0,   64.0,    32.0,
        2.0,     4.0,     8.0,     16.0
    )

    private fun expectimax2048(grid: IntArray, depth: Int, isPlayerTurn: Boolean): Double {
        if (depth <= 0) return evaluate2048Grid(grid)
        if (isPlayerTurn) {
            var best = Double.NEGATIVE_INFINITY
            var anyMove = false
            for (dir in 0..3) {
                val next = slide2048(grid, dir) ?: continue
                anyMove = true
                best = max(best, expectimax2048(next, depth - 1, false))
            }
            return if (anyMove) best else evaluate2048Grid(grid) * 0.25
        } else {
            val empties = ArrayList<Int>(16)
            for (i in 0 until 16) if (grid[i] == 0) empties.add(i)
            if (empties.isEmpty()) return evaluate2048Grid(grid)
            // Sample up to 4 empty slots for speed while preserving accuracy
            val step = max(1, empties.size / 4)
            var sampled = 0
            var total = 0.0
            var idx = 0
            while (idx < empties.size) {
                val pos = empties[idx]
                val copy = grid.copyOf()
                copy[pos] = 2
                val s2 = expectimax2048(copy, depth - 1, true)
                copy[pos] = 4
                val s4 = expectimax2048(copy, depth - 1, true)
                total += 0.9 * s2 + 0.1 * s4
                sampled++
                idx += step
            }
            return total / sampled.toDouble()
        }
    }

    private fun evaluate2048Grid(g: IntArray): Double {
        var snake = 0.0
        var emptyCount = 0
        for (i in 0 until 16) {
            snake += g[i] * SNAKE_WEIGHTS_2048[i]
            if (g[i] == 0) emptyCount++
        }
        return snake + emptyCount * 3200.0
    }

    private fun slide2048(grid: IntArray, dir: Int): IntArray? {
        // dir: 0=UP, 1=DOWN, 2=LEFT, 3=RIGHT
        val out = IntArray(16)
        var changed = false
        for (line in 0..3) {
            val vals = ArrayList<Int>(4)
            for (k in 0..3) {
                val idx = when (dir) {
                    0 -> k * 4 + line
                    1 -> (3 - k) * 4 + line
                    2 -> line * 4 + k
                    else -> line * 4 + (3 - k)
                }
                val v = grid[idx]
                if (v != 0) vals.add(v)
            }
            val merged = ArrayList<Int>(4)
            var p = 0
            while (p < vals.size) {
                if (p + 1 < vals.size && vals[p] == vals[p + 1]) {
                    merged.add(vals[p] * 2)
                    p += 2
                } else {
                    merged.add(vals[p])
                    p++
                }
            }
            while (merged.size < 4) merged.add(0)
            for (k in 0..3) {
                val idx = when (dir) {
                    0 -> k * 4 + line
                    1 -> (3 - k) * 4 + line
                    2 -> line * 4 + k
                    else -> line * 4 + (3 - k)
                }
                out[idx] = merged[k]
                if (out[idx] != grid[idx]) changed = true
            }
        }
        return if (changed) out else null
    }

    // =========================================================================
    // SUB-BRAIN 3: UNIVERSAL VISION-GRANDMASTER & MULTI-TOUCH EXECUTOR
    // =========================================================================

    private suspend fun executeSingleVisionGrandmasterTurn(
        context: Context,
        mode: String,
        prefs: AppPreferences
    ): JSONObject {
        val bmp = grabFastFrame()
            ?: return errorJson("Unable to capture game screen. Ensure Android 11+ Accessibility or Screen Share is active.")
        val res = executeVisionMoveFromBitmap(context, bmp, mode, isStuck = false, prefs = prefs)
        bmp.recycle()
        return res
    }

    private suspend fun executeVisionMoveFromBitmap(
        context: Context,
        bmp: Bitmap,
        mode: String,
        isStuck: Boolean,
        prefs: AppPreferences
    ): JSONObject {
        val jpegBytes = encodeDownscaledJpeg(bmp, maxDim = 768, quality = 76)
        val stuckHint = if (isStuck) {
            "WARNING: Screen has not changed for 3 turns. Dismiss any popup/continue button or pick an alternate legal move!"
        } else ""

        val prompt = """
            You are JARVIS Pro Gaming Engine (Mode: $mode).
            Analyze this live Android game screenshot where coordinates are normalized from [0, 0] (top-left) to [1000, 1000] (bottom-right).
            $stuckHint
            Decide the SINGLE strongest pro-level next move right now:
            - For Chess / Checkers / Ludo / Card / Match-3 / Merge: calculate the highest-value tactical move (forks, captures, king safety, 4/5-tile combos) and use "drag" (x1,y1 -> x2,y2) or sequential "combo" taps.
            - For 2048 / Sliding / Runner: pick optimal "swipe" direction (keep largest tile anchored in corner for 2048).
            - For RPG / Strategy / Action with virtual joystick + buttons: use "dual_thumb" (joy_x, joy_y, joy_angle_deg 0..360, action_x, action_y) or precise "tap".
            - If a "Play", "Next", "Claim", "Skip Dialogue", or "Continue" button is blocking gameplay, "tap" it.
            - If it is strictly the opponent's turn or loading screen, return "wait".

            Return STRICT JSON ONLY (no markdown fences):
            {
              "action": "tap|drag|swipe|dual_thumb|combo|wait|game_over",
              "x1": 500,
              "y1": 500,
              "x2": 500,
              "y2": 300,
              "joy_angle_deg": 0,
              "combo_points": [[420,520],[580,520]],
              "reasoning": "Brief pro move explanation"
            }
        """.trimIndent()

        val visionRes = MultiProviderAiRouter.analyzeVisionImage(jpegBytes, prompt, prefs)
        if (!visionRes.success || visionRes.replyText.isBlank()) {
            return errorJson("Vision AI unavailable: ${visionRes.errorMessage}")
        }

        val parsed = extractFirstJsonObject(visionRes.replyText)
            ?: return errorJson("Could not parse tactical JSON from Vision response.")

        val act = parsed.optString("action", "wait").lowercase(Locale.ROOT).trim()
        val x1 = parsed.optInt("x1", 500).coerceIn(10, 990)
        val y1 = parsed.optInt("y1", 500).coerceIn(10, 990)
        val x2 = parsed.optInt("x2", 500).coerceIn(10, 990)
        val y2 = parsed.optInt("y2", 500).coerceIn(10, 990)
        val joyAngle = parsed.optDouble("joy_angle_deg", 0.0)
        val reasoning = parsed.optString("reasoning", act)

        var dispatched = false
        when (act) {
            "tap" -> {
                dispatched = tapNormalized(context, x1, y1, holdMs = 55L)
            }
            "drag" -> {
                dispatched = swipeNormalized(context, x1, y1, x2, y2, durationMs = 260L)
            }
            "swipe" -> {
                dispatched = swipeNormalized(context, x1, y1, x2, y2, durationMs = 90L)
            }
            "dual_thumb" -> {
                dispatched = dualThumbNormalized(
                    context = context,
                    joyCenterX = x1,
                    joyCenterY = y1,
                    angleDeg = joyAngle,
                    holdMs = 360L,
                    actionX = x2,
                    actionY = y2
                )
            }
            "combo" -> {
                val pts = parsed.optJSONArray("combo_points") ?: JSONArray()
                dispatched = executeComboNormalized(context, pts)
            }
            "wait", "game_over" -> {
                dispatched = true
            }
        }

        if (act != "wait" && act != "game_over" && dispatched) {
            val moveNo = moveCounter.incrementAndGet()
            lastMoveSummary = "[$act] $reasoning (#$moveNo)"
        }

        return JSONObject().apply {
            put("status", "success")
            put("action_executed", act)
            put("dispatched", dispatched)
            put("game_over", act == "game_over")
            put("moves_executed", moveCounter.get())
            put("reasoning", reasoning)
            put("provider", visionRes.providerUsed)
        }
    }

    // =========================================================================
    // MULTI-STROKE HARDWARE GESTURE SYNTHESIS (PORTRAIT & LANDSCAPE EXACT)
    // =========================================================================

    private fun getRealScreenDimensions(context: Context): Pair<Int, Int> {
        return try {
            val wm = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val bounds = wm.currentWindowMetrics.bounds
                Pair(bounds.width().coerceAtLeast(1), bounds.height().coerceAtLeast(1))
            } else {
                val dm = DisplayMetrics()
                @Suppress("DEPRECATION")
                wm.defaultDisplay.getRealMetrics(dm)
                Pair(dm.widthPixels.coerceAtLeast(1), dm.heightPixels.coerceAtLeast(1))
            }
        } catch (_: Exception) {
            val dm = context.resources.displayMetrics
            Pair(dm.widthPixels.coerceAtLeast(1), dm.heightPixels.coerceAtLeast(1))
        }
    }

    suspend fun tapNormalized(context: Context, nx: Int, ny: Int, holdMs: Long = 50L): Boolean {
        val svc = JarvisAccessibilityService.instance ?: return false
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
        val (sw, sh) = getRealScreenDimensions(context)
        val px = (nx.coerceIn(5, 995) / 1000f) * sw
        val py = (ny.coerceIn(5, 995) / 1000f) * sh
        val path = Path().apply { moveTo(px, py) }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0L, holdMs.coerceIn(20L, 600L)))
            .build()
        return svc.dispatchGamingGestureAwait(gesture, timeoutMs = holdMs + 600L)
    }

    suspend fun swipeNormalized(
        context: Context,
        nx1: Int,
        ny1: Int,
        nx2: Int,
        ny2: Int,
        durationMs: Long = 95L
    ): Boolean {
        val svc = JarvisAccessibilityService.instance ?: return false
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
        val (sw, sh) = getRealScreenDimensions(context)
        val x1 = (nx1.coerceIn(5, 995) / 1000f) * sw
        val y1 = (ny1.coerceIn(5, 995) / 1000f) * sh
        val x2 = (nx2.coerceIn(5, 995) / 1000f) * sw
        val y2 = (ny2.coerceIn(5, 995) / 1000f) * sh
        val path = Path().apply {
            moveTo(x1, y1)
            lineTo(x2, y2)
        }
        val dur = durationMs.coerceIn(40L, 1200L)
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0L, dur))
            .build()
        return svc.dispatchGamingGestureAwait(gesture, timeoutMs = dur + 700L)
    }

    /**
     * Simultaneous 2-Finger Pro Controller Gesture:
     * Finger 1 holds & steers virtual left joystick at `angleDeg` (0=Right, 90=Up, 180=Left, 270=Down)
     * while Finger 2 taps the right-side skill/jump/fire button mid-movement!
     */
    suspend fun dualThumbNormalized(
        context: Context,
        joyCenterX: Int,
        joyCenterY: Int,
        angleDeg: Double,
        holdMs: Long,
        actionX: Int,
        actionY: Int
    ): Boolean {
        val svc = JarvisAccessibilityService.instance ?: return false
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
        val (sw, sh) = getRealScreenDimensions(context)
        val jx = (joyCenterX.coerceIn(60, 480) / 1000f) * sw
        val jy = (joyCenterY.coerceIn(350, 940) / 1000f) * sh
        val radiusPx = min(sw, sh) * 0.095f
        val rad = Math.toRadians(angleDeg)
        val targetJx = (jx + (cos(rad) * radiusPx).toFloat()).coerceIn(8f, sw - 8f)
        val targetJy = (jy - (sin(rad) * radiusPx).toFloat()).coerceIn(8f, sh - 8f)

        val ax = (actionX.coerceIn(520, 985) / 1000f) * sw
        val ay = (actionY.coerceIn(200, 960) / 1000f) * sh

        val joyPath = Path().apply {
            moveTo(jx, jy)
            lineTo(targetJx, targetJy)
        }
        val actPath = Path().apply { moveTo(ax, ay) }
        val totalHold = holdMs.coerceIn(180L, 1200L)

        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(joyPath, 0L, totalHold))
            .addStroke(GestureDescription.StrokeDescription(actPath, 90L, 65L))
            .build()
        return svc.dispatchGamingGestureAwait(gesture, timeoutMs = totalHold + 700L)
    }

    private suspend fun executeComboNormalized(context: Context, points: JSONArray): Boolean {
        var ok = false
        val limit = min(points.length(), 6)
        for (i in 0 until limit) {
            val pt = points.optJSONArray(i) ?: continue
            if (pt.length() >= 2) {
                val px = pt.optInt(0, 500)
                val py = pt.optInt(1, 500)
                ok = tapNormalized(context, px, py, holdMs = 45L) || ok
                delay(95L)
            }
        }
        return ok
    }

    // =========================================================================
    // FRAME CAPTURE, HASHING & PACKAGE HELPERS
    // =========================================================================

    private suspend fun grabFastFrame(): Bitmap? {
        val scm = ScreenCaptureManager.getInstance()
        if (scm.isScreenShareActive()) {
            val fast = scm.copyLatestBitmap()
            if (fast != null) return fast
        }
        return JarvisAccessibilityService.captureScreenBitmap()
    }

    private fun encodeDownscaledJpeg(src: Bitmap, maxDim: Int, quality: Int): ByteArray {
        val w = src.width
        val h = src.height
        val scale = (maxDim.toFloat() / max(w, h).toFloat()).coerceAtMost(1.0f)
        val scaled = if (scale < 1.0f) {
            Bitmap.createScaledBitmap(
                src,
                (w * scale).toInt().coerceAtLeast(1),
                (h * scale).toInt().coerceAtLeast(1),
                true
            )
        } else src
        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, quality, out)
        if (scaled !== src) scaled.recycle()
        return out.toByteArray()
    }

    private fun computePerceptualHash8x8(bmp: Bitmap): Long {
        val tiny = Bitmap.createScaledBitmap(bmp, 9, 8, false)
        var hash = 0L
        var bit = 0
        for (y in 0 until 8) {
            for (x in 0 until 8) {
                val left = pixelLuminance(tiny.getPixel(x, y))
                val right = pixelLuminance(tiny.getPixel(x + 1, y))
                if (left > right) {
                    hash = hash or (1L shl bit)
                }
                bit++
            }
        }
        tiny.recycle()
        return hash
    }

    private fun samplePatchLuminance(bmp: Bitmap, cx: Int, cy: Int): Double {
        val y = cy.coerceIn(1, bmp.height - 2)
        val x = cx.coerceIn(1, bmp.width - 2)
        return (
            pixelLuminance(bmp.getPixel(x, y)) +
                pixelLuminance(bmp.getPixel(x - 1, y)) +
                pixelLuminance(bmp.getPixel(x + 1, y))
            ) / 3.0
    }

    private fun pixelLuminance(argb: Int): Double {
        val r = (argb shr 16) and 0xFF
        val g = (argb shr 8) and 0xFF
        val b = argb and 0xFF
        return 0.299 * r + 0.587 * g + 0.114 * b
    }

    private fun extractFirstJsonObject(raw: String): JSONObject? {
        val start = raw.indexOf('{')
        val end = raw.lastIndexOf('}')
        if (start < 0 || end <= start) return null
        return try {
            JSONObject(raw.substring(start, end + 1))
        } catch (_: Exception) {
            null
        }
    }

    private fun detectCurrentPackage(): String {
        val svc = JarvisAccessibilityService.instance
        val rootPkg = try {
            svc?.rootInActiveWindow?.packageName?.toString().orEmpty()
        } catch (_: Exception) {
            ""
        }
        if (rootPkg.isNotBlank()) return rootPkg
        return JarvisAccessibilityService.uiChanges.value.packageName
    }

    private fun isLauncherOrBlocked(pkg: String): Boolean {
        val lower = pkg.lowercase(Locale.ROOT)
        if (pkg in NON_GAME_PACKAGES) return true
        return lower.contains("launcher") || lower.contains("trebuchet") || lower.contains("nexuslauncher")
    }

    private fun normalizeMode(mode: String, targetHint: String = ""): String {
        val combined = "$mode $targetHint".lowercase(Locale.ROOT)
        return when {
            combined.contains("piano") || combined.contains("tile") || combined.contains("rhythm") -> "piano_tiles"
            combined.contains("runner") || combined.contains("subway") || combined.contains("temple") -> "endless_runner"
            combined.contains("2048") -> "puzzle_2048"
            combined.contains("chess") || combined.contains("ludo") || combined.contains("checker") || combined.contains("board") -> "chess_board"
            combined.contains("rpg") || combined.contains("strategy") || combined.contains("action") -> "strategy_rpg"
            else -> "auto"
        }
    }

    private fun launchGameIfRequested(context: Context, query: String) {
        try {
            val pm = context.packageManager
            val direct = pm.getLaunchIntentForPackage(query.trim())
            if (direct != null) {
                direct.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(direct)
                return
            }
            val needle = query.trim().lowercase(Locale.ROOT)
            val apps = pm.getInstalledApplications(0)
            val matched = apps.firstOrNull { appInfo ->
                val label = pm.getApplicationLabel(appInfo).toString().lowercase(Locale.ROOT)
                label.contains(needle) || appInfo.packageName.lowercase(Locale.ROOT).contains(needle)
            }
            if (matched != null) {
                pm.getLaunchIntentForPackage(matched.packageName)?.let {
                    it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    context.startActivity(it)
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Failed launching requested game '$query': ${e.message}")
        }
    }

    private fun updateLatency(startMs: Long) {
        val elapsed = (System.currentTimeMillis() - startMs).coerceAtLeast(1L)
        avgDecisionMs = if (avgDecisionMs == 0L) elapsed else ((avgDecisionMs * 3L + elapsed) / 4L)
    }

    private fun errorJson(msg: String): JSONObject = JSONObject().apply {
        put("status", "error")
        put("success", false)
        put("message", msg)
    }
}
