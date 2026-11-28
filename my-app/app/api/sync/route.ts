import { NextResponse } from "next/server";
import { z } from "zod";
import { parseQuery, requireUserId, route } from "@/lib/http";
import { buildSync } from "@/lib/services/sync";

const query = z.object({
  /** ISO timestamp or epoch milliseconds; omit for a full snapshot. */
  since: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v) return null;
      const d = /^\d+$/.test(v) ? new Date(Number(v)) : new Date(v);
      if (Number.isNaN(d.getTime())) {
        ctx.addIssue({ code: "custom", message: "since must be an ISO timestamp or epoch milliseconds" });
        return z.NEVER;
      }
      return d;
    }),
});

export const GET = route(async (req) => {
  const userId = await requireUserId(req);
  const { since } = parseQuery(req, query);
  return NextResponse.json(await buildSync(userId, since));
});
