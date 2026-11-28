import { AIMessageChunk } from "@langchain/core/messages";
import { Command } from "@langchain/langgraph";
import type { AgentGraph } from "@/lib/agent/graph";
import { humanMessage } from "@/lib/agent/messages";
import type { AgentInterrupt, Intent, SafetyFlag } from "@/lib/agent/schemas";
import type { AgentStateT, AgentUpdate, InputMode, SavedMemory } from "@/lib/agent/state";

export type AgentEvent =
  | { type: "thread"; threadId: string }
  | { type: "token"; text: string }
  | { type: "interrupt"; interrupt: AgentInterrupt }
  | {
      type: "final";
      text: string;
      intent: Intent | null;
      safetyFlags: SafetyFlag[];
      /** What this turn saved to long-term memory (readings and notes, human-readable). */
      savedMemory: SavedMemory;
    }
  | { type: "error"; code: "AGENT_ERROR"; message: string };

export type AgentRunInput =
  | { kind: "message"; profileId: string; text: string; imageDataUrl: string | null; inputMode: InputMode }
  | { kind: "answer"; text: string; inputMode: InputMode } // reply to a missing-info question
  | { kind: "confirm"; decision: unknown }; // caregiver tap on the confirmation card

function threadConfig(threadId: string) {
  return { configurable: { thread_id: threadId } };
}

/** The interrupt the thread is currently paused on, if any. */
export async function getPendingInterrupt(graph: AgentGraph, threadId: string): Promise<AgentInterrupt | null> {
  const snap = await graph.getState(threadConfig(threadId));
  for (const task of snap.tasks) {
    for (const intr of task.interrupts) {
      if (intr.value && typeof intr.value === "object" && "kind" in intr.value) {
        return intr.value as AgentInterrupt;
      }
    }
  }
  return null;
}

export async function getThreadValues(graph: AgentGraph, threadId: string): Promise<AgentStateT | null> {
  const snap = await graph.getState(threadConfig(threadId));
  return snap.values && typeof snap.values === "object" && "messages" in snap.values
    ? (snap.values as AgentStateT)
    : null;
}

function toGraphInput(input: AgentRunInput) {
  switch (input.kind) {
    case "message":
      return {
        messages: [humanMessage(input.text, input.imageDataUrl)],
        profileId: input.profileId,
        inputMode: input.inputMode,
      };
    case "answer":
      return new Command<string, AgentUpdate, never>({ resume: input.text, update: { inputMode: input.inputMode } });
    case "confirm":
      return new Command<unknown, AgentUpdate, never>({ resume: input.decision });
  }
}

/**
 * Runs one turn and yields client events. Only tokens produced by the `answer` node's
 * LLM call are streamed (router / extraction JSON is never shown). The `final` event
 * always carries the authoritative full text: clients replace the streamed text with it,
 * because the guardrail node (phase 3) may rewrite the answer.
 */
export async function* runAgentTurn(
  graph: AgentGraph,
  threadId: string,
  input: AgentRunInput,
  signal?: AbortSignal,
): AsyncGenerator<AgentEvent> {
  const stream = await graph.stream(toGraphInput(input), {
    ...threadConfig(threadId),
    streamMode: "messages",
    recursionLimit: 60,
    signal,
  });
  for await (const [chunk, meta] of stream) {
    const tags: unknown = meta?.tags;
    const structured = Array.isArray(tags) && tags.includes("structured");
    if (meta?.langgraph_node === "answer" && !structured && AIMessageChunk.isInstance(chunk)) {
      const text = typeof chunk.content === "string" ? chunk.content : "";
      if (text) yield { type: "token", text };
    }
  }

  const pending = await getPendingInterrupt(graph, threadId);
  if (pending) {
    yield { type: "interrupt", interrupt: pending };
    return;
  }
  const values = await getThreadValues(graph, threadId);
  yield {
    type: "final",
    text: values?.finalAnswer ?? "",
    intent: values?.intent ?? null,
    safetyFlags: values?.safetyFlags ?? [],
    savedMemory: values?.savedMemory ?? { readings: [], notes: [] },
  };
}
