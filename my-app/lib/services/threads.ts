import { db } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import type { ChatThread } from "@/lib/generated/prisma/client";

export async function getThread(profileId: string, threadId: string): Promise<ChatThread> {
  const thread = await db.chatThread.findFirst({ where: { profileId, langgraphThreadId: threadId } });
  if (!thread) throw new ApiError(404, "NOT_FOUND", "Conversation not found.");
  return thread;
}

export async function createThread(profileId: string, firstMessage: string, hasImage: boolean): Promise<ChatThread> {
  const base = firstMessage.trim().replace(/\s+/g, " ");
  const title = base ? (base.length > 60 ? `${base.slice(0, 57)}…` : base) : hasImage ? "Prescription photo" : "New chat";
  return db.chatThread.create({
    data: { profileId, langgraphThreadId: crypto.randomUUID(), title },
  });
}

/** Marks a conversation as just used, so other devices open it next. */
export async function touchThread(id: string): Promise<void> {
  await db.chatThread.update({ where: { id }, data: { lastActiveAt: new Date() } });
}

/** Most recently used first. */
export async function listThreads(profileId: string) {
  const rows = await db.chatThread.findMany({
    where: { profileId },
    orderBy: { lastActiveAt: "desc" },
    take: 50,
  });
  return rows.map((t) => ({ threadId: t.langgraphThreadId, title: t.title, createdAt: t.createdAt, lastActiveAt: t.lastActiveAt }));
}
