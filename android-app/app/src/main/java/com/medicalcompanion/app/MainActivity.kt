package com.medicalcompanion.app

import android.Manifest
import android.app.NotificationManager
import android.os.Build
import android.provider.Settings
import androidx.appcompat.app.AlertDialog
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.addCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import java.io.File

/**
 * The app itself: the Medicine Companion website, unchanged, in a WebView. Sign-in happens on the website
 * once and its session cookie is kept. Every time the app comes back from the background it re-locks.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var web: WebView
    private val appUrl = BuildConfig.APP_URL
    private val appHost = Uri.parse(appUrl).host

    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var cameraFile: File? = null
    private var cameraUri: Uri? = null
    private var pendingMicRequest: PermissionRequest? = null
    private var speech: SpeechBridge? = null
    private val handler = Handler(Looper.getMainLooper())
    /** While the app is open, pick up medicines added in the chat within a minute. */
    private val resync = object : Runnable {
        override fun run() {
            if (AppLock.unlocked) AlarmSync.syncAsync(this@MainActivity)
            handler.postDelayed(this, 60_000)
        }
    }

    private val notificationPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        askFullScreenAlarmsOnce()
    }

    private val fileChooser = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        AppLock.inExternalActivity = false
        val callback = fileCallback ?: return@registerForActivityResult
        fileCallback = null
        var uris = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
        if (uris.isNullOrEmpty() && result.resultCode == RESULT_OK && (cameraFile?.length() ?: 0L) > 0L) {
            uris = arrayOf(cameraUri!!)
        }
        callback.onReceiveValue(uris)
    }

    private val micPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        pendingMicRequest?.let { if (granted) it.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else it.deny() }
        pendingMicRequest = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        setContentView(web)

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false // spoken replies
            allowFileAccess = false
            setSupportZoom(false)
        }
        // Spoken replies: the phone's text-to-speech stands in for the browser voice the WebView lacks.
        speech = SpeechBridge(this, web).also { web.addJavascriptInterface(it, SpeechBridge.JS_NAME) }
        Alarms.scheduleHourlySync(this)

        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(web, true)
        }

        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url
                if ((uri.scheme == "https" || uri.scheme == "http") && uri.host == appHost) return false
                // Links to other sites, phone numbers and e-mail open in the phone's own apps.
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, uri))
                } catch (_: ActivityNotFoundException) {
                }
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (Uri.parse(url).host == appHost) {
                    view.evaluateJavascript(SpeechBridge.POLYFILL, null)
                    AlarmSync.syncAsync(this@MainActivity) // refresh medicine alarms after sign-in / navigation
                }
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) view.loadDataWithBaseURL(null, offlinePage(), "text/html", "utf-8", null)
            }
        }

        web.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread {
                    val wantsMic = request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                    if (!wantsMic || request.origin.host != appHost) {
                        request.deny()
                    } else if (ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.RECORD_AUDIO)
                        == PackageManager.PERMISSION_GRANTED
                    ) {
                        request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                    } else {
                        pendingMicRequest?.deny()
                        pendingMicRequest = request
                        micPermission.launch(Manifest.permission.RECORD_AUDIO)
                    }
                }
            }

            override fun onShowFileChooser(
                view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams
            ): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                return openFileChooser(params)
            }
        }

        onBackPressedDispatcher.addCallback(this) {
            if (web.canGoBack()) web.goBack() else moveTaskToBack(true)
        }

        if (savedInstanceState != null) web.restoreState(savedInstanceState) else web.loadUrl(appUrl)
    }

    /** Gallery / files, plus the camera for image uploads (prescription photos). */
    private fun openFileChooser(params: WebChromeClient.FileChooserParams): Boolean {
        val pick = params.createIntent()
        val extra = mutableListOf<Intent>()
        val acceptsImages = params.acceptTypes.isEmpty() || params.acceptTypes.any { it.isBlank() || it.startsWith("image") }
        if (acceptsImages) {
            val dir = File(cacheDir, "images").apply { mkdirs() }
            val file = File.createTempFile("photo_", ".jpg", dir)
            val uri = FileProvider.getUriForFile(this, "$packageName.files", file)
            cameraFile = file
            cameraUri = uri
            extra += Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                .putExtra(MediaStore.EXTRA_OUTPUT, uri)
                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } else {
            cameraFile = null
            cameraUri = null
        }
        val chooser = Intent.createChooser(pick, "Choose a photo")
            .putExtra(Intent.EXTRA_INITIAL_INTENTS, extra.toTypedArray())
        return try {
            AppLock.inExternalActivity = true
            fileChooser.launch(chooser)
            true
        } catch (_: ActivityNotFoundException) {
            AppLock.inExternalActivity = false
            fileCallback?.onReceiveValue(null)
            fileCallback = null
            false
        }
    }

    override fun onStart() {
        super.onStart()
        // Every return to the app (cold start, from recents, from the home screen) goes through the lock.
        if (!AppLock.unlocked) {
            startActivity(Intent(this, LockActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION))
        }
    }

    override fun onResume() {
        super.onResume()
        if (AppLock.unlocked) {
            AlarmSync.syncAsync(this, force = true)
            askAlarmPermissions()
        }
        handler.removeCallbacks(resync)
        handler.postDelayed(resync, 60_000)
    }

    override fun onPause() {
        super.onPause()
        handler.removeCallbacks(resync)
    }

    /** Alarms need notifications (Android 13+) and, for the full-screen ring, the full-screen permission (Android 14+). */
    private fun askAlarmPermissions() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            askFullScreenAlarmsOnce()
        }
    }

    private fun askFullScreenAlarmsOnce() {
        if (Build.VERSION.SDK_INT < 34) return
        val prefs = getSharedPreferences("app_lock", MODE_PRIVATE)
        if (prefs.getBoolean("asked_full_screen", false)) return
        if (getSystemService(NotificationManager::class.java).canUseFullScreenIntent()) return
        prefs.edit().putBoolean("asked_full_screen", true).apply()
        AlertDialog.Builder(this)
            .setTitle("Allow medicine alarms")
            .setMessage("To show the medicine alarm on the full screen, allow full-screen notifications for Medicine Companion on the next screen.")
            .setPositiveButton("Open settings") { _, _ ->
                runCatching {
                    startActivity(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:$packageName")))
                }
            }
            .setNegativeButton("Later", null)
            .show()
    }

    override fun onStop() {
        super.onStop()
        CookieManager.getInstance().flush() // keep the website sign-in across restarts
        if (!isChangingConfigurations && !AppLock.inExternalActivity) AppLock.unlocked = false
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    override fun onDestroy() {
        speech?.shutdown()
        web.destroy()
        super.onDestroy()
    }

    private fun offlinePage() = """
        <html><body style="font-family:sans-serif;text-align:center;padding:48px 24px">
        <h2>No internet connection</h2>
        <p style="font-size:18px">Medicine Companion needs the internet. Check your connection and try again.</p>
        <p><a href="$appUrl" style="font-size:20px;padding:12px 24px;background:#111;color:#fff;border-radius:8px;text-decoration:none">Try again</a></p>
        </body></html>
    """.trimIndent()
}
