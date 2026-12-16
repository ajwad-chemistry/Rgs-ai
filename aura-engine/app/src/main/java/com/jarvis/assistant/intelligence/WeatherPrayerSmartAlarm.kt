package com.jarvis.assistant.intelligence

import android.media.AudioManager
import android.media.ToneGenerator
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.net.URLEncoder
import java.util.Locale
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.random.Random

/**
 * Upgrade #57: Zero-API-Key Live Weather, Air Quality (AQI), 5-Time Namaz/Sehri-Iftar Timings
 * & Voice Mission Smart Alarm.
 *
 * Uses free keyless Open-Meteo Geocoding/Weather/Air-Quality APIs + Aladhan Prayer Timings API,
 * plus an anti-oversleep Voice Mission Smart Alarm that rings until the owner solves the challenge!
 */
object WeatherPrayerSmartAlarm {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val http = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(12, TimeUnit.SECONDS)
        .build()

    private val missionAlarmRinging = AtomicBoolean(false)
    private var alarmJob: Job? = null

    @Volatile
    private var expectedChallengeAnswer: String = ""

    @Volatile
    private var challengeQuestionText: String = ""

    fun isMissionAlarmRinging(): Boolean = missionAlarmRinging.get()

    fun trySolveMissionFromUtterance(utterance: String): Boolean {
        if (!missionAlarmRinging.get()) return false
        val clean = utterance.trim().lowercase(Locale.ROOT)
        if (expectedChallengeAnswer.isNotBlank() && clean.contains(expectedChallengeAnswer)) {
            stopMissionAlarm()
            return true
        }
        return false
    }

    fun stopMissionAlarm() {
        missionAlarmRinging.set(false)
        alarmJob?.cancel()
        alarmJob = null
    }

    suspend fun handleCommand(
        action: String,
        city: String,
        country: String,
        delayMinutes: Int,
        missionAnswerAttempt: String,
        onAlarmSpeak: (String) -> Unit
    ): JSONObject = withContext(Dispatchers.IO) {
        val act = action.trim().lowercase(Locale.ROOT)
        val targetCity = city.ifBlank { "Lahore" }
        val targetCountry = country.ifBlank { "Pakistan" }

        when (act) {
            "weather", "aqi", "forecast" -> fetchWeatherAndAqi(targetCity)

            "prayer", "namaz", "sehri_iftar" -> fetchPrayerTimings(targetCity, targetCountry)

            "full_briefing" -> {
                val w = fetchWeatherAndAqi(targetCity)
                val p = fetchPrayerTimings(targetCity, targetCountry)
                JSONObject().apply {
                    put("status", "success")
                    put("city", targetCity)
                    put("weather_aqi", w)
                    put("prayer_timings", p)
                }
            }

            "set_mission_alarm" -> {
                val mins = delayMinutes.coerceIn(1, 720)
                val a = Random.nextInt(12, 49)
                val b = Random.nextInt(11, 39)
                expectedChallengeAnswer = (a + b).toString()
                challengeQuestionText = "What is $a plus $b?"

                alarmJob?.cancel()
                alarmJob = scope.launch {
                    delay(mins * 60_000L)
                    missionAlarmRinging.set(true)
                    val tone = try { ToneGenerator(AudioManager.STREAM_ALARM, 95) } catch (_: Exception) { null }
                    try {
                        var cycles = 0
                        while (isActive && missionAlarmRinging.get() && cycles < 45) {
                            tone?.startTone(ToneGenerator.TONE_CDMA_ALERT_CALL_GUARD, 900)
                            if (cycles % 3 == 0) {
                                onAlarmSpeak("Wake up Sir! Mission Alarm active. Solve to stop: $challengeQuestionText")
                            }
                            cycles++
                            delay(3500L)
                        }
                    } finally {
                        missionAlarmRinging.set(false)
                        try { tone?.release() } catch (_: Exception) {}
                    }
                }

                JSONObject().apply {
                    put("status", "success")
                    put("delay_minutes", mins)
                    put("mission_preview", "Math challenge will be required to silence the alarm.")
                    put("message", "Mission Smart Alarm armed for $mins minute(s) from now!")
                }
            }

            "solve_mission", "stop_alarm" -> {
                if (!missionAlarmRinging.get()) {
                    stopMissionAlarm()
                    return@withContext JSONObject().put("status", "success").put("message", "Mission alarm cancelled.")
                }
                if (missionAnswerAttempt.contains(expectedChallengeAnswer) && expectedChallengeAnswer.isNotBlank()) {
                    stopMissionAlarm()
                    JSONObject().put("status", "success").put("message", "Correct answer ($expectedChallengeAnswer)! Mission Alarm silenced. Good morning, Sir!")
                } else {
                    JSONObject().put("status", "challenge_pending")
                        .put("challenge", challengeQuestionText)
                        .put("message", "Incorrect answer! Solve '$challengeQuestionText' to silence the Mission Alarm.")
                }
            }

            else -> fetchWeatherAndAqi(targetCity)
        }
    }

