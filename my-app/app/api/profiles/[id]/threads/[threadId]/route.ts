import { NextResponse } from "next/server";
import { AIMessage, HumanMessage } from "@langchain/core/messages";
import { hasImage, messageText } from "@/lib/agent/messages";
import { getPendingInterrupt, getThreadValues } from "@/lib/agent/run";
import { deleteThreadCheckpoints, getAgent } from "@/lib/agent/runtime";
import { db } from "@/lib/db";
import { requireUserId, route } from "@/lib/http";
import { getOwnedProfile } from "@/lib/services/profiles";
import { getThread } from "@/lib/services/threads";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string; threadId: string }> };

/** Conversation history + any pending interrupt, so a client can restore the chat. */
export const GET = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  const { id, threadId } = await params;
  const profile = await getOwnedProfile(userId, id);
  const thread = await getThread(profile.id, threadId);
  const graph = await getAgent();
  const values = await getThreadValues(graph, thread.langgraphThreadId);
  const messages = (values?.messages ?? [])
    .filter((m) => HumanMessage.isInstance(m) || AIMessage.isInstance(m))
    .map((m) => ({
      id: m.id ?? null,
      role: HumanMessage.isInstance(m) ? ("user" as const) : ("assistant" as const),
      text: messageText(m),
      hasImage: hasImage(m),
    }));
  return NextResponse.json({
    threadId: thread.langgraphThreadId,
    title: thread.title,
    createdAt: thread.createdAt,
    messages,
    pendingInterrupt: await getPendingInterrupt(graph, thread.langgraphThreadId),
  });
});

export const DELETE = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  const { id, threadId } = await params;
  const profile = await getOwnedProfile(userId, id);
  const thread = await getThread(profile.id, threadId);
  await db.chatThread.delete({ where: { id: thread.id } });
  await deleteThreadCheckpoints([thread.langgraphThreadId]);
  return new NextResponse(null, { status: 204 });
});
