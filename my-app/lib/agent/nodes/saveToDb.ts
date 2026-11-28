import { AIMessage } from "@langchain/core/messages";
import type { AgentDeps } from "@/lib/agent/deps";
import type { AgentStateT, AgentUpdate } from "@/lib/agent/state";
import { friendly, scheduleSummary } from "@/lib/agent/summary";

/** Persists Medication + Precaution rows and the next 7 days of DoseEvents in one transaction. */
export function saveToDbNode(deps: AgentDeps) {
  return async (state: AgentStateT): Promise<AgentUpdate> => {
    const profile = state.profileContext;
    if (!profile || !state.confirmed || state.confirmedMeds.length === 0) return {};
    try {
      await deps.store.saveIntake({
        profile,
        meds: state.confirmedMeds,
        schedule: state.schedule,
        precautions: state.precautions,
        now: deps.now(),
      });
    } catch (err) {
      console.error("[agent] saveToDb failed", err);
      const text = friendly("saveFailed", profile.language);
      return { finalAnswer: text, messages: [new AIMessage(text)] };
    }
    const text = scheduleSummary(profile.name, state.schedule, state.precautions, profile.language, state.inputMode);
    return { finalAnswer: text, extractedMeds: [], messages: [new AIMessage(text)] };
  };
}
