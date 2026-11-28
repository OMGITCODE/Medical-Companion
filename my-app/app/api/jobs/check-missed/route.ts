import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { ApiError, route } from "@/lib/http";
import { runCheckMissed } from "@/lib/jobs/check-missed";
import { pruneCalls } from "@/lib/voice-agent/calls";

export const runtime = "nodejs";
export const maxDuration = 60;

/** `Authorization: Bearer <CRON_SECRET>` (what Vercel Cron sends) or `x-cron-secret: <CRON_SECRET>`. */
function assertCronSecret(req: Request): void {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new ApiError(503, "UPSTREAM_ERROR", "CRON_SECRET is not configured.");
  const header = req.headers.get("authorization");
  const given = header?.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : (req.headers.get("x-cron-secret") ?? "");
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new ApiError(401, "UNAUTHORIZED", "Invalid cron secret.");
  }
}

async function handle(req: Request): Promise<Response> {
  assertCronSecret(req);
  const started = Date.now();
  const result = await runCheckMissed();
  const expiredCalls = await pruneCalls().catch(() => 0);
  return NextResponse.json({ ok: true, ...result, expiredCalls, tookMs: Date.now() - started });
}

export const POST = route(handle);
export const GET = route(handle); // Vercel Cron uses GET
