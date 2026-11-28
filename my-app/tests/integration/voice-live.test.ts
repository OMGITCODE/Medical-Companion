/**
 * Live ElevenLabs round trip (uses a few credits): TTS a short sentence, then STT the audio back.
 *   RUN_VOICE_TESTS=1 npx vitest run tests/integration/voice-live.test.ts
 */
import { describe, expect, it } from "vitest";
import { synthesizeStream, transcribe } from "@/lib/voice/elevenlabs";
import { sanitizeForSpeech } from "@/lib/voice/sanitize-for-speech";

describe.skipIf(process.env.RUN_VOICE_TESTS !== "1" || !process.env.ELEVENLABS_API_KEY)("ElevenLabs live", () => {
  it("speaks and transcribes back", async () => {
    process.env.VOICE_PROVIDER = "elevenlabs";
    const text = sanitizeForSpeech("**Time** to take Metformin 500mg at 21:00, after food.");
    expect(text).toBe("Time to take Metformin 500 milligrams at 9 PM, after food.");

    const stream = await synthesizeStream(text, { voiceId: null, speed: 0.9, language: "en" });
    const chunks: Uint8Array[] = [];
    const reader = stream.getReader();
    for (let r = await reader.read(); !r.done; r = await reader.read()) chunks.push(r.value);
    const bytes = Buffer.concat(chunks);
    expect(bytes.length).toBeGreaterThan(5_000);
    // MP3: ID3 tag or an MPEG frame sync.
    expect(bytes.subarray(0, 3).toString() === "ID3" || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)).toBe(true);

    const res = await transcribe(new Blob([bytes], { type: "audio/mpeg" }), "en");
    expect(res.text.toLowerCase()).toContain("metformin");
    expect(res.text).toMatch(/500/);
    console.log("round trip transcript:", res.text, res.languageCode);
  }, 60_000);
});
