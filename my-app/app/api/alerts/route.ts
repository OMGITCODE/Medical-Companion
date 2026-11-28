import { NextResponse } from "next/server";
import { z } from "zod";
import { parseQuery, requireUserId, route } from "@/lib/http";
import { listAlerts } from "@/lib/services/alerts";

const query = z.object({
  unread: z.enum(["0", "1", "true", "false"]).optional(),
  profileId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

/** GET ?unread=1&profileId=…&limit=50: alerts for all of the caller's profiles, newest first. */
export const GET = route(async (req) => {
  const userId = await requireUserId(req);
  const q = parseQuery(req, query);
  const alerts = await listAlerts(userId, {
    unreadOnly: q.unread === "1" || q.unread === "true",
    profileId: q.profileId,
    limit: q.limit,
  });
  return NextResponse.json({
    alerts: alerts.map(({ profile, ...a }) => ({ ...a, profileName: profile.name })),
  });
});
