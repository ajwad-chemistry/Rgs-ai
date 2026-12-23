package com.jarvis.assistant.automation.phone

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioManager
import android.os.Build
import android.telecom.TelecomManager
import com.jarvis.assistant.automation.contacts.ContactResolver
import com.jarvis.assistant.data.preferences.AppPreferences
import org.json.JSONObject
import java.util.Locale

/**
 * Upgrade #11: Hands-Free Smart Call Commander & Caller Name Announcer.
 */
object SmartCallCommander {

    @SuppressLint("MissingPermission")
    fun execute(
        context: Context,
        action: String,
        rejectSmsReply: String = "",
        callerPhoneOrName: String = "",
        prefs: AppPreferences
    ): JSONObject {
        val act = action.trim().lowercase(Locale.ROOT)
        val telecom = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

        return when (act) {
            "answer", "pickup", "accept_speaker" -> {
                val ok = try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        telecom?.acceptRingingCall()
                        true
                    } else false
                } catch (_: Exception) {
                    false
                }
                if (act == "accept_speaker") {
                    @Suppress("DEPRECATION")
                    audio?.isSpeakerphoneOn = true
                }
                JSONObject().apply {
                    put("status", if (ok) "success" else "error")
                    put("message", if (ok) "Incoming call answered." else "Could not answer ringing call (check Phone permission).")
                }
            }

            "reject", "end", "hangup", "reject_with_sms" -> {
                val ended = try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        telecom?.endCall() ?: false
                    } else false
                } catch (_: Exception) {
                    false
                }
                var smsSent = false
                if (rejectSmsReply.isNotBlank() && callerPhoneOrName.isNotBlank()) {
                    try {
                        val number = resolveNumber(context, callerPhoneOrName)
                        if (number.isNotBlank()) {
                            @Suppress("DEPRECATION")
                            android.telephony.SmsManager.getDefault()
                                .sendTextMessage(number, null, rejectSmsReply.trim(), null, null)
                            smsSent = true
                        }
                    } catch (_: Exception) {}
                }
                JSONObject().apply {
                    put("status", "success")
                    put("call_ended", ended)
                    put("sms_sent", smsSent)
                    put("message", "Call rejected/ended" + if (smsSent) " and SMS reply sent." else ".")
                }
            }

            "speaker_on" -> {
                @Suppress("DEPRECATION")
                audio?.isSpeakerphoneOn = true
                JSONObject().put("status", "success").put("message", "Speakerphone enabled.")
            }

            "speaker_off" -> {
                @Suppress("DEPRECATION")
                audio?.isSpeakerphoneOn = false
                JSONObject().put("status", "success").put("message", "Speakerphone disabled.")
            }

            "announcer_on" -> {
                prefs.isCallerAnnouncerEnabled = true
                JSONObject().put("status", "success").put("message", "Caller Name Announcer enabled.")
            }

            "announcer_off" -> {
                prefs.isCallerAnnouncerEnabled = false
                JSONObject().put("status", "success").put("message", "Caller Name Announcer disabled.")
            }

            else -> JSONObject().apply {
                put("status", "success")
                put("caller_announcer_enabled", prefs.isCallerAnnouncerEnabled)
                put("message", "Supported actions: answer, accept_speaker, reject, reject_with_sms, speaker_on, speaker_off, announcer_on, announcer_off.")
            }
        }
    }

    private fun resolveNumber(context: Context, raw: String): String {
        val digits = raw.filter { it.isDigit() || it == '+' }
        if (digits.length >= 7) return digits
        return try {
            ContactResolver(context).findBestContact(raw)?.phoneNumber.orEmpty()
        } catch (_: Exception) {
            ""
        }
    }
}
