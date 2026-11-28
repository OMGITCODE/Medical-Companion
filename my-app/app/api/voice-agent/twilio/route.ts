import { client } from "@/lib/voice/elevenlabs";
import { normalizePhone } from "@/lib/validation/phone";
import { end, validSignature } from "@/lib/ivr/transport";
import { callerStatus } from "@/lib/voice-agent/calls";
import { sealPhone } from "@/lib/voice-agent/token";

export const runtime = "nodejs";

const reasons = new Set(["checkin", "missed_dose"]);

/**
 * Twilio voice webhook for "register call" mode (ELEVENLABS_PHONE_PROVIDER="twilio_register").
 * Twilio requests it when a call this app placed is answered, or when someone calls the number.
 * ElevenLabs returns TwiML that connects the call to the agent; no number import is needed,
 * so this works with a Twilio trial number.
 */
export async function POST(req: Request) {
  const base = process.env.APP_BASE_URL;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const agentId = process.env.ELEVENLABS_AGENT_ID;
  if (!base || !token || !agentId || !process.env.TWILIO_ACCOUNT_SID || !process.env.AUTH_SECRET)
    return new Response("Phone agent is not configured", { status: 503 });
  const url = new URL(req.url);
  const fields = new URLSearchParams(await req.text());
  const signed = base.replace(/\/$/, "") + "/api/voice-agent/twilio" + url.search;
  if (!validSignature(signed, fields, req.headers.get("x-twilio-signature") ?? "", token) ||
      fields.get("AccountSid") !== process.env.TWILIO_ACCOUNT_SID)
    return new Response("Forbidden", { status: 403 });

  const inbound = fields.get("Direction") === "inbound";
  const from = fields.get("From") ?? "";
  const to = fields.get("To") ?? "";
  const phone = normalizePhone(inbound ? from : to);
  if (!phone) return end("Please call from your registered mobile number with caller ID enabled.");
  const reason = url.searchParams.get("reason") ?? "";
  try {
    const twiml = await client().conversationalAi.twilio.registerCall({
      agentId, fromNumber: from, toNumber: to, direction: inbound ? "inbound" : "outbound",
      conversationInitiationClientData: { dynamicVariables: {
        caller_status: await callerStatus(phone),
        call_reason: inbound ? "inbound" : reasons.has(reason) ? reason : "checkin",
        call_token: await sealPhone(phone),
      } },
    }, { timeoutInSeconds: 10, maxRetries: 1 });
    return new Response(twiml, { headers: { "Content-Type": "text/xml; charset=utf-8", "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[voice-agent] register call failed", err);
    return end("The phone assistant is unavailable right now. Please try again later.");
  }
}
