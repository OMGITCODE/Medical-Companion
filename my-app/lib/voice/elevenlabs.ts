import "server-only";
import { ElevenLabsClient, ElevenLabsError, ElevenLabsTimeoutError } from "@elevenlabs/elevenlabs-js";
import { ApiError } from "@/lib/errors";
import { voiceProvider } from "@/lib/voice/provider";

/**
 * ElevenLabs Speech-to-Text and Text-to-Speech. The API key never leaves the server.
 * The in-app chat does not use ElevenLabs Agents: the LangGraph agent is its only brain.
 * Phone calls do use an ElevenLabs agent (lib/voice-agent), answering from fixed record lookups.
 */

export const VOICE_TIMEOUT_MS = 15_000;

export { voiceProvider, type VoiceProvider } from "@/lib/voice/provider";

export function assertElevenLabsEnabled(): void {
  if (voiceProvider() !== "elevenlabs") {
    throw new ApiError(503, "VOICE_DISABLED", "Server voice is off; use the browser's voice instead.", {
      fallback: "browser",
    });
  }
}

const globalForEleven = globalThis as unknown as { eleven?: ElevenLabsClient };

export function client(): ElevenLabsClient {
  globalForEleven.eleven ??= new ElevenLabsClient({ apiKey: process.env.ELEVENLABS_API_KEY, maxRetries: 1 });
  return globalForEleven.eleven;
}

function bodyText(body: unknown): string {
  try {
    return typeof body === "string" ? body : JSON.stringify(body ?? "");
  } catch {
    return "";
  }
}

/** Maps SDK errors to typed API errors the clients can act on (e.g. switch to browser voice). */
export function toVoiceError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (err instanceof ElevenLabsTimeoutError || (err instanceof Error && err.name === "TimeoutError")) {
    return new ApiError(504, "TIMEOUT", "Voice service took too long. Please try again.", { fallback: "browser" });
  }
  if (err instanceof ElevenLabsError) {
    const detail = bodyText(err.body).toLowerCase();
    if (detail.includes("paid_plan_required")) {
      // e.g. a library voice on a free plan: pick a premade voice in profile settings / ELEVENLABS_VOICE_ID.
      console.warn("[voice] ElevenLabs needs a paid plan for this request:", detail.slice(0, 300));
      return new ApiError(402, "VOICE_PLAN_REQUIRED", "This voice isn't available on the current ElevenLabs plan. Using basic voice.", {
        fallback: "browser",
      });
    }
    if (err.statusCode === 402 || detail.includes("quota") || detail.includes("credits")) {
      return new ApiError(402, "VOICE_QUOTA_EXCEEDED", "Voice credits are used up. Switching to basic voice.", {
        fallback: "browser",
      });
    }
    if (err.statusCode === 429) {
      return new ApiError(429, "RATE_LIMITED", "Voice service is busy. Please try again in a moment.", { fallback: "browser" });
    }
    if (err.statusCode === 401) {
      return new ApiError(502, "UPSTREAM_ERROR", "Voice service is not set up correctly.", { fallback: "browser" });
    }
    return new ApiError(502, "UPSTREAM_ERROR", "Voice service had a problem. Please try again.", { fallback: "browser" });
  }
  console.error("[voice] unexpected error", err);
  return new ApiError(502, "UPSTREAM_ERROR", "Voice service had a problem. Please try again.", { fallback: "browser" });
}

function requestOptions(signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(VOICE_TIMEOUT_MS);
  return {
    timeoutInSeconds: VOICE_TIMEOUT_MS / 1000,
    maxRetries: 1,
    abortSignal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  };
}

export async function transcribe(
  audio: Blob,
  languageHint: string | undefined,
  signal?: AbortSignal,
): Promise<{ text: string; languageCode: string | null }> {
  assertElevenLabsEnabled();
  try {
    const res = await client().speechToText.convert(
      {
        file: audio,
        modelId: process.env.ELEVENLABS_STT_MODEL ?? "scribe_v1",
        languageCode: languageHint,
        tagAudioEvents: false, // no "(laughs)" in the transcript
      },
      requestOptions(signal),
    );
    return { text: res.text.trim(), languageCode: res.languageCode ?? null };
  } catch (err) {
    throw toVoiceError(err);
  }
}

/** Streams MP3 audio. `speed` is clamped to ElevenLabs' supported 0.7–1.2. */
export async function synthesizeStream(
  text: string,
  opts: { voiceId: string | null; speed: number; language: string },
  signal?: AbortSignal,
): Promise<ReadableStream<Uint8Array>> {
  assertElevenLabsEnabled();
  const voiceId = opts.voiceId || process.env.ELEVENLABS_VOICE_ID;
  if (!voiceId) throw new ApiError(503, "VOICE_DISABLED", "No voice is configured.", { fallback: "browser" });
  try {
    return await client().textToSpeech.stream(
      voiceId,
      {
        text,
        modelId: process.env.ELEVENLABS_TTS_MODEL ?? "eleven_flash_v2_5", // multilingual, low latency
        languageCode: opts.language,
        outputFormat: "mp3_44100_128",
        voiceSettings: { speed: Math.min(1.2, Math.max(0.7, opts.speed)), stability: 0.6, similarityBoost: 0.75 },
      },
      requestOptions(signal),
    );
  } catch (err) {
    throw toVoiceError(err);
  }
}
