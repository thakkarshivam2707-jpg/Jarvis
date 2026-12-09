package com.jarvis.companion.notifications

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationCompat

object ApprovalNotificationChannel {
    const val CHANNEL_ID = "jarvis_approval_alerts"

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val channel = NotificationChannel(
                CHANNEL_ID,
                "JARVIS Approval Requests",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "High-priority alerts when host requires terminal or desktop approval."
                enableVibration(true)
            }
            manager.createNotificationChannel(channel)
        }
    }

    fun showApprovalPush(
        context: Context,
        approvalId: String,
        requestType: String,
        target: String,
        rationale: String,
    ) {
        ensureChannel(context)
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_lock_idle_lock)
            .setContentTitle("Approval Required: $requestType")
            .setContentText("$target — $rationale")
            .setStyle(NotificationCompat.BigTextStyle().bigText("$target\n$rationale"))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .build()
        manager.notify(approvalId.hashCode(), notification)
    }
}
