import { AIMessage } from "@langchain/core/messages";
import type { LangGraphRunnableConfig } from "@langchain/langgraph";
import type { AgentDeps } from "@/lib/agent/deps";
import type { AgentStateT, AgentUpdate } from "@/lib/agent/state";
import { friendly } from "@/lib/agent/summary";
import { lastHumanInput } from "@/lib/agent/messages";
import { conditionsFor, findKnownFoods, isFoodQuestion, judgeFoods } from "@/lib/ivr/food";

/**
 * Explains things in simple words using the profile context and any safety flags.
 * Its tokens are streamed to the client (see lib/agent/run.ts); the guardrail node after it
 * produces the authoritative final text.
 */
/** Same fixed food rules as the phone agent, so "Can I eat apple?" gets a concrete answer. */
function foodVerdict(question: string, profile: { conditions: string[]; allergies: string[] }): string | null {
  if (!question || !isFoodQuestion(question)) return null;
  const foods = findKnownFoods(question);
  return judgeFoods(foods, conditionsFor(question, profile.conditions), profile.allergies);
}

export function answerNode(deps: AgentDeps) {
  return async (state: AgentStateT, config: LangGraphRunnableConfig): Promise<AgentUpdate> => {
    const profile = state.profileContext;
    if (!profile) return {};
    try {
      const text = await deps.llm.answer(
        {
          messages: state.messages,
          profile,
          inputMode: state.inputMode,
          safetyFlags: state.safetyFlags,
          drugNotes: state.drugNotes,
          savedMemory: state.savedMemory,
          foodNotes: foodVerdict(lastHumanInput(state.messages)?.text ?? "", profile),
        },
        config,
      );
      return { finalAnswer: text, messages: [new AIMessage(text)] };
    } catch (err) {
      console.error("[agent] answer failed", err);
      const text = friendly("llmDown", profile.language);
      return { finalAnswer: text, messages: [new AIMessage(text)] };
    }
  };
}
