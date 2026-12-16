package com.jarvis.assistant.intelligence

import com.jarvis.assistant.automation.accessibility.JarvisAccessibilityService
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.TimeUnit
import kotlin.math.pow

/**
 * Upgrade #62: Live Currency (`PKR/USD/SAR/AED/EUR/GBP/INR`), Live Crypto (`BTC/ETH/SOL/BNB/XRP`),
 * Loan EMI/Tax Calculator & Vision Handwritten/Book Math-Physics Solver.
 */
object CurrencyCryptoMathSolver {
    private val http = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(12, TimeUnit.SECONDS)
        .build()

    suspend fun handleCommand(
        mode: String,
        amount: Double,
        fromSymbol: String,
        toSymbol: String,
        annualRatePercent: Double,
        months: Int,
        mathQuery: String,
        prefs: AppPreferences
    ): JSONObject = withContext(Dispatchers.IO) {
        when (mode.trim().lowercase(Locale.ROOT)) {
            "currency", "fx", "convert" -> convertCurrency(
                amount = if (amount > 0.0) amount else 1.0,
                from = fromSymbol.ifBlank { "USD" }.uppercase(Locale.ROOT),
                to = toSymbol.ifBlank { "PKR" }.uppercase(Locale.ROOT)
            )

            "crypto", "coin" -> fetchCryptoPrice(
                coinSymbol = fromSymbol.ifBlank { "BTC" }.uppercase(Locale.ROOT),
                fiat = toSymbol.ifBlank { "USD" }.uppercase(Locale.ROOT),
                quantity = if (amount > 0.0) amount else 1.0
            )

            "emi", "loan" -> calculateLoanEmi(
                principal = amount,
                annualRatePct = annualRatePercent,
                months = months.coerceAtLeast(1)
            )

            "solve_screen_math", "camera_math" -> solveScreenMathOrScience(mathQuery, prefs)

            "solve_math" -> {
                val prompt = "Solve step-by-step clearly and verify the final numerical answer:\n$mathQuery"
                val ans = MultiProviderAiRouter.simpleTextCompletion(prompt, prefs).trim()
                JSONObject().put("status", "success").put("solution", ans)
            }

            else -> convertCurrency(if (amount > 0.0) amount else 1.0, "USD", "PKR")
        }
    }

    private fun convertCurrency(amount: Double, from: String, to: String): JSONObject {
        return try {
            val url = "https://open.er-api.com/v6/latest/$from"
            val body = http.newCall(Request.Builder().url(url).build()).execute().use { it.body?.string().orEmpty() }
            val json = JSONObject(body)
            val rates = json.getJSONObject("rates")
            val rate = rates.optDouble(to, -1.0)
            if (rate <= 0.0) {
                return JSONObject().put("status", "error").put("message", "Currency code '$to' not supported.")
            }
            val converted = Math.round(amount * rate * 100.0) / 100.0
            JSONObject().apply {
                put("status", "success")
                put("from", from)
                put("to", to)
                put("amount", amount)
                put("unit_rate", rate)
                put("converted_amount", converted)
                put("message", "$amount $from = $converted $to (Live Rate: 1 $from = $rate $to)")
            }
        } catch (e: Exception) {
            JSONObject().put("status", "error").put("message", "Currency fetch failed: ${e.message}")
        }
    }

    private fun fetchCryptoPrice(coinSymbol: String, fiat: String, quantity: Double): JSONObject {
        val idMap = mapOf(
            "BTC" to "bitcoin", "ETH" to "ethereum", "SOL" to "solana",
            "BNB" to "binancecoin", "XRP" to "ripple", "DOGE" to "dogecoin", "TON" to "the-open-network"
        )
        val coinId = idMap[coinSymbol] ?: coinSymbol.lowercase(Locale.ROOT)
        val vs = fiat.lowercase(Locale.ROOT)
        return try {
            val url = "https://api.coingecko.com/api/v3/simple/price?ids=$coinId&vs_currencies=$vs,usd&include_24hr_change=true"
            val body = http.newCall(Request.Builder().url(url).build()).execute().use { it.body?.string().orEmpty() }
            val coinObj = JSONObject(body).optJSONObject(coinId)
                ?: return JSONObject().put("status", "error").put("message", "Coin '$coinSymbol' not found.")
            val unitPrice = coinObj.optDouble(vs, coinObj.optDouble("usd", 0.0))
            val change24h = Math.round(coinObj.optDouble("${vs}_24h_change", coinObj.optDouble("usd_24h_change", 0.0)) * 100.0) / 100.0
            val totalVal = Math.round(unitPrice * quantity * 100.0) / 100.0
            JSONObject().apply {
                put("status", "success")
                put("coin", coinSymbol)
                put("unit_price", unitPrice)
                put("currency", if (coinObj.has(vs)) fiat else "USD")
                put("change_24h_percent", change24h)
                put("quantity_value", totalVal)
            }
        } catch (e: Exception) {
            JSONObject().put("status", "error").put("message", "Crypto lookup failed: ${e.message}")
        }
    }

    private fun calculateLoanEmi(principal: Double, annualRatePct: Double, months: Int): JSONObject {
        if (principal <= 0.0) return JSONObject().put("status", "error").put("message", "Principal must be > 0.")
        val monthlyRate = (annualRatePct / 12.0) / 100.0
        val emi = if (monthlyRate <= 0.0) {
            principal / months
        } else {
            val factor = (1.0 + monthlyRate).pow(months.toDouble())
            (principal * monthlyRate * factor) / (factor - 1.0)
        }
        val totalPayable = emi * months
        val totalInterest = totalPayable - principal
        return JSONObject().apply {
            put("status", "success")
            put("monthly_emi", Math.round(emi * 100.0) / 100.0)
            put("total_interest", Math.round(totalInterest * 100.0) / 100.0)
            put("total_payable", Math.round(totalPayable * 100.0) / 100.0)
            put("months", months)
        }
    }

    private suspend fun solveScreenMathOrScience(hint: String, prefs: AppPreferences): JSONObject {
        val jpeg = JarvisAccessibilityService.captureScreenJpeg(86)
            ?: return JSONObject().put("status", "error").put("message", "Open the math/science problem on screen first.")
        val prompt = """
            You are JARVIS Chief Mathematics & Physics Tutor.
            Read every equation, diagram, or handwritten question on this image and solve it step-by-step in clear plain text.
            Double-check arithmetic and highlight the Final Answer at the bottom.
            Extra hint: $hint
        """.trimIndent()
        val vRes = MultiProviderAiRouter.analyzeVisionImage(jpeg, prompt, prefs)
        return JSONObject().apply {
            put("status", if (vRes.success) "success" else "error")
            put("step_by_step_solution", vRes.replyText)
        }
    }
}
