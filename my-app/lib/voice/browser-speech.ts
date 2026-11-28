/**
 * "Basic voice mode": the browser's built-in Web Speech API, used when VOICE_PROVIDER=browser
 * or when ElevenLabs fails / runs out of credits. Client-only.
 */

// Minimal typings: TypeScript's DOM lib doesn't ship SpeechRecognition.
type RecognitionAlternative = { transcript: string };
type RecognitionResult = { isFinal: boolean; length: number; [index: number]: RecognitionAlternative };
type RecognitionEvent = { results: { length: number; [index: number]: RecognitionResult } };
type RecognitionErrorEvent = { error: string };

interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function browserLocale(language: string): string {
  return language === "hi" ? "hi-IN" : "en-IN";
}

export function canRecognize(): boolean {
  return recognitionCtor() !== null;
}

export function canSpeak(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export type BrowserListening = { stop: () => void; result: Promise<string> };

/** Starts listening; resolves with the final transcript when the user stops or pauses. */
export function listenOnce(language: string, maxMs = 60_000): BrowserListening {
  const Ctor = recognitionCtor();
  if (!Ctor) {
    return { stop: () => {}, result: Promise.reject(new Error("Speech recognition isn't supported in this browser.")) };
  }
  const rec = new Ctor();
  rec.lang = browserLocale(language);
  rec.interimResults = false;
  rec.continuous = true;
  rec.maxAlternatives = 1;
  let transcript = "";
  const result = new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => rec.stop(), maxMs);
    rec.onresult = (e) => {
      transcript = "";
      for (let i = 0; i < e.results.length; i++) {
        if (e.results[i].isFinal) transcript += `${e.results[i][0].transcript} `;
      }
    };
    rec.onerror = (e) => {
      clearTimeout(timer);
      if (e.error === "no-speech" || e.error === "aborted") resolve("");
      else reject(new Error(e.error === "not-allowed" ? "Microphone permission was denied." : `Speech error: ${e.error}`));
    };
    rec.onend = () => {
      clearTimeout(timer);
      resolve(transcript.trim());
    };
    rec.start();
  });
  return { stop: () => rec.stop(), result };
}

/** Speaks text with the browser voice. Resolves when finished (or stopped). */
export function speakWithBrowser(text: string, language: string, rate: number): Promise<void> {
  if (!canSpeak()) return Promise.resolve();
  return new Promise((resolve) => {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = browserLocale(language);
    u.rate = Math.min(1.5, Math.max(0.5, rate));
    const voice = window.speechSynthesis.getVoices().find((v) => v.lang === u.lang || v.lang.startsWith(language));
    if (voice) u.voice = voice;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    window.speechSynthesis.speak(u);
  });
}

export function stopBrowserSpeech(): void {
  if (canSpeak()) window.speechSynthesis.cancel();
}
