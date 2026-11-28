import type { LangGraphRunnableConfig } from "@langchain/langgraph";
import type { AgentDeps } from "@/lib/agent/deps";
import { lastHumanInput } from "@/lib/agent/messages";
import type { Intent } from "@/lib/agent/schemas";
import type { AgentStateT, AgentUpdate } from "@/lib/agent/state";

/** Used only if the LLM classifier is unavailable. */
export function heuristicIntent(text: string): Intent {
  const t = text.toLowerCase();
  if (/\b(add|prescription|prescribed)\b|\d+\s*(mg|mcg|ml)\b|\b(tab|tablet|cap|capsule|syrup)\b|पर्चा|दवा जोड़/.test(t)) {
    return "ADD_PRESCRIPTION";
  }
  if (/\?|\b(can|should|is it|safe|eat|drink|take|with)\b|क्या|सकते|सकती/.test(t)) return "ASK_QUESTION";
  return "SMALL_TALK";
}

export function routerNode(deps: AgentDeps) {
  return async (state: AgentStateT, config: LangGraphRunnableConfig): Promise<AgentUpdate> => {
    const input = lastHumanInput(state.messages);
    if (!input || !state.profileContext) return { intent: "SMALL_TALK", pendingFacts: [] };
    // A photo is always a prescription upload; no need to ask the model.
    if (input.imageDataUrl) return { intent: "ADD_PRESCRIPTION", pendingFacts: [] };
    try {
      const { intent, facts } = await deps.llm.classifyIntent(
        { messages: state.messages, profile: state.profileContext },
        config,
      );
      return { intent, pendingFacts: facts };
    } catch (err) {
      console.warn("[agent] router LLM failed, using heuristic", err);
      return { intent: heuristicIntent(input.text), pendingFacts: [] };
    }
  };
}
