import { NextResponse } from "next/server";
import { requireUserId, route } from "@/lib/http";
import { getOwnedProfile } from "@/lib/services/profiles";
import { listThreads } from "@/lib/services/threads";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  const { id } = await params;
  const profile = await getOwnedProfile(userId, id);
  return NextResponse.json({ threads: await listThreads(profile.id) });
});
