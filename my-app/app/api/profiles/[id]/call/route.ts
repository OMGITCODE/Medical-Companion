import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ApiError, requireUserId, route } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { getOwnedProfile } from "@/lib/services/profiles";
import { placeAgentCall } from "@/lib/voice-agent/outbound";

type Ctx = { params: Promise<{ id: string }> };

/** POST: the phone agent calls the account's registered mobile number for this profile. */
export const POST = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  await getOwnedProfile(userId, (await params).id);
  rateLimit(`agent-call:${userId}`, 3, 10 * 60_000);
  const owner = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { phone: true } });
  if (!owner.phone) throw new ApiError(400, "NO_PHONE", "Add a mobile number to your account first.");
  const call = await placeAgentCall(owner.phone, "checkin");
  return NextResponse.json({ ok: true, conversationId: call.conversationId });
});
