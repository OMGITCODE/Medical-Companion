import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { answerQuestion, normalize } from "@/lib/ivr/answers";
import { pinFormat, verifyPin, version } from "@/lib/ivr/credentials";
import { loadRecord } from "@/lib/ivr/records";
import { authorized, markVerified, resolveCall } from "@/lib/voice-agent/calls";

export const runtime = "nodejs";

/**
 * ElevenLabs server tools. The agent reads `result` aloud. conversation_id and caller_id must be
 * bound to {{system__conversation_id}} / {{system__caller_id}} in the tool config, not LLM-filled.
 * Answers come from fixed rules and database lookups (lib/ivr/answers), never from the agent's LLM.
 */
type Ctx = { params: Promise<{ tool: string }> };
type Body = Partial<Record<"conversation_id" | "caller_id" | "pin" | "pin_confirm" | "profile_name" | "name" | "question", unknown>>;

const unavailable = "I could not open this profile. The caller can check the name and telephone PIN in profile settings, or try the PIN again.";
const reply = (result: string, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ result, ...extra }, { headers: { "Cache-Control": "no-store" } });
const digits = (v: unknown) => (typeof v === "string" ? v.replace(/\D/g, "") : "");
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const cleanName = (v: unknown) => text(v, 80).replace(/^(?:my name is|this is|i am|i'm)\s+/i, "").replace(/[.!?]+$/, "").trim();
const validName = (s: string) => /^[\p{L}\p{M}][\p{L}\p{M} .'’-]{0,79}$/u.test(s);

export async function POST(req: Request, { params }: Ctx) {
  if (!process.env.ELEVENLABS_AGENT_SECRET) return new Response("Phone agent is not configured", { status: 503 });
  if (!authorized(req)) return new Response("Forbidden", { status: 403 });
  let body: Body;
  try {
    body = await req.json();
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  const { tool } = await params;
  try {
    const call = await resolveCall(text(body.conversation_id, 200), text(body.caller_id, 40));
    if (!call) return reply("This call has no usable caller ID or has expired. Ask the caller to call again from their registered number.");
    const { phone, conversationId } = call;

    switch (tool) {
      case "verify_pin": {
        const profiles = await db.profile.findMany({ where: { owner: { phone } }, select: { id: true, name: true } });
        if (!profiles.length) return reply("No profile is registered on this number yet. Offer to register the caller.", { verified: false });
        let profileId = profiles[0].id;
        if (profiles.length > 1) {
          const name = normalize(cleanName(body.profile_name));
          const matches = profiles.filter(p => normalize(p.name) === name);
          if (!name || matches.length !== 1)
            return reply("Several people share this number. Ask for the full profile name exactly as saved in the app.", { verified: false });
          profileId = matches[0].id;
        }
        const verified = await verifyPin(phone, profileId, digits(body.pin));
        if (!verified) return reply(unavailable, { verified: false });
        await markVerified(conversationId, profileId, verified);
        return reply("PIN verified. Ask what they would like to know about their medicines, allergies, conditions or food guidance.", { verified: true });
      }

      case "register": {
        const name = cleanName(body.name);
        const pin = digits(body.pin);
        if (!validName(name)) return reply("Ask for just the caller's full name.", { registered: false });
        if (!pinFormat.test(pin)) return reply("The PIN must be exactly six digits. Ask for a new six digit PIN.", { registered: false });
        if (pin !== digits(body.pin_confirm)) return reply("The two PIN entries did not match. Ask for the new PIN again, twice.", { registered: false });
        const hash = await bcrypt.hash(pin, 12);
        try {
          // A single nested create is atomic. Never attach a new enrollment to an existing number.
          const user = await db.user.create({
            data: { phone, name, profiles: { create: { name, ivrCredential: { create: { hash } } } } },
            select: { profiles: { select: { id: true } } },
          });
          await markVerified(conversationId, user.profiles[0].id, version(hash));
          return reply("The profile is registered and verified. Ask what they would like to know.", { registered: true });
        } catch (err) {
          if (err && typeof err === "object" && "code" in err && err.code === "P2002")
            return reply("This number is already registered. Ask for the profile PIN instead.", { registered: false });
          throw err;
        }
      }

      case "ask": {
        const question = text(body.question, 500);
        if (!question) return reply("Ask the caller what they would like to know.");
        if (!call.profileId || !call.version) return reply("The caller is not verified yet. Ask for their six digit profile PIN first.");
        const record = await loadRecord(call.profileId, phone);
        if (!record?.ivrCredential || version(record.ivrCredential.hash) !== call.version) return reply(unavailable);
        return reply(answerQuestion(question, record, await db.diseaseGuide.findMany()));
      }

      default:
        return new Response("Unknown tool", { status: 404 });
    }
  } catch (err) {
    console.error("[voice-agent] tool failed", tool, err);
    return reply("The records service is temporarily unavailable. Apologise and suggest calling again later.");
  }
}
