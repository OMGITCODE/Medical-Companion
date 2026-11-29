package com.medicalcompanion.app

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.CookieManager
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/**
 * Dose alarms. The schedule comes from the website's existing APIs (signed in with the app's session cookie):
 *  GET /api/profiles, GET /api/profiles/{id}/schedule?date=, POST /api/doses/{id}/taken, POST /api/doses/{id}/snooze.
 * Each pending dose gets an exact alarm that rings for 30 seconds. Swipe right = taken, swipe left = snooze 10 min.
 */
data class DoseAlarm(
    val doseId: String,
    val profileId: String,
    val profileName: String,
    val medicine: String,
    val timeLabel: String,
    val foodNote: String,
    val date: String,
    val triggerAt: Long,
) {
    fun toBundle() = Bundle().apply {
        putString("doseId", doseId); putString("profileId", profileId); putString("profileName", profileName)
        putString("medicine", medicine); putString("timeLabel", timeLabel); putString("foodNote", foodNote)
        putString("date", date); putLong("triggerAt", triggerAt)
    }

    companion object {
        fun from(b: Bundle?): DoseAlarm? {
            val id = b?.getString("doseId") ?: return null
            return DoseAlarm(id, b.getString("profileId", ""), b.getString("profileName", ""), b.getString("medicine", "your medicine"),
                b.getString("timeLabel", ""), b.getString("foodNote", ""), b.getString("date", ""), b.getLong("triggerAt"))
        }
    }
}

const val SNOOZE_MINUTES = 10
const val RING_MS = 30_000L
private const val CHANNEL_ID = "dose_alarms_v1"
/** Silent, high-priority reminder that stays in the notification shade until the dose is answered. */
private const val REMINDER_CHANNEL_ID = "dose_reminders_v1"

/** Website API calls with the app's sign-in cookie. Returns null / false when offline or signed out. */
object DoseApi {
    private fun request(path: String, method: String, body: JSONObject?): Pair<Int, String>? = try {
        val conn = URL(BuildConfig.APP_URL + path).openConnection() as HttpURLConnection
        conn.requestMethod = method
        conn.connectTimeout = 10_000
        conn.readTimeout = 10_000
        conn.setRequestProperty("Accept", "application/json")
        CookieManager.getInstance().getCookie(BuildConfig.APP_URL)?.let { conn.setRequestProperty("Cookie", it) }
        if (body != null) {
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json")
            conn.outputStream.use { it.write(body.toString().toByteArray()) }
        }
        val code = conn.responseCode
        val text = (if (code < 400) conn.inputStream else conn.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
        conn.disconnect()
        code to text
    } catch (_: Exception) {
        null
    }

    fun getJson(path: String): JSONObject? =
        request(path, "GET", null)?.takeIf { it.first == 200 }?.let { runCatching { JSONObject(it.second) }.getOrNull() }

    fun post(path: String, body: JSONObject? = null): Boolean =
        request(path, "POST", body)?.first?.let { it in 200..299 } ?: false
}

/** Which alarms are set, plus actions taken while offline. App-private. */
class AlarmStore(context: Context) {
    private val prefs = context.getSharedPreferences("dose_alarms", Context.MODE_PRIVATE)

    var scheduled: Set<String>
        get() = prefs.getStringSet("scheduled", emptySet()) ?: emptySet()
        set(value) = prefs.edit().putStringSet("scheduled", value).apply()

    var lastSync: Long
        get() = prefs.getLong("last_sync", 0)
        set(value) = prefs.edit().putLong("last_sync", value).apply()

    fun queueTaken(doseId: String) = synchronized(this) {
        prefs.edit().putStringSet("pending_taken", (prefs.getStringSet("pending_taken", emptySet()) ?: emptySet()) + doseId).apply()
    }

