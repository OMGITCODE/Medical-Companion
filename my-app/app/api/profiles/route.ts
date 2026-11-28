import { NextResponse } from "next/server";
import { parseJson, requireUserId, route } from "@/lib/http";
import { createProfile, listProfiles } from "@/lib/services/profiles";
import { profileCreateSchema } from "@/lib/validation/profile";

export const GET = route(async (req) => {
  const userId = await requireUserId(req);
  const profiles = await listProfiles(userId);
  return NextResponse.json({ profiles });
});

export const POST = route(async (req) => {
  const userId = await requireUserId(req);
  const input = await parseJson(req, profileCreateSchema);
  const profile = await createProfile(userId, input);
  return NextResponse.json({ profile }, { status: 201 });
});
