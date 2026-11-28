/**
 * Which voice mode to use. Kept free of SDK imports so pages can call it cheaply.
 * VOICE_PROVIDER=elevenlabs (and a key) → server STT/TTS; anything else → browser Web Speech API.
 */
export type VoiceProvider = "elevenlabs" | "browser";

export function voiceProvider(): VoiceProvider {
  return process.env.VOICE_PROVIDER === "elevenlabs" && process.env.ELEVENLABS_API_KEY ? "elevenlabs" : "browser";
}
