import { NextResponse } from "next/server";
import { parseJson, requireUserId, route } from "@/lib/http";
import { deleteProfile, getOwnedProfile, updateProfile } from "@/lib/services/profiles";
import { profileUpdateSchema } from "@/lib/validation/profile";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  const { id } = await params;
  const profile = await getOwnedProfile(userId, id);
  return NextResponse.json({ profile });
});

export const PATCH = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  const { id } = await params;
  const input = await parseJson(req, profileUpdateSchema);
  const profile = await updateProfile(userId, id, input);
  return NextResponse.json({ profile });
});

export const DELETE = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  const { id } = await params;
  await deleteProfile(userId, id);
  return new NextResponse(null, { status: 204 });
});
