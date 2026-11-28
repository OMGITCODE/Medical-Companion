import { MemorySaver } from "@langchain/langgraph";
import { describe, expect, it } from "vitest";
import { buildAgentGraph } from "@/lib/agent/graph";
import { profileSummary } from "@/lib/agent/prompts";
import { runAgentTurn, type AgentEvent } from "@/lib/agent/run";
import { makeDeps, PROFILE, type FakeOptions } from "./fakes";

async function say(opts: FakeOptions, text: string) {
  const { deps, rec } = makeDeps({ intent: "SMALL_TALK", ...opts });
  const graph = buildAgentGraph(deps, new MemorySaver());
  const threadId = crypto.randomUUID();
  const events: AgentEvent[] = [];
  for await (const e of runAgentTurn(graph, threadId, { kind: "message", profileId: PROFILE.id, text, imageDataUrl: null, inputMode: "text" })) {
    events.push(e);
  }
  const final = events.at(-1);
  if (final?.type !== "final") throw new Error("expected final");
  return { final, rec, threadId };
}

describe("long-term memory", () => {
  it("saves a reported reading with its context, and tells the answer + client", async () => {
    const { final, rec, threadId } = await say({}, "Her fasting sugar was 182 this morning");
    expect(rec.memory).toEqual([
      { readings: [{ kind: "BLOOD_SUGAR", value: 182, value2: null, context: "FASTING" }], facts: [], threadId },
    ]);
    expect(rec.answerSaved[0]).toEqual({ readings: ["Blood sugar 182 mg/dL (fasting)"], notes: [] });
    expect(final.savedMemory.readings).toEqual(["Blood sugar 182 mg/dL (fasting)"]);
    // and the vital-sign range check ran: 182 fasting is above target
    expect(final.safetyFlags.map((f) => f.ruleId)).toContain("vitals-sugar-above-target");
  });

  it("does not save hypothetical questions, but still checks the number", async () => {
    const { rec, final } = await say({ intent: "ASK_QUESTION" }, "Is bp 190/120 dangerous?");
    expect(rec.memory).toEqual([]);
    expect(final.safetyFlags[0]).toMatchObject({ ruleId: "vitals-bp-crisis", severity: "ASK_DOCTOR" });
    expect(final.text).toContain("emergency");
  });

  it("saves facts the router noticed", async () => {
    const { rec, final } = await say(
      { facts: [{ text: "Had a fall in the bathroom.", category: "EVENT" }] },
      "She fell in the bathroom last week",
    );
    expect(rec.memory[0].facts).toEqual([{ text: "Had a fall in the bathroom.", category: "EVENT" }]);
    expect(final.savedMemory.notes).toEqual(["Had a fall in the bathroom."]);
  });

  it("saves a reading given across two turns (the user's real conversation)", async () => {
    const { deps, rec } = makeDeps({ intent: "SMALL_TALK", answerText: "What is your current blood pressure reading?" });
    const graph = buildAgentGraph(deps, new MemorySaver());
    const threadId = crypto.randomUUID();
    const turn = async (text: string) => {
      let last: AgentEvent | undefined;
      for await (const e of runAgentTurn(graph, threadId, { kind: "message", profileId: PROFILE.id, text, imageDataUrl: null, inputMode: "text" })) {
        last = e;
      }
      if (last?.type !== "final") throw new Error("expected final");
      return last;
    };
    await turn("So I have currently a blood pressure");
    expect(rec.memory).toEqual([]); // no number yet
    const second = await turn("150");
    expect(rec.memory).toEqual([{ readings: [{ kind: "BLOOD_PRESSURE", value: 150, value2: null, context: null }], facts: [], threadId }]);
    expect(second.savedMemory.readings).toEqual(["Blood pressure 150 (top number) mmHg"]);
    expect(second.safetyFlags.map((f) => f.ruleId)).toContain("vitals-bp-high");
  });

  it("saves nothing for ordinary chat", async () => {
    const { rec, final } = await say({}, "Thank you!");
    expect(rec.memory).toEqual([]);
    expect(final.savedMemory).toEqual({ readings: [], notes: [] });
  });

  it("gives the LLM the remembered readings and notes", () => {
    const summary = profileSummary({
      ...PROFILE,
      recentReadings: [
        { kind: "BLOOD_PRESSURE", value: 150, value2: 95, unit: "mmHg", context: null, measuredAt: "2026-03-10T03:00:00Z" },
      ],
      memoryNotes: [{ text: "Doctor said to walk daily.", category: "DOCTOR_INSTRUCTION", createdAt: "2026-03-09T10:00:00Z" }],
    });
    expect(summary).toContain("Blood pressure 150/95 mmHg on 2026-03-10 08:30");
    expect(summary).toContain("Doctor said to walk daily. (noted 2026-03-09)");
  });
});
