import { agentResponse } from "@/lib/agent/respond";
import { getPendingInterrupt, runAgentTurn } from "@/lib/agent/run";
import { getAgent } from "@/lib/agent/runtime";
import { ApiError, parseJson, requireUserId, route } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { getOwnedProfile } from "@/lib/services/profiles";
import { createThread, getThread, touchThread } from "@/lib/services/threads";
import { chatRequestSchema } from "@/lib/validation/chat";

export const runtime = "nodejs";
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

/**
 * One chat turn. If the thread is waiting for a missing-info answer, the message is that
 * answer. If it is waiting for the caregiver's confirmation, chat is refused (409): approval
 * must come from a tap on the confirmation card (POST …/chat/resume), never from text or voice.
 */
export const POST = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  const { id } = await params;
  const profile = await getOwnedProfile(userId, id);
  rateLimit(`chat:${userId}`, 20, 60_000);
  const body = await parseJson(req, chatRequestSchema);

  const thread = body.threadId
    ? await getThread(profile.id, body.threadId)
    : await createThread(profile.id, body.message, body.image !== undefined);
  const threadId = thread.langgraphThreadId;
  if (body.threadId) await touchThread(thread.id);
  const graph = await getAgent();

  const pending = body.threadId ? await getPendingInterrupt(graph, threadId) : null;
  if (pending?.kind === "confirm_meds") {
    throw new ApiError(
      409,
      "CONFIRMATION_PENDING",
      "Please approve or cancel the medicines on screen first.",
      { threadId, interrupt: pending },
    );
  }
  if (pending?.kind === "missing_info" && body.image) {
    throw new ApiError(400, "BAD_REQUEST", "Please answer the question first, then send the photo.");
  }

  const events =
    pending?.kind === "missing_info"
      ? runAgentTurn(graph, threadId, { kind: "answer", text: body.message, inputMode: body.inputMode }, req.signal)
      : runAgentTurn(
          graph,
          threadId,
          {
            kind: "message",
            profileId: profile.id,
            text: body.message,
            imageDataUrl: body.image ?? null,
            inputMode: body.inputMode,
          },
          req.signal,
        );
  return agentResponse(threadId, events, body.stream);
});
