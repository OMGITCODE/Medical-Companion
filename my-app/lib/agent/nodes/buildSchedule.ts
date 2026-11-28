import type { LangGraphRunnableConfig } from "@langchain/langgraph";
import type { AgentDeps } from "@/lib/agent/deps";
import { toSafetyProfile } from "@/lib/agent/nodes/safetyCheck";
import type { PrecautionDraft } from "@/lib/agent/schemas";
import type { AgentStateT, AgentUpdate } from "@/lib/agent/state";
import { fallbackPrecautions } from "@/lib/agent/summary";
import { findViolations } from "@/lib/safety/guardrail";
import { checkNewMedications } from "@/lib/safety/rules";
import { buildSchedule } from "@/lib/schedule/buildSchedule";

/**
 * Deterministic schedule (no LLM), deterministic safety check of the new medicines
 * (duplicates, allergies, NSAID cautions), then the LLM writes plain-language precautions.
 */
export function buildScheduleNode(deps: AgentDeps) {
  return async (state: AgentStateT, config: LangGraphRunnableConfig): Promise<AgentUpdate> => {
    const profile = state.profileContext;
    if (!profile) return {};
    const schedule = buildSchedule(state.confirmedMeds);

    // Rule flags become the first precautions, so they are saved and shown in the summary.
    const safetyFlags = checkNewMedications(state.confirmedMeds, toSafetyProfile(profile));
    const ruleNotes: PrecautionDraft[] = safetyFlags
      .filter((f) => f.severity !== "INFO")
      .map((f) => ({ medicineName: null, text: f.message, severity: f.severity }));

    let llmNotes: PrecautionDraft[];
    try {
      llmNotes = await deps.llm.writePrecautions({ profile, schedule }, config);
    } catch (err) {
      console.warn("[agent] precautions LLM failed, using fallback", err);
      llmNotes = fallbackPrecautions(schedule, profile.language);
    }
    // LLM precautions go through the same guardrail checks; rule-breaking ones are dropped.
    const safeLlmNotes = llmNotes.filter((p) => findViolations(p.text, [], profile.conditions).length === 0);

    return { schedule, safetyFlags, precautions: [...ruleNotes, ...safeLlmNotes] };
  };
}
