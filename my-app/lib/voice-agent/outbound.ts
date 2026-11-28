import "server-only";
import { ApiError } from "@/lib/errors";
import { client } from "@/lib/voice/elevenlabs";
import { callerStatus, openCall, type CallReason } from "@/lib/voice-agent/calls";
import { sealPhone } from "@/lib/voice-agent/token";

/**
 * ELEVENLABS_PHONE_PROVIDER:
 *  - "twilio_register": this app places the call with Twilio and connects it to the agent
 *    (works with a Twilio trial number; needs TWILIO_*, IVR_PHONE_NUMBER, APP_BASE_URL);
 *  - "twilio" (default): number imported into ElevenLabs natively;
 *  - "sip_trunk": number imported into ElevenLabs via SIP trunk (e.g. Vobiz).
 */
const provider = () => process.env.ELEVENLABS_PHONE_PROVIDER ?? "twilio";

/** Names (never values) of settings the current phone provider still needs. Empty = ready. */
export function missingCallSettings(): string[] {
  const needed = ["ELEVENLABS_API_KEY", "ELEVENLABS_AGENT_ID", "ELEVENLABS_AGENT_SECRET", ...(provider() === "twilio_register"
    ? ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "IVR_PHONE_NUMBER", "APP_BASE_URL", "AUTH_SECRET"]
    : ["ELEVENLABS_AGENT_PHONE_NUMBER_ID"])];
  return needed.filter(k => !process.env[k]);
}

export function outboundConfigured(): boolean {
  return missingCallSettings().length === 0;
}

const failed = () => new ApiError(502, "UPSTREAM_ERROR", "The call could not be started. Please try again.");

/** Twilio dials the user; when they answer, Twilio requests /api/voice-agent/twilio, which hands the call to the agent. */
async function placeViaTwilio(phone: string, reason: string) {
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const url = process.env.APP_BASE_URL!.replace(/\/$/, "") + "/api/voice-agent/twilio?reason=" + encodeURIComponent(reason);
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Calls.json`, {
    method: "POST",
    headers: { Authorization: "Basic " + Buffer.from(sid + ":" + process.env.TWILIO_AUTH_TOKEN).toString("base64") },
    body: new URLSearchParams({ To: phone, From: process.env.IVR_PHONE_NUMBER!, Url: url, Method: "POST" }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    console.error("[voice-agent] Twilio call failed", res.status, (await res.text()).slice(0, 500));
    throw failed();
  }
  const body = (await res.json()) as { sid?: string };
  return { callSid: body.sid ?? null };
}

/**
 * Has the agent ring `phone` (E.164). The agent learns only the reason for the call;
 * records still need the profile PIN.
 */
export async function placeAgentCall(phone: string, reason: Exclude<CallReason, "inbound">) {
  if (!outboundConfigured()) throw new ApiError(503, "CALLS_DISABLED", "Phone calls are not set up.");
  if (provider() === "twilio_register") {
    try {
      return await placeViaTwilio(phone, reason);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      console.error("[voice-agent] Twilio call failed", err);
      throw failed();
    }
  }
  const request = {
    agentId: process.env.ELEVENLABS_AGENT_ID!,
    agentPhoneNumberId: process.env.ELEVENLABS_AGENT_PHONE_NUMBER_ID!,
    toNumber: phone,
    conversationInitiationClientData: {
      dynamicVariables: { caller_status: await callerStatus(phone), call_reason: reason, call_token: await sealPhone(phone) },
    },
  };
  const options = { timeoutInSeconds: 20, maxRetries: 0 };
  let res;
  try {
    const calls = client().conversationalAi;
    res = provider() === "sip_trunk"
      ? await calls.sipTrunk.outboundCall(request, options)
      : await calls.twilio.outboundCall(request, options);
  } catch (err) {
    console.error("[voice-agent] outbound call failed", err);
    throw failed();
  }
  if (!res.success || !res.conversationId) {
    console.error("[voice-agent] outbound call rejected", res.message);
    throw failed();
  }
  await openCall(res.conversationId, phone, "outbound");
  return { conversationId: res.conversationId };
}
