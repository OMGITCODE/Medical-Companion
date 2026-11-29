package com.medicalcompanion.app

import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.webkit.CookieManager
import android.webkit.WebStorage
import android.widget.Button
import android.widget.GridLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.addCallback
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat

/**
 * Shown on every app open. First run: create a 4-digit passcode. After that: fingerprint prompt,
 * with the passcode as the fallback when the fingerprint fails, is cancelled, or is not set up.
 */
class LockActivity : AppCompatActivity() {

    private enum class Mode { CREATE, CONFIRM, UNLOCK }

    private lateinit var store: PasscodeStore
    private var mode = Mode.UNLOCK
    private var firstEntry = ""
    private val entered = StringBuilder()
    private val handler = Handler(Looper.getMainLooper())
    private var promptedThisVisit = false

    private lateinit var title: TextView
    private lateinit var message: TextView
    private lateinit var dots: TextView
    private lateinit var fingerprintButton: Button
    private lateinit var forgot: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = PasscodeStore(this)
        mode = if (store.isSet) Mode.UNLOCK else Mode.CREATE
        setContentView(buildUi())
        render()
        // Back never skips the lock; it only sends the app to the background.
        onBackPressedDispatcher.addCallback(this) { moveTaskToBack(true) }
    }

    override fun onResume() {
        super.onResume()
        if (mode == Mode.UNLOCK && !promptedThisVisit && biometricAvailable()) {
            promptedThisVisit = true
            showBiometricPrompt()
        }
    }

    override fun onStop() {
        super.onStop()
        promptedThisVisit = false // ask for the fingerprint again next time the lock is shown
    }

    private fun biometricAvailable() =
        BiometricManager.from(this).canAuthenticate(BIOMETRIC_WEAK) == BiometricManager.BIOMETRIC_SUCCESS

    private fun showBiometricPrompt() {
        val prompt = BiometricPrompt(this, ContextCompat.getMainExecutor(this),
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    store.resetFailures()
                    unlock()
                }

                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                    // Cancelled, "Use passcode" tapped, or too many failed fingerprints: fall back to the passcode.
                    val userChoice = errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON ||
                        errorCode == BiometricPrompt.ERROR_USER_CANCELED || errorCode == BiometricPrompt.ERROR_CANCELED
                    message.text = if (userChoice) "Enter your 4-digit passcode." else "$errString\nEnter your 4-digit passcode."
                }
            })
        prompt.authenticate(
            BiometricPrompt.PromptInfo.Builder()
                .setTitle("Unlock Medicine Companion")
                .setSubtitle("Use your fingerprint")
                .setNegativeButtonText("Use passcode")
                .setAllowedAuthenticators(BIOMETRIC_WEAK)
                .build()
        )
    }

    private fun onDigit(digit: Char) {
        if (mode == Mode.UNLOCK && store.lockoutRemainingMs() > 0) {
            showLockout()
            return
        }
        if (entered.length >= 4) return
        entered.append(digit)
        renderDots()
        if (entered.length == 4) handler.postDelayed({ submit() }, 150)
    }

    private fun onDelete() {
        if (entered.isNotEmpty()) entered.setLength(entered.length - 1)
        renderDots()
    }

    private fun submit() {
        val code = entered.toString()
        entered.clear()
        when (mode) {
            Mode.CREATE -> {
                firstEntry = code
                mode = Mode.CONFIRM
                render()
            }
            Mode.CONFIRM -> {
                if (code == firstEntry) {
                    store.save(code)
                    unlock()
                } else {
                    firstEntry = ""
                    mode = Mode.CREATE
                    render()
                    message.text = "The passcodes did not match. Choose a 4-digit passcode again."
                }
            }
            Mode.UNLOCK -> {
                if (store.check(code)) {
                    unlock()
                } else {
                    val left = store.recordFailure()
                    renderDots()
                    if (left == 0) showLockout() else message.text = "Wrong passcode. $left attempts left."
                }
            }
        }
        renderDots()
    }

    private fun showLockout() {
        val seconds = (store.lockoutRemainingMs() + 999) / 1000
        message.text = "Too many wrong attempts. Try again in $seconds seconds."
    }

    private fun confirmReset() {
        AlertDialog.Builder(this)
            .setTitle("Forgot passcode?")
            .setMessage("This signs you out of the app on this phone. You will sign in again and choose a new passcode. Your records are safe.")
            .setPositiveButton("Reset") { _, _ ->
                CookieManager.getInstance().removeAllCookies(null)
                CookieManager.getInstance().flush()
                WebStorage.getInstance().deleteAllData()
                store.clear()
                entered.clear()
                mode = Mode.CREATE
                render()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun unlock() {
        AppLock.unlocked = true
        startActivity(
            Intent(this, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        )
        finish()
        @Suppress("DEPRECATION")
        overridePendingTransition(0, 0)
    }

    // ---------- UI (built in code: big, high-contrast controls) ----------

    private fun render() {
        when (mode) {
            Mode.CREATE -> {
                title.text = "Create a passcode"
                message.text = "Choose a 4-digit passcode. You will use it if your fingerprint does not work."
            }
            Mode.CONFIRM -> {
                title.text = "Confirm passcode"
                message.text = "Enter the same 4 digits again."
            }
            Mode.UNLOCK -> {
                title.text = "Medicine Companion is locked"
                message.text = if (biometricAvailable()) "Use your fingerprint, or enter your 4-digit passcode."
                else "Fingerprint is not set up on this phone. Enter your 4-digit passcode."
            }
        }
        val unlocking = mode == Mode.UNLOCK
        fingerprintButton.visibility = if (unlocking && biometricAvailable()) View.VISIBLE else View.INVISIBLE
        forgot.visibility = if (unlocking) View.VISIBLE else View.GONE
        renderDots()
    }

    private fun renderDots() {
        dots.text = (0 until 4).joinToString("  ") { if (it < entered.length) "●" else "○" }
    }

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    private fun buildUi(): View {
        val dark = (resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) ==
            android.content.res.Configuration.UI_MODE_NIGHT_YES
        val fg = if (dark) Color.WHITE else Color.parseColor("#111111")
        val bg = if (dark) Color.parseColor("#111111") else Color.WHITE

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setBackgroundColor(bg)
            setPadding(dp(24), dp(56), dp(24), dp(24))
        }
        title = TextView(this).apply {
            textSize = 26f; setTypeface(typeface, Typeface.BOLD); setTextColor(fg); gravity = Gravity.CENTER
        }
        message = TextView(this).apply {
            textSize = 18f; setTextColor(fg); gravity = Gravity.CENTER; setPadding(0, dp(12), 0, dp(24))
        }
        dots = TextView(this).apply {
            textSize = 34f; setTextColor(fg); gravity = Gravity.CENTER; setPadding(0, 0, 0, dp(24))
        }
        root.addView(title, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        root.addView(message, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        root.addView(dots, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))

        val grid = GridLayout(this).apply { columnCount = 3 }
        fun key(label: String, size: Float = 28f, onClick: () -> Unit) = Button(this).apply {
            text = label; textSize = size; isAllCaps = false
            setOnClickListener { onClick() }
            layoutParams = GridLayout.LayoutParams().apply {
                width = dp(96); height = dp(76); setMargins(dp(6), dp(6), dp(6), dp(6))
            }
        }
        for (d in "123456789") grid.addView(key(d.toString()) { onDigit(d) })
        fingerprintButton = key("Finger\nprint", 13f) { showBiometricPrompt() }
        grid.addView(fingerprintButton)
        grid.addView(key("0") { onDigit('0') })
        grid.addView(key("⌫", 24f) { onDelete() }.apply { contentDescription = "Delete" })
        root.addView(grid, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT))

        forgot = TextView(this).apply {
            text = "Forgot passcode?"; textSize = 17f; setTextColor(fg); gravity = Gravity.CENTER
            setPadding(dp(16), dp(24), dp(16), dp(16)); paint.isUnderlineText = true
            setOnClickListener { confirmReset() }
        }
        root.addView(forgot, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT))
        return root
    }
}
