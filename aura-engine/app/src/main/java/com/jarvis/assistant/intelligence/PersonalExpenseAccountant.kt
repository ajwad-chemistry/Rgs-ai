package com.jarvis.assistant.intelligence

import android.content.Context
import android.os.Environment
import com.jarvis.assistant.automation.accessibility.JarvisAccessibilityService
import com.jarvis.assistant.data.preferences.AppPreferences
import com.jarvis.assistant.network.MultiProviderAiRouter
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * Upgrade #56: Auto Expense, Bank-Alert SMS & Receipt Photo Accountant.
 *
 * - Automatically detects bank/mobile-wallet debit alerts (`PKR`, `Rs`, `USD`, `INR`, `SAR`, `AED`,
 *   `JazzCash`, `EasyPaisa`, `SadaPay`, `NayaPay`, `HBL`, `Meezan`, `UBL`, `Alfalah`) from live
 *   notifications (`onNotificationText`)!
 * - Supports Vision Receipt Photo scanning (`scan_receipt_screen`), manual voice expense entry,
 *   monthly/weekly category totals (`Food, Fuel, Bills, Shopping, Transfer, Other`), and CSV export!
 */
object PersonalExpenseAccountant {
    private const val LEDGER_FILE = "jarvis_expense_ledger.json"

    private val BANK_KEYWORDS = listOf(
        "debited", "spent", "paid", "sent rs", "sent pkr", "transferred", "purchase of",
        "jazzcash", "easypaisa", "sadapay", "nayapay", "meezan", "hbl", "ubl", "alfalah"
    )

    private val AMOUNT_REGEX = Regex(
        """(?:rs\.?|pkr|usd|\$|inr|aed|sar)\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)""",
        RegexOption.IGNORE_CASE
    )

    /**
     * Hooked into JarvisNotificationListenerService to passively log bank/wallet debit alerts.
     */
    fun onBankNotificationCandidate(context: Context, packageName: String, title: String, text: String) {
        if (packageName == context.packageName) return
        val combined = "$title $text"
        val low = combined.lowercase(Locale.ROOT)
        if (BANK_KEYWORDS.none { low.contains(it) }) return
        if (low.contains("otp") || low.contains("verification code")) return

        val m = AMOUNT_REGEX.find(combined) ?: return
        val amount = m.groupValues[1].replace(",", "").toDoubleOrNull() ?: return
        if (amount <= 0.0) return

        val category = inferCategory(low)
        addExpenseRecord(
            context = context,
            amount = amount,
            currency = detectCurrency(combined),
            category = category,
            note = "[Auto-Alert] ${combined.take(90).replace("\n", " ")}"
        )
    }

    suspend fun handleCommand(
        context: Context,
        action: String,
        amount: Double,
        currency: String,
        category: String,
        note: String,
        prefs: AppPreferences
    ): JSONObject {
        return when (action.trim().lowercase(Locale.ROOT)) {
            "add", "log" -> {
                if (amount <= 0.0) {
                    return JSONObject().put("status", "error").put("message", "Expense amount must be > 0.")
                }
                val cat = category.ifBlank { inferCategory(note) }
                val cur = currency.ifBlank { "PKR" }.uppercase(Locale.ROOT)
                val totalCount = addExpenseRecord(context, amount, cur, cat, note.ifBlank { "Voice logged expense" })
                JSONObject().apply {
                    put("status", "success")
                    put("logged_amount", amount)
                    put("currency", cur)
                    put("category", cat)
                    put("total_entries", totalCount)
                    put("message", "Logged $cur $amount under '$cat'.")
                }
            }

            "scan_receipt_screen", "scan_receipt" -> {
                val jpeg = JarvisAccessibilityService.captureScreenJpeg(84)
                    ?: return JSONObject().put("status", "error").put("message", "Open the receipt/bill on screen first.")
                val prompt = """
                    Extract the final total amount, currency (default PKR), category (Food, Fuel, Bills, Shopping, Health, Other), and merchant name from this receipt/bill image.
                    Reply ONLY in compact JSON: {"amount":1250.0,"currency":"PKR","category":"Food","merchant":" Cafe "}
                """.trimIndent()
                val vRes = MultiProviderAiRouter.analyzeVisionImage(jpeg, prompt, prefs)
                val raw = vRes.replyText
                val jStart = raw.indexOf('{')
                val jEnd = raw.lastIndexOf('}')
                if (jStart >= 0 && jEnd > jStart) {
                    val parsed = JSONObject(raw.substring(jStart, jEnd + 1))
                    val amt = parsed.optDouble("amount", 0.0)
                    val cur = parsed.optString("currency", "PKR")
                    val cat = parsed.optString("category", "Shopping")
                    val merch = parsed.optString("merchant", "Receipt Scan").trim()
                    if (amt > 0.0) {
                        addExpenseRecord(context, amt, cur, cat, "[Receipt] $merch")
                        return JSONObject().apply {
                            put("status", "success")
                            put("amount", amt)
                            put("currency", cur)
                            put("category", cat)
                            put("merchant", merch)
                            put("message", "Scanned & logged receipt from $merch: $cur $amt ($cat).")
                        }
                    }
                }
                JSONObject().put("status", "info").put("raw_analysis", raw)
            }

            "summary", "report", "monthly" -> buildMonthlySummary(context)

            "export_csv", "csv" -> exportCsv(context)

            "clear" -> {
                try { File(context.filesDir, LEDGER_FILE).delete() } catch (_: Exception) {}
                JSONObject().put("status", "success").put("message", "Cleared personal expense ledger.")
            }

            else -> buildMonthlySummary(context)
        }
    }

