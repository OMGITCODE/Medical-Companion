import { createHash, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { normalizePhone } from "@/lib/validation/phone";

/**
 * Server side of the ElevenLabs phone agent. ElevenLabs runs the conversation; this app only
 * answers its webhooks. Every webhook carries a shared secret header, and the caller's identity
 * is bound to the ElevenLabs conversation id (a system variable the LLM cannot change).
 */

// Values pasted into a dashboard or piped from a shell can carry stray spaces or line breaks,
// which silently break comparisons, URLs and Twilio signatures. Clean them once, on import.
for (const k of ["ELEVENLABS_PHONE_PROVIDER", "APP_BASE_URL", "IVR_PHONE_NUMBER", "ELEVENLABS_AGENT_ID",
  "ELEVENLABS_AGENT_PHONE_NUMBER_ID", "ELEVENLABS_AGENT_SECRET", "ELEVENLABS_API_KEY", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN"]) {
  const v = process.env[k];
  if (v !== undefined) process.env[k] = v.trim();
}

export const SECRET_HEADER = "x-agent-secret";
const CALL_TTL_MS = 30 * 60_000;

export type CallerStatus = "new" | "registered" | "shared" | "no_profile" | "unknown_number";
export type CallReason = "inbound" | "checkin" | "missed_dose";

const digest = (s: string) => createHash("sha256").update(s).digest();

/** True only when the request carries ELEVENLABS_AGENT_SECRET. Unset secret = nothing is authorized. */
export function authorized(req: Request): boolean {
  const secret = process.env.ELEVENLABS_AGENT_SECRET;
  if (!secret) return false;
  return timingSafeEqual(digest(req.headers.get(SECRET_HEADER) ?? ""), digest(secret));
}

/** What the agent may know before a PIN check. Never includes names or health data. */
export async function callerStatus(phone: string | null): Promise<CallerStatus> {
  if (!phone) return "unknown_number";
  const owner = await db.user.findUnique({ where: { phone }, select: { profiles: { select: { id: true }, take: 2 } } });
  if (!owner) return "new";
  if (!owner.profiles.length) return "no_profile";
  return owner.profiles.length > 1 ? "shared" : "registered";
}

/** Records which number a conversation belongs to. Outbound calls overwrite: we dialled that number. */
export async function openCall(conversationId: string, phone: string, direction: "inbound" | "outbound") {
  const expiresAt = new Date(Date.now() + CALL_TTL_MS);
  await db.agentCall.upsert({
    where: { conversationId },
    create: { conversationId, phone, direction, expiresAt },
    update: direction === "outbound" ? { phone, direction, profileId: null, version: null, expiresAt } : {},
  });
}

/** The live call for a tool request. Falls back to the inbound caller id when the init webhook did not record it. */
export async function resolveCall(conversationId: string, callerId: string, trustedPhone: string | null = null) {
  if (!conversationId) return null;
  let call = await db.agentCall.findUnique({ where: { conversationId } });
  // A phone from a valid call token (this app placed or connected the call) wins over the caller id.
  if (trustedPhone && call?.phone !== trustedPhone) {
    await openCall(conversationId, trustedPhone, "outbound");
    call = await db.agentCall.findUnique({ where: { conversationId } });
  }
  if (!call) {
    // Browser tests (ElevenLabs "Test AI agent") have no caller id. For local testing only,
    // ELEVENLABS_TEST_CALLER_PHONE stands in for it. The PIN is still required. Never set it in production.
    const test = process.env.ELEVENLABS_TEST_CALLER_PHONE;
    const phone = normalizePhone(callerId) ?? (test ? normalizePhone(test) : null);
    if (!phone) return null;
    await openCall(conversationId, phone, "inbound");
    call = await db.agentCall.findUnique({ where: { conversationId } });
  }
  return call && call.expiresAt > new Date() ? call : null;
}

export async function markVerified(conversationId: string, profileId: string, version: string) {
  await db.agentCall.update({ where: { conversationId }, data: { profileId, version } });
}

/** Housekeeping; safe to run from the missed-dose job. */
export async function pruneCalls(now = new Date()) {
  return (await db.agentCall.deleteMany({ where: { expiresAt: { lt: now } } })).count;
}
