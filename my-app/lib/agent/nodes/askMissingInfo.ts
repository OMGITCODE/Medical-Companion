import { AIMessage, HumanMessage } from "@langchain/core/messages";
import { interrupt, type LangGraphRunnableConfig } from "@langchain/langgraph";
import type { AgentDeps } from "@/lib/agent/deps";
import { applyAnswer, nextMissing, questionFor, saysDontKnow } from "@/lib/agent/intake";
import type { ExtractedMed, MissingInfoInterrupt } from "@/lib/agent/schemas";
import type { AgentStateT, AgentUpdate } from "@/lib/agent/state";
import { friendly } from "@/lib/agent/summary";

const MAX_ATTEMPTS = 2;
const CANCEL_RE = /^\s*(cancel|stop|never ?mind|forget it|रहने दो|रद्द)\b/i;

/**
 * Asks ONE short question for the first missing field, pauses the graph with interrupt(),
 * and applies the answer when resumed. The edge loops back here until nothing is missing.
 *
 * The question is deterministic, so when LangGraph re-runs this node on resume it
 * produces the identical question (no duplicate LLM calls).
 */
export function askMissingInfoNode(deps: AgentDeps) {
  return async (state: AgentStateT, config: LangGraphRunnableConfig): Promise<AgentUpdate> => {
    const profile = state.profileContext;
    const next = nextMissing(state.extractedMeds);
    if (!profile || !next) return {};
    const lang = profile.language;

    const med = state.extractedMeds[next.index];
    const question = questionFor(med, next.field, lang, state.askAttempts > 0);
    const payload: MissingInfoInterrupt = { kind: "missing_info", question, medicineName: med.name, field: next.field };
    const raw: unknown = interrupt(payload);
    const answer = typeof raw === "string" ? raw.trim() : "";
    const turn = [new AIMessage(question), new HumanMessage(answer)];

    if (CANCEL_RE.test(answer)) {
      const text = friendly("cancelled", lang);
      return { extractedMeds: [], finalAnswer: text, messages: [...turn, new AIMessage(text)] };
    }

    const replace = (m: ExtractedMed): ExtractedMed[] =>
      state.extractedMeds.map((x, i) => (i === next.index ? m : x));
    const skip = (): AgentUpdate => ({
      extractedMeds: replace({ ...med, skipped: [...med.skipped, next.field] }),
      askAttempts: 0,
      messages: turn,
    });

    if (saysDontKnow(answer)) return skip();

    let updated = applyAnswer(med, next.field, answer);
    if (!updated && answer) {
      // Free-form or Hindi answer: let the LLM normalise it, then parse deterministically again.
      try {
        const norm = await deps.llm.normalizeFieldAnswer(
          { field: next.field, question, answer, medicineName: med.name },
          config,
        );
        if (norm.userDoesNotKnow) return skip();
        if (norm.value) updated = applyAnswer(med, next.field, norm.value);
      } catch (err) {
        console.warn("[agent] answer normalisation failed", err);
      }
    }

    if (updated) return { extractedMeds: replace(updated), askAttempts: 0, messages: turn };
    // Not understood: ask again once, then leave it for the caregiver to fill in on the card.
    if (state.askAttempts + 1 >= MAX_ATTEMPTS) return skip();
    return { askAttempts: state.askAttempts + 1, messages: turn };
  };
}
