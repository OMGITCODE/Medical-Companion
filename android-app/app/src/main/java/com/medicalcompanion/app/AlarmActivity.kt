package com.medicalcompanion.app

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.addCallback
import androidx.appcompat.app.AppCompatActivity
import kotlin.math.abs

/**
 * Full-screen dose alarm (also over the lock screen). Swipe the pill RIGHT = taken (no more alerts for this dose),
 * LEFT = not taken, ring again in 10 minutes. It only records taken / snoozed; it never opens the app's records.
 */
class AlarmActivity : AppCompatActivity() {

    private var dose: DoseAlarm? = null
    private lateinit var title: TextView
    private lateinit var details: TextView
    private lateinit var result: TextView
    private lateinit var swipe: FrameLayout
    private val handler = Handler(Looper.getMainLooper())
    private var done = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setShowWhenLocked(true)
        setTurnScreenOn(true)
        setContentView(buildUi())
        show(intent)
        // Back does not dismiss: the user must choose taken or not taken (or let it time out).
        onBackPressedDispatcher.addCallback(this) { moveTaskToBack(true) }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        show(intent)
    }

    private fun show(intent: Intent) {
        dose = DoseAlarm.from(intent.extras)
        done = false
        val d = dose
        title.text = if (d != null) "Time for ${d.medicine}" else "Medicine reminder"
        details.text = listOfNotNull(
            d?.profileName?.takeIf { it.isNotBlank() }?.let { "For $it" },
            d?.timeLabel?.takeIf { it.isNotBlank() }?.let { "Scheduled $it" },
            d?.foodNote?.takeIf { it.isNotBlank() },
        ).joinToString("\n")
        result.text = ""
        swipe.visibility = View.VISIBLE
    }

    private fun choose(taken: Boolean) {
        val d = dose ?: return finish()
        if (done) return
        done = true
        if (taken) DoseActions.taken(this, d) else DoseActions.snooze(this, d)
        swipe.visibility = View.INVISIBLE
        result.text = if (taken) "Marked as taken. No more reminders for this dose."
        else "Not taken. I will remind you again in $SNOOZE_MINUTES minutes."
        handler.postDelayed({ finishAndRemoveTask() }, 2_000)
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    @SuppressLint("ClickableViewAccessibility")
    private fun buildUi(): View {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setBackgroundColor(Color.parseColor("#111111"))
            setPadding(dp(24), dp(72), dp(24), dp(48))
        }
        val bell = TextView(this).apply { text = "⏰"; textSize = 56f; gravity = Gravity.CENTER }
        title = TextView(this).apply {
            textSize = 30f; setTextColor(Color.WHITE); setTypeface(typeface, Typeface.BOLD); gravity = Gravity.CENTER
            setPadding(0, dp(16), 0, dp(12))
        }
        details = TextView(this).apply { textSize = 20f; setTextColor(Color.parseColor("#DDDDDD")); gravity = Gravity.CENTER }
        val spacer = View(this)
        result = TextView(this).apply {
            textSize = 20f; setTextColor(Color.WHITE); gravity = Gravity.CENTER; setPadding(0, 0, 0, dp(24))
        }
        root.addView(bell, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        root.addView(title, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        root.addView(details, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        root.addView(spacer, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        root.addView(result, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))

        // Swipe track: left half red ("Not taken"), right half green ("Taken"), white pill in the middle.
        swipe = FrameLayout(this).apply {
            background = GradientDrawable().apply {
                cornerRadius = dp(40).toFloat()
                colors = intArrayOf(Color.parseColor("#B3261E"), Color.parseColor("#333333"), Color.parseColor("#1E7B34"))
                orientation = GradientDrawable.Orientation.LEFT_RIGHT
            }
        }
        fun label(text: String, gravity: Int) = TextView(this).apply {
            this.text = text; textSize = 16f; setTextColor(Color.WHITE); setTypeface(typeface, Typeface.BOLD)
            this.gravity = gravity or Gravity.CENTER_VERTICAL; setPadding(dp(20), 0, dp(20), 0)
        }
        swipe.addView(label("◀ Not taken\nsnooze $SNOOZE_MINUTES min", Gravity.START), FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        swipe.addView(label("Taken ▶", Gravity.END), FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        val thumb = TextView(this).apply {
            text = "💊"; textSize = 30f; gravity = Gravity.CENTER
            background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(Color.WHITE) }
            contentDescription = "Swipe right if taken, left if not taken"
        }
        swipe.addView(thumb, FrameLayout.LayoutParams(dp(72), dp(72), Gravity.CENTER))
        root.addView(swipe, LinearLayout.LayoutParams(MATCH_PARENT, dp(80)))

        var downX = 0f
        thumb.setOnTouchListener { v, e ->
            val limit = (swipe.width - v.width) / 2f
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> { downX = e.rawX - v.translationX; true }
                MotionEvent.ACTION_MOVE -> { v.translationX = (e.rawX - downX).coerceIn(-limit, limit); true }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    val x = v.translationX
                    if (abs(x) > limit * 0.75f) choose(taken = x > 0)
                    else v.animate().translationX(0f).setDuration(150).start()
                    true
                }
                else -> false
            }
        }
        return root
    }
}
