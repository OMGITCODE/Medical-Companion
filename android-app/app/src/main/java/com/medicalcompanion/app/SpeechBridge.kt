package com.medicalcompanion.app

import android.content.Context
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONObject
import java.util.Locale

/**
 * Android's WebView has no voices for the browser speech API the website uses ("basic voice mode"),
 * so replies were silent. This bridge provides window.speechSynthesis backed by the phone's own
 * text-to-speech engine. The website code is unchanged.
 */
class SpeechBridge(context: Context, private val web: WebView) : TextToSpeech.OnInitListener {
    private val tts = TextToSpeech(context.applicationContext, this)
    @Volatile private var ready = false
    private val queued = mutableListOf<Triple<String, String, Pair<String, Float>>>()

    init {
        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String) {}
            override fun onDone(utteranceId: String) = finished(utteranceId, true)
            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String) = finished(utteranceId, false)
            override fun onError(utteranceId: String, errorCode: Int) = finished(utteranceId, false)
        })
    }

    override fun onInit(status: Int) {
        ready = status == TextToSpeech.SUCCESS
        synchronized(queued) {
            queued.forEach { (id, text, opts) -> if (ready) say(id, text, opts.first, opts.second) else finished(id, false) }
            queued.clear()
        }
    }

    @JavascriptInterface
    fun speak(id: String, text: String, lang: String, rate: Float) {
        if (!ready) {
            synchronized(queued) { queued += Triple(id, text, lang to rate) }
            return
        }
        say(id, text, lang, rate)
    }

    @JavascriptInterface
    fun stop() {
        tts.stop()
    }

    private fun say(id: String, text: String, lang: String, rate: Float) {
        val locale = if (lang.isNotBlank()) Locale.forLanguageTag(lang) else Locale.getDefault()
        if (tts.isLanguageAvailable(locale) >= TextToSpeech.LANG_AVAILABLE) tts.language = locale
        tts.setSpeechRate(rate.coerceIn(0.5f, 2f))
        // Long replies are split by the engine's limit.
        val max = TextToSpeech.getMaxSpeechInputLength() - 1
        val chunks = text.chunked(max)
        chunks.forEachIndexed { i, part ->
            val utteranceId = if (i == chunks.lastIndex) id else "$id#$i"
            tts.speak(part, if (i == 0) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD, null, utteranceId)
        }
    }

    private fun finished(utteranceId: String, ok: Boolean) {
        if (utteranceId.contains('#')) return // only the last chunk reports back
        web.post { web.evaluateJavascript("window.__nativeTtsDone && window.__nativeTtsDone(${JSONObject.quote(utteranceId)}, $ok)", null) }
    }

    fun shutdown() {
        tts.stop()
        tts.shutdown()
    }

    companion object {
        const val JS_NAME = "MedCompanionTTS"

        /** Replaces window.speechSynthesis / SpeechSynthesisUtterance with the native engine. */
        val POLYFILL = """
            (function () {
              if (!window.$JS_NAME || window.__nativeTtsInstalled) return;
              window.__nativeTtsInstalled = true;
              var pending = {}, seq = 0;
              function Utterance(text) {
                this.text = text || ""; this.lang = ""; this.rate = 1; this.pitch = 1; this.volume = 1; this.voice = null;
                this.onstart = null; this.onend = null; this.onerror = null;
              }
              Utterance.prototype.addEventListener = function (t, f) { this["on" + t] = f; };
              var synth = {
                speaking: false, pending: false, paused: false, onvoiceschanged: null,
                getVoices: function () { return []; },
                speak: function (u) {
                  var id = "u" + (++seq);
                  pending[id] = u; synth.speaking = true;
                  try { if (u.onstart) u.onstart({}); } catch (e) {}
                  window.$JS_NAME.speak(id, String(u.text || ""), String(u.lang || ""), Number(u.rate) || 1);
                },
                cancel: function () {
                  window.$JS_NAME.stop();
                  var ids = Object.keys(pending);
                  ids.forEach(function (id) { window.__nativeTtsDone(id, false, "interrupted"); });
                },
                pause: function () {}, resume: function () {},
                addEventListener: function () {}, removeEventListener: function () {}
              };
              window.__nativeTtsDone = function (id, ok, reason) {
                var u = pending[id]; delete pending[id];
                synth.speaking = Object.keys(pending).length > 0;
                if (!u) return;
                try { if (ok) { if (u.onend) u.onend({}); } else if (u.onerror) u.onerror({ error: reason || "synthesis-failed" }); } catch (e) {}
              };
              try { Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true }); } catch (e) { window.speechSynthesis = synth; }
              window.SpeechSynthesisUtterance = Utterance;
            })();
        """.trimIndent()
    }
}
