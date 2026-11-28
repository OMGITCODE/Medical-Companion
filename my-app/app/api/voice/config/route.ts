import { NextResponse } from "next/server";
import { requireUserId, route } from "@/lib/http";
import { voiceProvider } from "@/lib/voice/provider";

/** Which voice mode clients should use: "elevenlabs" (server STT/TTS) or "browser" (on-device). */
export const GET = route(async (req) => {
  await requireUserId(req);
  return NextResponse.json({ provider: voiceProvider(), maxRecordingSeconds: 60 });
});