    private fun fetchWeatherAndAqi(city: String): JSONObject {
        return try {
            val enc = URLEncoder.encode(city, "UTF-8")
            val geoUrl = "https://geocoding-api.open-meteo.com/v1/search?name=$enc&count=1&language=en&format=json"
            val geoBody = http.newCall(Request.Builder().url(geoUrl).build()).execute().use { it.body?.string().orEmpty() }
            val results = JSONObject(geoBody).optJSONArray("results")
                ?: return JSONObject().put("status", "error").put("message", "City '$city' not found.")
            val loc = results.getJSONObject(0)
            val lat = loc.getDouble("latitude")
            val lon = loc.getDouble("longitude")
            val resolvedName = "${loc.optString("name")}, ${loc.optString("country")}"

            val wxUrl = "https://api.open-meteo.com/v1/forecast?latitude=$lat&longitude=$lon&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,wind_speed_10m&timezone=auto"
            val wxJson = JSONObject(http.newCall(Request.Builder().url(wxUrl).build()).execute().use { it.body?.string().orEmpty() })
            val cur = wxJson.optJSONObject("current") ?: JSONObject()

            val aqiUrl = "https://air-quality-api.open-meteo.com/v1/air-quality?latitude=$lat&longitude=$lon&current=us_aqi,pm2_5"
            val aqiJson = try {
                JSONObject(http.newCall(Request.Builder().url(aqiUrl).build()).execute().use { it.body?.string().orEmpty() })
                    .optJSONObject("current") ?: JSONObject()
            } catch (_: Exception) { JSONObject() }

            val usAqi = aqiJson.optInt("us_aqi", -1)
            val aqiLabel = when {
                usAqi < 0 -> "Unavailable"
                usAqi <= 50 -> "Good ($usAqi)"
                usAqi <= 100 -> "Moderate ($usAqi)"
                usAqi <= 150 -> "Unhealthy for Sensitive Groups ($usAqi)"
                usAqi <= 200 -> "Unhealthy ($usAqi)"
                else -> "Very Unhealthy / Hazardous ($usAqi)"
            }

            JSONObject().apply {
                put("status", "success")
                put("location", resolvedName)
                put("temperature_c", cur.optDouble("temperature_2m"))
                put("feels_like_c", cur.optDouble("apparent_temperature"))
                put("humidity_percent", cur.optInt("relative_humidity_2m"))
                put("precipitation_mm", cur.optDouble("precipitation"))
                put("wind_kmh", cur.optDouble("wind_speed_10m"))
                put("us_aqi", aqiLabel)
                put("pm2_5", aqiJson.optDouble("pm2_5", 0.0))
            }
        } catch (e: Exception) {
            JSONObject().put("status", "error").put("message", "Weather lookup failed: ${e.message}")
        }
    }

    private fun fetchPrayerTimings(city: String, country: String): JSONObject {
        return try {
            val cEnc = URLEncoder.encode(city, "UTF-8")
            val kEnc = URLEncoder.encode(country, "UTF-8")
            val url = "https://api.aladhan.com/v1/timingsByCity?city=$cEnc&country=$kEnc&method=1"
            val body = http.newCall(Request.Builder().url(url).build()).execute().use { it.body?.string().orEmpty() }
            val timings = JSONObject(body).getJSONObject("data").getJSONObject("timings")
            JSONObject().apply {
                put("status", "success")
                put("city", "$city, $country")
                put("Fajr_Sehri_End", timings.optString("Fajr"))
                put("Sunrise", timings.optString("Sunrise"))
                put("Dhuhr", timings.optString("Dhuhr"))
                put("Asr", timings.optString("Asr"))
                put("Maghrib_Iftar", timings.optString("Maghrib"))
                put("Isha", timings.optString("Isha"))
            }
        } catch (e: Exception) {
            JSONObject().put("status", "error").put("message", "Prayer timings lookup failed: ${e.message}")
        }
    }
}
