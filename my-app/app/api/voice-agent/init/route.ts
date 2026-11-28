import { NextResponse } from "next/server";
import { authorized, callerStatus, openCall } from "@/lib/voice-agent/calls";
import { normalizePhone } from "@/lib/validation/phone";

export const runtime = "nodejs";

/**
 * ElevenLabs "conversation initiation client data" webhook, called when an inbound Twilio call
 * reaches the agent. Returns only the caller's registration status, never names or records.
 */
export async function POST(req: Request) {
  if (!process.env.ELEVENLABS_AGENT_SECRET) return new Response("Phone agent is not configured", { status: 503 });
  if (!authorized(req)) return new Response("Forbidden", { status: 403 });
  const text = await req.text();
  let fields: Record<string, unknown>;
  try {
    fields = text.trim().startsWith("{") ? JSON.parse(text) : Object.fromEntries(new URLSearchParams(text));
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  const str = (k: string) => (typeof fields[k] === "string" ? (fields[k] as string) : "");
  const phone = normalizePhone(str("caller_id"));
  const conversationId = str("conversation_id");
  if (phone && conversationId) await openCall(conversationId, phone, "inbound");
  return NextResponse.json({
    type: "conversation_initiation_client_data",
    dynamic_variables: { caller_status: await callerStatus(phone), call_reason: "inbound", call_token: "" },
  }, { headers: { "Cache-Control": "no-store" } });
}
