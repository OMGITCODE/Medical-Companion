package com.medicalcompanion.app

import android.content.Context
import android.util.Base64
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/** Process-wide lock state. A new process (app killed) always starts locked. */
object AppLock {
    @Volatile var unlocked = false

    /** True while the user is in the camera / photo picker, so returning from it does not re-lock. */
    @Volatile var inExternalActivity = false
}

/**
 * The 4-digit fallback passcode. Only a salted PBKDF2 hash is stored, in app-private storage
 * (excluded from backups). Five wrong tries pause entry for 30 seconds.
 */
class PasscodeStore(context: Context) {
    private val prefs = context.getSharedPreferences("app_lock", Context.MODE_PRIVATE)

    val isSet: Boolean get() = prefs.contains(KEY_HASH)

    fun save(code: String) {
        val salt = ByteArray(16).also { SecureRandom().nextBytes(it) }
        prefs.edit()
            .putString(KEY_SALT, encode(salt))
            .putString(KEY_HASH, encode(hash(code, salt)))
            .putInt(KEY_FAILURES, 0)
            .putLong(KEY_LOCKED_UNTIL, 0)
            .apply()
    }

    fun check(code: String): Boolean {
        val salt = prefs.getString(KEY_SALT, null)?.let(::decode) ?: return false
        val stored = prefs.getString(KEY_HASH, null)?.let(::decode) ?: return false
        val ok = MessageDigest.isEqual(stored, hash(code, salt))
        if (ok) resetFailures()
        return ok
    }

    /** Milliseconds until entry is allowed again; 0 when not paused. */
    fun lockoutRemainingMs(): Long =
        (prefs.getLong(KEY_LOCKED_UNTIL, 0) - System.currentTimeMillis()).coerceAtLeast(0)

    /** Records a wrong passcode. Returns the attempts left before a pause (0 = paused now). */
    fun recordFailure(): Int {
        val failures = prefs.getInt(KEY_FAILURES, 0) + 1
        return if (failures >= MAX_FAILURES) {
            prefs.edit().putInt(KEY_FAILURES, 0)
                .putLong(KEY_LOCKED_UNTIL, System.currentTimeMillis() + LOCKOUT_MS).apply()
            0
        } else {
            prefs.edit().putInt(KEY_FAILURES, failures).apply()
            MAX_FAILURES - failures
        }
    }

    fun resetFailures() {
        prefs.edit().putInt(KEY_FAILURES, 0).putLong(KEY_LOCKED_UNTIL, 0).apply()
    }

    fun clear() {
        prefs.edit().clear().apply()
    }

    private fun hash(code: String, salt: ByteArray): ByteArray =
        SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
            .generateSecret(PBEKeySpec(code.toCharArray(), salt, 20_000, 256))
            .encoded

    private fun encode(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.NO_WRAP)
    private fun decode(text: String) = Base64.decode(text, Base64.NO_WRAP)

    private companion object {
        const val KEY_SALT = "salt"
        const val KEY_HASH = "hash"
        const val KEY_FAILURES = "failures"
        const val KEY_LOCKED_UNTIL = "locked_until"
        const val MAX_FAILURES = 5
        const val LOCKOUT_MS = 30_000L
    }
}
