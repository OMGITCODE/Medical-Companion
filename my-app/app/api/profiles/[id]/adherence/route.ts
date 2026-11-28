import { NextResponse } from "next/server";
import { parseQuery, requireUserId, route } from "@/lib/http";
import { adherenceReport } from "@/lib/services/doses";
import { getOwnedProfile } from "@/lib/services/profiles";
import { adherenceQuerySchema } from "@/lib/validation/medication";

type Ctx = { params: Promise<{ id: string }> };

/** GET ?range=7d (1d–90d): per-day and per-medicine taken / missed / pending and %. */
export const GET = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  const profile = await getOwnedProfile(userId, (await params).id);
  const { range } = parseQuery(req, adherenceQuerySchema);
  return NextResponse.json(await adherenceReport(profile, range));
});
