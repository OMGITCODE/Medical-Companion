import { AIMessage } from "@langchain/core/messages";
import type { LangGraphRunnableConfig } from "@langchain/langgraph";
import type { AgentDeps } from "@/lib/agent/deps";
import type { AgentStateT, AgentUpdate } from "@/lib/agent/state";
import { composeFinal, findViolations, safeFallback, type Violation } from "@/lib/safety/guardrail";

const PROBLEM_TEXT: Record<Violation["kind"], string> = {
  DOSE_CHANGE: "It tells the person to start, stop, skip or change a medicine or dose. Remove that; say only a doctor or pharmacist can decide.",
  DIAGNOSIS: "It diagnoses a condition. Remove the diagnosis; suggest seeing a doctor instead.",
  DOWNGRADE: "It reassures that something is safe even though safety checks raised a warning. Do not say it is safe or fine.",
};

/**
 * Runs on every answer. Rule-breaking text is rewritten once by the LLM and re-checked;
 * if it still breaks a rule (or the rewrite fails) a fixed safe reply is used.
 * Then every WARN / ASK_DOCTOR flag and the doctor/pharmacist line are guaranteed in the text.
 * The last AI message is replaced in place (same id) so history shows the guarded text.
 */
export function guardrailNode(deps: AgentDeps) {
  return async (state: AgentStateT, config: LangGraphRunnableConfig): Promise<AgentUpdate> => {
    const profile = state.profileContext;
    const draft = state.finalAnswer;
    if (!profile || !draft) return {};
    const lang = profile.language;
    const flags = state.safetyFlags;

    let text = draft;
    const violations = findViolations(text, flags, profile.conditions);
    if (violations.length > 0) {
      console.warn("[guardrail] rewriting answer:", violations.map((v) => `${v.kind}: "${v.match}"`).join("; "));
      try {
        const problems = [...new Set(violations.map((v) => PROBLEM_TEXT[v.kind]))];
        const rewritten = await deps.llm.rewriteAnswer(
          { answer: text, problems, profile, inputMode: state.inputMode },
          config,
        );
        text = findViolations(rewritten, flags, profile.conditions).length === 0 ? rewritten : safeFallback(lang);
      } catch (err) {
        console.error("[guardrail] rewrite failed", err);
        text = safeFallback(lang);
      }
    }

    const final = composeFinal(text, flags, lang, state.inputMode);
    if (final === draft) return {};

    const lastAi = [...state.messages].reverse().find((m) => AIMessage.isInstance(m));
    return {
      finalAnswer: final,
      messages: [new AIMessage({ content: final, ...(lastAi?.id ? { id: lastAi.id } : {}) })],
    };
  };
}
