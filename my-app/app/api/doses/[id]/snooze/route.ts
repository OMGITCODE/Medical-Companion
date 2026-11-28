import { NextResponse } from "next/server";
import { parseOptionalJson, requireUserId, route } from "@/lib/http";
import { snoozeDose } from "@/lib/services/doses";
import { snoozeSchema } from "@/lib/validation/medication";

type Ctx = { params: Promise<{ id: string }> };

/** Body `{ minutes }` (5–120, default 15). The dose becomes MISSED 30 min after the snooze ends. */
export const POST = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  const { minutes } = await parseOptionalJson(req, snoozeSchema);
  return NextResponse.json({ dose: await snoozeDose(userId, (await params).id, minutes) });
});
