import { AIMessage } from "@langchain/core/messages";
import type { AgentDeps } from "@/lib/agent/deps";
import type { AgentStateT, AgentUpdate } from "@/lib/agent/state";
import { friendly } from "@/lib/agent/summary";

/**
 * First node of every new turn. Loads fresh profile data and resets per-turn fields
 * (the thread's state persists in the checkpointer between turns).
 */
export function loadProfileNode(deps: AgentDeps) {
  return async (state: AgentStateT): Promise<AgentUpdate> => {
    const reset: AgentUpdate = {
      intent: null,
      finalAnswer: null,
      safetyFlags: [],
      drugNotes: [],
      pendingFacts: [],
      savedMemory: { readings: [], notes: [] },
      extractedMeds: [],
      askAttempts: 0,
      confirmed: false,
      confirmedMeds: [],
      schedule: [],
      precautions: [],
    };
    const profileContext = await deps.store.loadProfileContext(state.profileId);
    if (!profileContext) {
      const text = friendly("profileMissing", "en");
      return { ...reset, profileContext: null, finalAnswer: text, messages: [new AIMessage(text)] };
    }
    return { ...reset, profileContext };
  };
}
