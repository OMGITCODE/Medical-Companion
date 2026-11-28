"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { listenOnce, speakWithBrowser, stopBrowserSpeech, type BrowserListening } from "@/lib/voice/browser-speech";
import { sanitizeForSpeech } from "@/lib/voice/sanitize-for-speech";

export type VoiceMode = "elevenlabs" | "browser";
export type ListenState = "idle" | "recording" | "transcribing";

const MAX_RECORDING_MS = 60_000;

type ApiErrorJson = { error?: { code?: string; message?: string; details?: { fallback?: string } } };

async function readError(res: Response): Promise<ApiErrorJson["error"]> {
  try {
    return ((await res.json()) as ApiErrorJson).error;
  } catch {
    return undefined;
  }
}

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return undefined;
}

/**
 * Voice in/out for one profile.
 * - "elevenlabs": MediaRecorder → /api/voice/transcribe, and /api/voice/speak → <audio>.
 * - "browser" (basic voice mode): Web Speech API, no credits needed.
 * Any ElevenLabs failure (quota, timeout, disabled) switches to basic mode automatically.
 */
export function useVoice(opts: {
  profileId: string;
  language: string;
  voiceSpeed: number;
  provider: VoiceMode;
  onError?: (message: string) => void;
}) {
  const { profileId, language, voiceSpeed, provider, onError } = opts;
  const [mode, setMode] = useState<VoiceMode>(provider);
  const [listenState, setListenState] = useState<ListenState>("idle");
  const [speaking, setSpeaking] = useState(false);
  const [lastSpoken, setLastSpoken] = useState<string | null>(null);

  const recorder = useRef<MediaRecorder | null>(null);
  const browserListen = useRef<BrowserListening | null>(null);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const audioUrl = useRef<string | null>(null);

  const fallBack = useCallback(
    (message: string) => {
      setMode("browser");
      onError?.(message);
    },
    [onError],
  );

  // ---------------------------------------------------------------- input

  const startListening = useCallback(
    async (onTranscript: (text: string) => void) => {
      if (listenState !== "idle") return;
      if (mode === "browser") {
        try {
          const l = listenOnce(language, MAX_RECORDING_MS);
          browserListen.current = l;
          setListenState("recording");
          const text = await l.result;
          if (text) onTranscript(text);
        } catch (err) {
          onError?.(err instanceof Error ? err.message : "Couldn't use the microphone.");
        } finally {
          browserListen.current = null;
          setListenState("idle");
        }
        return;
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch {
        onError?.("Please allow microphone access to use voice.");
        return;
      }
      const mimeType = pickMimeType();
      const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (stopTimer.current) clearTimeout(stopTimer.current);
        recorder.current = null;
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        if (blob.size === 0) {
          setListenState("idle");
          return;
        }
        setListenState("transcribing");
        try {
          const form = new FormData();
          form.append("audio", blob, `speech.${blob.type.includes("mp4") ? "m4a" : "webm"}`);
          form.append("profileId", profileId);
          const res = await fetch("/api/voice/transcribe", { method: "POST", body: form });
          if (!res.ok) {
            const err = await readError(res);
            if (err?.details?.fallback === "browser") {
              fallBack(`Basic voice mode: ${err.message ?? "voice service unavailable"} Tap the mic to try again.`);
            } else {
              onError?.(err?.message ?? "Couldn't understand the recording.");
            }
            return;
          }
          const { text } = (await res.json()) as { text: string };
          if (text) onTranscript(text);
          else onError?.("I didn't catch anything. Please try again.");
        } catch {
          fallBack("Basic voice mode: the voice service couldn't be reached. Tap the mic to try again.");
        } finally {
          setListenState("idle");
        }
      };
      recorder.current = rec;
      rec.start();
      setListenState("recording");
      stopTimer.current = setTimeout(() => rec.state === "recording" && rec.stop(), MAX_RECORDING_MS);
    },
    [fallBack, language, listenState, mode, onError, profileId],
  );

  const stopListening = useCallback(() => {
    if (recorder.current?.state === "recording") recorder.current.stop();
    browserListen.current?.stop();
  }, []);

  // ---------------------------------------------------------------- output

  const stopSpeaking = useCallback(() => {
    audio.current?.pause();
    stopBrowserSpeech();
    setSpeaking(false);
  }, []);

  const playUrl = useCallback(async (url: string) => {
    audio.current ??= new Audio();
    const el = audio.current;
    el.src = url;
    el.onended = () => setSpeaking(false);
    el.onerror = () => setSpeaking(false);
    setSpeaking(true);
    try {
      await el.play();
    } catch {
      setSpeaking(false); // autoplay blocked: the Replay button still works
    }
  }, []);

  const speakBrowser = useCallback(
    async (text: string) => {
      setSpeaking(true);
      await speakWithBrowser(sanitizeForSpeech(text, language), language, voiceSpeed);
      setSpeaking(false);
    },
    [language, voiceSpeed],
  );

  const speak = useCallback(
    async (text: string) => {
      stopSpeaking();
      setLastSpoken(text);
      if (audioUrl.current) {
        URL.revokeObjectURL(audioUrl.current);
        audioUrl.current = null;
      }
      if (mode === "browser") return speakBrowser(text);
      try {
        const res = await fetch("/api/voice/speak", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text, profileId }),
        });
        if (!res.ok) {
          const err = await readError(res);
          if (err?.details?.fallback === "browser") fallBack(`Basic voice mode: ${err.message ?? "voice unavailable"}`);
          return speakBrowser(text);
        }
        audioUrl.current = URL.createObjectURL(await res.blob());
        await playUrl(audioUrl.current);
      } catch {
        fallBack("Basic voice mode: the voice service couldn't be reached.");
        return speakBrowser(text);
      }
    },
    [fallBack, mode, playUrl, profileId, speakBrowser, stopSpeaking],
  );

  /** Replays the last reply without another TTS call (browser mode re-speaks). */
  const replay = useCallback(async () => {
    if (audioUrl.current) return playUrl(audioUrl.current);
    if (lastSpoken) return speakBrowser(lastSpoken);
  }, [lastSpoken, playUrl, speakBrowser]);

  useEffect(
    () => () => {
      recorder.current?.stop();
      browserListen.current?.stop();
      audio.current?.pause();
      stopBrowserSpeech();
      if (audioUrl.current) URL.revokeObjectURL(audioUrl.current);
    },
    [],
  );

  return {
    mode,
    basicMode: mode === "browser",
    listenState,
    speaking,
    canReplay: lastSpoken !== null,
    startListening,
    stopListening,
    speak,
    replay,
    stopSpeaking,
  };
}
