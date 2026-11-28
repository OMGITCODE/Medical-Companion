import { AIMessage } from "@langchain/core/messages";
import { interrupt } from "@langchain/langgraph";
import { missingFields } from "@/lib/agent/intake";
import { confirmationDecisionSchema, type ConfirmMedsInterrupt } from "@/lib/agent/schemas";
import type { AgentStateT, AgentUpdate } from "@/lib/agent/state";
import { friendly } from "@/lib/agent/summary";

/**
 * Human-in-the-loop: pauses with the extracted list. Resumed ONLY by
 * POST /api/profiles/[id]/chat/resume (a tap on Approve / Cancel in the UI), never by chat
 * or voice. The payload is validated again here as defence in depth.
 */
export function confirmWithCaregiverNode() {
  return async (state: AgentStateT): Promise<AgentUpdate> => {
    const lang = state.profileContext?.language ?? "en";
    const payload: ConfirmMedsInterrupt = {
      kind: "confirm_meds",
      meds: state.extractedMeds,
      missing: state.extractedMeds.map(missingFields),
    };
    const raw: unknown = interrupt(payload);
    const decision = confirmationDecisionSchema.safeParse(raw);

    if (!decision.success || decision.data.action === "cancel") {
      const text = friendly("cancelled", lang);
      return { confirmed: false, confirmedMeds: [], finalAnswer: text, messages: [new AIMessage(text)] };
    }
    return { confirmed: true, confirmedMeds: decision.data.meds };
  };
}
