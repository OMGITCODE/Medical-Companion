import { AIMessage, HumanMessage } from "@langchain/core/messages";
import type { LangGraphRunnableConfig } from "@langchain/langgraph";
import type { AgentDeps } from "@/lib/agent/deps";
import { fillReminderDefaults, normalizeExtracted } from "@/lib/agent/intake";
import { lastHumanInput } from "@/lib/agent/messages";
import type { ExtractedMed } from "@/lib/agent/schemas";
import type { AgentStateT, AgentUpdate } from "@/lib/agent/state";
import { friendly } from "@/lib/agent/summary";

const MAX_MEDS = 20;

export function extractPrescriptionNode(deps: AgentDeps) {
  return async (state: AgentStateT, config: LangGraphRunnableConfig): Promise<AgentUpdate> => {
    const profile = state.profileContext;
    const input = lastHumanInput(state.messages);
    if (!profile || !input) return {};
    const lang = profile.language;

    // Replace the photo message with a text-only copy (same id) so the base64 image
    // isn't re-serialised into every later checkpoint of this thread.
    const stripImage: AgentUpdate["messages"] = input.imageDataUrl
      ? [new HumanMessage({ id: input.id, content: `${input.text || "Prescription"} [prescription photo]` })]
      : [];

    let meds: ExtractedMed[] = [];
    try {
      const out = await deps.llm.extractPrescription(
        { text: input.text, imageDataUrl: input.imageDataUrl, profile },
        config,
      );
      meds = out.medicines
        .map(normalizeExtracted)
        .filter((m): m is ExtractedMed => m !== null)
        // Typed reminder with a time: no follow-up questions, go straight to the confirmation card.
        .map((m) => (input.imageDataUrl ? m : fillReminderDefaults(m)))
        .slice(0, MAX_MEDS);
    } catch (err) {
      console.error("[agent] extraction failed", err);
      const text = friendly("llmDown", lang);
      return { finalAnswer: text, messages: [...(stripImage ?? []), new AIMessage(text)] };
    }

    if (meds.length === 0) {
      const text = friendly("noMeds", lang);
      return { extractedMeds: [], finalAnswer: text, messages: [...(stripImage ?? []), new AIMessage(text)] };
    }
    return { extractedMeds: meds, askAttempts: 0, messages: stripImage };
  };
}
