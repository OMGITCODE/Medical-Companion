import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, requireUserId, route } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { getOwnedProfile } from "@/lib/services/profiles";
import { transcribe, assertElevenLabsEnabled } from "@/lib/voice/elevenlabs";

export const runtime = "nodejs";
export const maxDuration = 30;

/** ~60 s of webm/opus is well under 1 MB; 4 MB leaves room for other codecs. */
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const fields = z.object({ profileId: z.string().min(1) });

/**
 * multipart/form-data: `audio` (webm/opus from MediaRecorder, max 60 s) + `profileId`.
 * The profile's language is sent to ElevenLabs as a hint. Returns `{ text, languageCode }`.
 */
export const POST = route(async (req) => {
  const userId = await requireUserId(req);
  rateLimit(`voice:stt:${userId}`, 15, 60_000);
  assertElevenLabsEnabled();

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ApiError(400, "BAD_REQUEST", "Send multipart/form-data with an `audio` file.");
  }
  const { profileId } = fields.parse({ profileId: form.get("profileId") });
  const profile = await getOwnedProfile(userId, profileId);

  const audio = form.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) {
    throw new ApiError(400, "BAD_REQUEST", "No audio was received.");
  }
  if (audio.size > MAX_AUDIO_BYTES) {
    throw new ApiError(413, "PAYLOAD_TOO_LARGE", "Recording is too long. Please keep it under a minute.");
  }
  if (audio.type && !audio.type.startsWith("audio/") && audio.type !== "video/webm") {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "That doesn't look like an audio recording.");
  }

  const result = await transcribe(audio, profile.language, req.signal);
  return NextResponse.json({ ...result, provider: "elevenlabs" });
});