    fun flushTaken(send: (String) -> Boolean) = synchronized(this) {
        val left = (prefs.getStringSet("pending_taken", emptySet()) ?: emptySet()).filterNot(send).toSet()
        prefs.edit().putStringSet("pending_taken", left).apply()
    }
}

object Alarms {
    private fun ringIntent(context: Context, dose: DoseAlarm) = PendingIntent.getBroadcast(
        context, dose.doseId.hashCode(),
        Intent(context, AlarmReceiver::class.java).setData(Uri.parse("dose://${dose.doseId}")).putExtras(dose.toBundle()),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    fun schedule(context: Context, dose: DoseAlarm) {
        val am = context.getSystemService(AlarmManager::class.java)
        val pi = ringIntent(context, dose)
        val at = maxOf(dose.triggerAt, System.currentTimeMillis() + 1_000)
        val canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
        if (canExact) {
            val show = PendingIntent.getActivity(context, 0, Intent(context, LockActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
            am.setAlarmClock(AlarmManager.AlarmClockInfo(at, show), pi)
        } else {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        }
    }

    fun cancel(context: Context, doseId: String) {
        val pi = PendingIntent.getBroadcast(
            context, doseId.hashCode(),
            Intent(context, AlarmReceiver::class.java).setData(Uri.parse("dose://$doseId")),
            PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE,
        ) ?: return
        context.getSystemService(AlarmManager::class.java).cancel(pi)
        pi.cancel()
    }

    /** Hourly refresh, so medicines added in the chat get alarms without opening the app. */
    fun scheduleHourlySync(context: Context) {
        val pi = PendingIntent.getBroadcast(context, 7, Intent(context, SyncReceiver::class.java), PendingIntent.FLAG_IMMUTABLE)
        context.getSystemService(AlarmManager::class.java)
            .setInexactRepeating(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + AlarmManager.INTERVAL_HOUR, AlarmManager.INTERVAL_HOUR, pi)
    }
}

object AlarmSync {
    /** Runs off the main thread; at most once a minute unless forced. */
    fun syncAsync(context: Context, force: Boolean = false, done: (() -> Unit)? = null) {
        val app = context.applicationContext
        val store = AlarmStore(app)
        if (!force && System.currentTimeMillis() - store.lastSync < 60_000) { done?.invoke(); return }
        store.lastSync = System.currentTimeMillis()
        Thread { runCatching { sync(app) }; done?.invoke() }.start()
    }

    private fun sync(context: Context) {
        val store = AlarmStore(context)
        store.flushTaken { DoseApi.post("/api/doses/$it/taken") }
        val profiles = DoseApi.getJson("/api/profiles")?.optJSONArray("profiles") ?: return // signed out or offline
        val now = System.currentTimeMillis()
        val wanted = mutableMapOf<String, DoseAlarm>()
        for (i in 0 until profiles.length()) {
            val p = profiles.getJSONObject(i)
            val zone = runCatching { ZoneId.of(p.optString("timezone", "Asia/Kolkata")) }.getOrDefault(ZoneId.systemDefault())
            val today = LocalDate.now(zone)
            for (day in listOf(today, today.plusDays(1))) {
                val items = DoseApi.getJson("/api/profiles/${p.getString("id")}/schedule?date=$day")?.optJSONArray("items") ?: continue
                collect(p, day.toString(), items, now, wanted)
            }
        }
        val gone = store.scheduled - wanted.keys
        gone.forEach { Alarms.cancel(context, it) }
        wanted.values.forEach { Alarms.schedule(context, it) }
        store.scheduled = wanted.keys
    }

    private fun collect(profile: JSONObject, date: String, items: JSONArray, now: Long, out: MutableMap<String, DoseAlarm>) {
        for (j in 0 until items.length()) {
            val d = items.getJSONObject(j)
            val status = d.optString("status")
            if (status != "PENDING" && status != "SNOOZED") continue
            val whenIso = if (status == "SNOOZED" && !d.isNull("snoozedUntil")) d.getString("snoozedUntil") else d.getString("scheduledAt")
            val at = runCatching { Instant.parse(whenIso).toEpochMilli() }.getOrNull() ?: continue
            if (at < now - 60_000) continue
            val food = when (d.optString("foodRelation")) {
                "BEFORE_FOOD" -> "Take before food"; "AFTER_FOOD" -> "Take after food"; "WITH_FOOD" -> "Take with food"; else -> ""
            }
            out[d.getString("doseId")] = DoseAlarm(
                doseId = d.getString("doseId"), profileId = profile.getString("id"), profileName = profile.optString("name"),
                medicine = listOf(d.optString("name"), d.optString("strength")).filter { it.isNotBlank() }.joinToString(" "),
                timeLabel = d.optString("time"), foodNote = food, date = date, triggerAt = at,
            )
        }
    }
}

object DoseActions {
    fun taken(context: Context, dose: DoseAlarm) {
        stopRinging(context, dose)
        Alarms.cancel(context, dose.doseId)
        val store = AlarmStore(context)
        store.scheduled = store.scheduled - dose.doseId
        Thread { if (!DoseApi.post("/api/doses/${dose.doseId}/taken")) store.queueTaken(dose.doseId) }.start()
    }

    fun snooze(context: Context, dose: DoseAlarm) {
        stopRinging(context, dose)
        Alarms.schedule(context, dose.copy(triggerAt = System.currentTimeMillis() + SNOOZE_MINUTES * 60_000L))
        Thread { DoseApi.post("/api/doses/${dose.doseId}/snooze", JSONObject().put("minutes", SNOOZE_MINUTES)) }.start()
    }

    fun stopRinging(context: Context, dose: DoseAlarm) {
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.cancel(dose.doseId.hashCode())
        nm.cancel(Ringer.reminderId(dose))
    }
}

object Ringer {
    fun reminderId(dose: DoseAlarm) = dose.doseId.hashCode() xor 0x5EED

    fun ensureChannel(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(REMINDER_CHANNEL_ID) == null) {
            nm.createNotificationChannel(NotificationChannel(REMINDER_CHANNEL_ID, "Medicine reminders", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Stays until you mark the medicine taken or not taken"
                setSound(null, null) // the alarm channel makes the sound
                enableVibration(false)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            })
        }
        if (nm.getNotificationChannel(CHANNEL_ID) != null) return
        val sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM) ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        nm.createNotificationChannel(NotificationChannel(CHANNEL_ID, "Medicine alarms", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Rings when it is time for a medicine"
            setSound(sound, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 800, 600, 800, 600, 800)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            setBypassDnd(true)
        })
    }

    /** Rings (insistent sound + vibration) for 30 seconds, with a full-screen swipe screen. */
    fun ring(context: Context, dose: DoseAlarm) {
        ensureChannel(context)
        val code = dose.doseId.hashCode()
        val screen = PendingIntent.getActivity(
            context, code,
            Intent(context, AlarmActivity::class.java).setData(Uri.parse("dose://${dose.doseId}")).putExtras(dose.toBundle())
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        fun action(kind: String) = PendingIntent.getBroadcast(
            context, code + kind.hashCode(),
            Intent(context, DoseActionReceiver::class.java).setAction(kind).setData(Uri.parse("dose://${dose.doseId}")).putExtras(dose.toBundle()),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val n = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle("Time for ${dose.medicine}")
            .setContentText(listOf(dose.profileName, dose.timeLabel, dose.foodNote).filter { it.isNotBlank() }.joinToString(" · "))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setFullScreenIntent(screen, true)
            .setContentIntent(screen)
            .setOngoing(true)
            .setTimeoutAfter(RING_MS)
            .addAction(0, "Not taken · snooze $SNOOZE_MINUTES min", action(DoseActionReceiver.SNOOZE))
            .addAction(0, "Taken", action(DoseActionReceiver.TAKEN))
            .build()
        n.flags = n.flags or Notification.FLAG_INSISTENT
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.notify(code, n)

        // A normal notification at the same moment, which stays after the 30-second ring ends.
        val reminder = NotificationCompat.Builder(context, REMINDER_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle("Medicine due: ${dose.medicine}")
            .setContentText(listOf(dose.profileName, dose.timeLabel, dose.foodNote).filter { it.isNotBlank() }.joinToString(" · "))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(screen)
            .setAutoCancel(false)
            .setOngoing(false)
            .setWhen(dose.triggerAt).setShowWhen(true)
            .addAction(0, "Not taken · snooze $SNOOZE_MINUTES min", action(DoseActionReceiver.SNOOZE))
            .addAction(0, "Taken", action(DoseActionReceiver.TAKEN))
            .build()
        nm.notify(reminderId(dose), reminder)
    }
}

/**
 * Fires at dose time and rings immediately (no network wait). In the background it then checks whether the
 * dose was already marked taken (e.g. on the website) and, if so, stops the ring.
 */
class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val dose = DoseAlarm.from(intent.extras) ?: return
        Ringer.ring(context, dose)
        val pending = goAsync()
        Thread {
            try {
                val items = DoseApi.getJson("/api/profiles/${dose.profileId}/schedule?date=${dose.date}")?.optJSONArray("items")
                if (items != null) for (i in 0 until items.length()) {
                    val d = items.getJSONObject(i)
                    if (d.optString("doseId") == dose.doseId && d.optString("status") == "TAKEN") DoseActions.stopRinging(context, dose)
                }
            } finally {
                pending.finish()
            }
        }.start()
    }
}

/** "Taken" / "Not taken" buttons on the notification. */
class DoseActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val dose = DoseAlarm.from(intent.extras) ?: return
        when (intent.action) {
            TAKEN -> DoseActions.taken(context, dose)
            SNOOZE -> DoseActions.snooze(context, dose)
        }
    }

    companion object {
        const val TAKEN = "com.medicalcompanion.app.TAKEN"
        const val SNOOZE = "com.medicalcompanion.app.SNOOZE"
    }
}

class SyncReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val pending = goAsync()
        AlarmSync.syncAsync(context, force = true) { pending.finish() }
    }
}

/** Alarms are cleared on reboot / app update: set them again. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        Alarms.scheduleHourlySync(context)
        val pending = goAsync()
        AlarmSync.syncAsync(context, force = true) { pending.finish() }
    }
}
