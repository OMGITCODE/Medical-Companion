import { agentResponse } from "@/lib/agent/respond";
import { getPendingInterrupt, runAgentTurn } from "@/lib/agent/run";
import { getAgent } from "@/lib/agent/runtime";
import { ApiError, parseJson, requireUserId, route } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { getOwnedProfile } from "@/lib/services/profiles";
import { getThread } from "@/lib/services/threads";
import { resumeRequestSchema } from "@/lib/validation/chat";

export const runtime = "nodejs";
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

/** Caregiver's Approve (with possibly edited medicines) or Cancel tap on the confirmation card. */
export const POST = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  const { id } = await params;
  const profile = await getOwnedProfile(userId, id);
  rateLimit(`chat:${userId}`, 20, 60_000);
  const body = await parseJson(req, resumeRequestSchema);

  const thread = await getThread(profile.id, body.threadId);
  const graph = await getAgent();
  const pending = await getPendingInterrupt(graph, thread.langgraphThreadId);
  if (pending?.kind !== "confirm_meds") {
    throw new ApiError(409, "NO_PENDING_CONFIRMATION", "There is nothing waiting for approval in this conversation.");
  }

  const events = runAgentTurn(graph, thread.langgraphThreadId, { kind: "confirm", decision: body.decision }, req.signal);
  return agentResponse(thread.langgraphThreadId, events, body.stream);
});
