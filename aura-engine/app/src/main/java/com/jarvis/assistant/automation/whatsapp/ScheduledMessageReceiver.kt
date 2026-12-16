package com.jarvis.assistant.automation.whatsapp

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import com.jarvis.assistant.automation.accessibility.JarvisAccessibilityService
import com.jarvis.assistant.automation.contacts.ContactResolver
import com.jarvis.assistant.util.WhatsAppMessenger

class ScheduledMessageReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val act = intent?.action.orEmpty()
        if (act == Intent.ACTION_BOOT_COMPLETED) {
            ScheduledMessageManager.rescheduleAfterBoot(context)
            return
        }
        if (act != ScheduledMessageManager.ACTION_FIRE_SCHEDULED_MSG) return
        val id = intent?.getIntExtra("scheduled_msg_id", -1) ?: -1
        if (id < 0) return

        val item = ScheduledMessageManager.popDueItem(context, id) ?: return
        val channel = item.optString("channel", "whatsapp")
        val recipient = item.optString("recipient")
        val message = item.optString("message")

        try {
            if (channel == "sms") {
                val number = recipient.filter { it.isDigit() || it == '+' }.ifEmpty {
                    ContactResolver(context).findBestContact(recipient)?.phoneNumber.orEmpty()
                }
                if (number.isNotBlank()) {
                    @Suppress("DEPRECATION")
                    android.telephony.SmsManager.getDefault()
                        .sendTextMessage(number, null, message, null, null)
                }
            } else {
                JarvisAccessibilityService.triggerWhatsAppSend(message)
                WhatsAppMessenger.sendMessage(context, recipient, message, confirmed = true)
            }
        } catch (e: Exception) {
            Log.w("ScheduledMsgReceiver", "Scheduled dispatch failed: ${e.message}")
        }
    }
}
