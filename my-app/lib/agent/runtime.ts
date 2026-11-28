import "server-only";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { buildAgentGraph, type AgentGraph } from "@/lib/agent/graph";
import { createOpenAILLM } from "@/lib/agent/llm";
import { prismaAgentStore } from "@/lib/agent/store";
import { getPgPool } from "@/lib/pg-pool";
import { createOpenFdaClient } from "@/lib/safety/openfda";

/**
 * Checkpoints live in their own "langgraph" schema in the same database,
 * so Prisma (which owns "public") never sees them as drift.
 */
export const CHECKPOINT_SCHEMA = "langgraph";

const globalForAgent = globalThis as unknown as {
  agentSaver?: Promise<PostgresSaver>;
  agentGraph?: Promise<AgentGraph>;
};

export function getCheckpointer(): Promise<PostgresSaver> {
  globalForAgent.agentSaver ??= (async () => {
    // Shares the app's pg pool with Prisma. Never call saver.end(): it would close that pool.
    const saver = new PostgresSaver(getPgPool(), undefined, { schema: CHECKPOINT_SCHEMA });
    await saver.setup(); // idempotent: creates schema + tables on first run
    return saver;
  })().catch((err: unknown) => {
    globalForAgent.agentSaver = undefined; // allow a retry on the next request
    throw err;
  });
  return globalForAgent.agentSaver;
}

export function getAgent(): Promise<AgentGraph> {
  globalForAgent.agentGraph ??= getCheckpointer()
    .then((saver) =>
      buildAgentGraph(
        { llm: createOpenAILLM(), store: prismaAgentStore, drugInfo: createOpenFdaClient(), now: () => new Date() },
        saver,
      ),
    )
    .catch((err: unknown) => {
      globalForAgent.agentGraph = undefined;
      throw err;
    });
  return globalForAgent.agentGraph;
}

/** Remove a thread's checkpoints (used when a profile or chat thread is deleted). */
export async function deleteThreadCheckpoints(threadIds: string[]): Promise<void> {
  if (threadIds.length === 0) return;
  const saver = await getCheckpointer();
  await Promise.all(threadIds.map((id) => saver.deleteThread(id)));
}