    @Synchronized
    private fun addExpenseRecord(
        context: Context,
        amount: Double,
        currency: String,
        category: String,
        note: String
    ): Int {
        val arr = loadLedger(context)
        val now = System.currentTimeMillis()
        // Deduplicate identical auto-alerts within 45 seconds
        if (arr.length() > 0) {
            val last = arr.getJSONObject(arr.length() - 1)
            if (last.optDouble("amount") == amount &&
                last.optString("note") == note &&
                (now - last.optLong("ts")) < 45_000L
            ) {
                return arr.length()
            }
        }
        val trimmed = JSONArray()
        val start = (arr.length() - 499).coerceAtLeast(0)
        for (i in start until arr.length()) trimmed.put(arr.getJSONObject(i))
        val dateStr = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).format(Date(now))
        val monthKey = SimpleDateFormat("yyyy-MM", Locale.US).format(Date(now))
        trimmed.put(JSONObject().apply {
            put("ts", now)
            put("date", dateStr)
            put("month", monthKey)
            put("amount", amount)
            put("currency", currency)
            put("category", category)
            put("note", note)
        })
        try {
            File(context.filesDir, LEDGER_FILE).writeText(trimmed.toString())
        } catch (_: Exception) {}
        return trimmed.length()
    }

    private fun buildMonthlySummary(context: Context): JSONObject {
        val arr = loadLedger(context)
        val currentMonth = SimpleDateFormat("yyyy-MM", Locale.US).format(Date())
        val weekAgoMs = System.currentTimeMillis() - 7L * 24 * 3600 * 1000L
        var monthTotal = 0.0
        var weekTotal = 0.0
        val byCategory = LinkedHashMap<String, Double>()

        for (i in 0 until arr.length()) {
            val e = arr.getJSONObject(i)
            val amt = e.optDouble("amount", 0.0)
            if (e.optLong("ts") >= weekAgoMs) weekTotal += amt
            if (e.optString("month") == currentMonth) {
                monthTotal += amt
                val cat = e.optString("category", "Other")
                byCategory[cat] = (byCategory[cat] ?: 0.0) + amt
            }
        }

        val catJson = JSONObject()
        for ((k, v) in byCategory) catJson.put(k, Math.round(v * 100.0) / 100.0)

        return JSONObject().apply {
            put("status", "success")
            put("month", currentMonth)
            put("month_total", Math.round(monthTotal * 100.0) / 100.0)
            put("last_7_days_total", Math.round(weekTotal * 100.0) / 100.0)
            put("category_breakdown", catJson)
            put("total_logged_transactions", arr.length())
        }
    }

    private fun exportCsv(context: Context): JSONObject {
        val arr = loadLedger(context)
        val dir = File(
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS),
            "JARVIS_Finance"
        ).apply { mkdirs() }
        val stamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
        val outFile = File(dir, "JARVIS_Expenses_$stamp.csv")
        return try {
            val sb = StringBuilder("Date,Category,Currency,Amount,Note\n")
            for (i in 0 until arr.length()) {
                val e = arr.getJSONObject(i)
                val cleanNote = e.optString("note").replace("\"", "'").replace(",", ";")
                sb.append("${e.optString("date")},${e.optString("category")},${e.optString("currency")},${e.optDouble("amount")},\"$cleanNote\"\n")
            }
            outFile.writeText(sb.toString())
            JSONObject().apply {
                put("status", "success")
                put("rows_exported", arr.length())
                put("csv_path", outFile.absolutePath)
                put("message", "Exported ${arr.length()} expenses to Documents/JARVIS_Finance/${outFile.name}.")
            }
        } catch (e: Exception) {
            JSONObject().put("status", "error").put("message", "CSV export failed: ${e.message}")
        }
    }

    private fun loadLedger(context: Context): JSONArray {
        return try {
            val f = File(context.filesDir, LEDGER_FILE)
            if (!f.exists()) JSONArray() else JSONArray(f.readText())
        } catch (_: Exception) {
            JSONArray()
        }
    }

    private fun inferCategory(lowText: String): String = when {
        lowText.contains("food") || lowText.contains("foodpanda") || lowText.contains("kfc") || lowText.contains("cafe") || lowText.contains("burger") || lowText.contains("grocery") -> "Food"
        lowText.contains("petrol") || lowText.contains("fuel") || lowText.contains("pso") || lowText.contains("shell") || lowText.contains("indrive") || lowText.contains("yango") || lowText.contains("uber") -> "Fuel & Transport"
        lowText.contains("lesco") || lowText.contains("kelectric") || lowText.contains("ptcl") || lowText.contains("nayatel") || lowText.contains("bill") || lowText.contains("jazz") || lowText.contains("zong") -> "Bills & Utilities"
        lowText.contains("daraz") || lowText.contains("shop") || lowText.contains("mart") || lowText.contains("store") -> "Shopping"
        lowText.contains("sent") || lowText.contains("transfer") -> "Transfer"
        else -> "Other"
    }

    private fun detectCurrency(text: String): String {
        val low = text.lowercase(Locale.ROOT)
        return when {
            low.contains("usd") || low.contains("$") -> "USD"
            low.contains("sar") -> "SAR"
            low.contains("aed") -> "AED"
            low.contains("inr") -> "INR"
            else -> "PKR"
        }
    }
}
