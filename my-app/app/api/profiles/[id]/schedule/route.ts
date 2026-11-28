import { NextResponse } from "next/server";
import { parseQuery, requireUserId, route } from "@/lib/http";
import { scheduleForDate } from "@/lib/services/doses";
import { getOwnedProfile } from "@/lib/services/profiles";
import { scheduleQuerySchema } from "@/lib/validation/medication";

type Ctx = { params: Promise<{ id: string }> };

/** GET ?date=YYYY-MM-DD (default: today in the profile's time zone). */
export const GET = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  const profile = await getOwnedProfile(userId, (await params).id);
  const { date } = parseQuery(req, scheduleQuerySchema);
  return NextResponse.json(await scheduleForDate(profile, date));
});
