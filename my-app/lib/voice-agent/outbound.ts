import "server-only";
import { ApiError } from "@/lib/errors";
import { client } from "@/lib/voice/elevenlabs";
import { callerStatus, openCall, type CallReason } from "@/lib/voice-agent/calls";

export function outboundConfigured(): boolean {
  return !!(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_AGENT_ID &&
    process.env.ELEVENLABS_AGENT_PHONE_NUMBER_ID && process.env.ELEVENLABS_AGENT_SECRET);
}

/**
 * Has the ElevenLabs agent ring `phone` (E.164) from the imported Twilio number.
 * The agent learns only the reason for the call; records still need the profile PIN.
 */
export async function placeAgentCall(phone: string, reason: Exclude<CallReason, "inbound">) {
  if (!outboundConfigured()) throw new ApiError(503, "CALLS_DISABLED", "Phone calls are not set up.");
  let res;
  try {
    res = await client().conversationalAi.twilio.outboundCall({
      agentId: process.env.ELEVENLABS_AGENT_ID!,
      agentPhoneNumberId: process.env.ELEVENLABS_AGENT_PHONE_NUMBER_ID!,
      toNumber: phone,
      conversationInitiationClientData: {
        dynamicVariables: { caller_status: await callerStatus(phone), call_reason: reason },
      },
    }, { timeoutInSeconds: 20, maxRetries: 0 });
  } catch (err) {
    console.error("[voice-agent] outbound call failed", err);
    throw new ApiError(502, "UPSTREAM_ERROR", "The call could not be started. Please try again.");
  }
  if (!res.success || !res.conversationId) {
    console.error("[voice-agent] outbound call rejected", res.message);
    throw new ApiError(502, "UPSTREAM_ERROR", "The call could not be started. Please try again.");
  }
  await openCall(res.conversationId, phone, "outbound");
  return { conversationId: res.conversationId, callSid: res.callSid ?? null };
}
