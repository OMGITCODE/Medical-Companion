import { z } from "zod";
import { ApiError, parseJson, requireUserId, route } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { getOwnedProfile } from "@/lib/services/profiles";
import { assertElevenLabsEnabled, synthesizeStream } from "@/lib/voice/elevenlabs";
import { sanitizeForSpeech } from "@/lib/voice/sanitize-for-speech";

export const runtime = "nodejs";
export const maxDuration = 30;

const body = z.object({
  text: z.string().trim().min(1, "Nothing to say.").max(8000),
  profileId: z.string().min(1),
});

/**
 * `{ text, profileId }` → streamed audio/mpeg in the profile's voice and speed.
 * Text is cleaned first (markdown, tables, emojis, URLs removed; units expanded).
 */
export const POST = route(async (req) => {
  const userId = await requireUserId(req);
  rateLimit(`voice:tts:${userId}`, 30, 60_000);
  assertElevenLabsEnabled();
  const input = await parseJson(req, body);
  const profile = await getOwnedProfile(userId, input.profileId);

  const spoken = sanitizeForSpeech(input.text, profile.language);
  if (!spoken) throw new ApiError(400, "BAD_REQUEST", "Nothing to say after cleaning the text.");

  const audio = await synthesizeStream(
    spoken,
    { voiceId: profile.voiceId, speed: profile.voiceSpeed, language: profile.language },
    req.signal,
  );
  return new Response(audio, {
    headers: {
      "content-type": "audio/mpeg",
      "cache-control": "no-store",
      "x-spoken-text-length": String(spoken.length),
    },
  });
});
