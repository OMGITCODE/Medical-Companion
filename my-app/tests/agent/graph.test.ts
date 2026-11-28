import { MemorySaver } from "@langchain/langgraph";
import { describe, expect, it } from "vitest";
import { buildAgentGraph } from "@/lib/agent/graph";
import { hasImage } from "@/lib/agent/messages";
import { runAgentTurn, type AgentEvent, type AgentRunInput } from "@/lib/agent/run";
import { approveAll, llmMed, makeDeps, PROFILE, type FakeOptions } from "./fakes";

async function collect(gen: AsyncGenerator<AgentEvent>): Promise<AgentEvent[]> {
  const out: AgentEvent[] = [];
  for await (const e of gen) out.push(e);
  return out;
}

function setup(opts: FakeOptions = {}) {
  const { deps, rec } = makeDeps(opts);
  const graph = buildAgentGraph(deps, new MemorySaver());
  const threadId = crypto.randomUUID();
  const turn = async (input: AgentRunInput) => {
    const events = await collect(runAgentTurn(graph, threadId, input));
    return events[events.length - 1];
  };
  const say = (text: string, imageDataUrl: string | null = null) =>
    turn({ kind: "message", profileId: PROFILE.id, text, imageDataUrl, inputMode: "text" });
  const reply = (text: string) => turn({ kind: "answer", text, inputMode: "text" });
  const confirm = (decision: unknown) => turn({ kind: "confirm", decision });
  return { graph, threadId, rec, say, reply, confirm };
}

describe("intake flow", () => {
  it("asks for each missing field one at a time, then waits for the caregiver", async () => {
    const t = setup();
    let e = await t.say("Add metformin");
    expect(e).toMatchObject({ type: "interrupt", interrupt: { kind: "missing_info", field: "strength" } });
    if (e.type === "interrupt" && e.interrupt.kind === "missing_info") {
      expect(e.interrupt.question).toBe("What is the dose of Metformin? For example, 500 mg.");
    }

    e = await t.reply("500mg");
    expect(e).toMatchObject({ type: "interrupt", interrupt: { kind: "missing_info", field: "frequency" } });
    e = await t.reply("twice a day");
    expect(e).toMatchObject({ type: "interrupt", interrupt: { kind: "missing_info", field: "foodRelation" } });
    e = await t.reply("before food");
    expect(e).toMatchObject({ type: "interrupt", interrupt: { kind: "missing_info", field: "duration" } });
    e = await t.reply("ongoing");

    expect(e).toMatchObject({ type: "interrupt", interrupt: { kind: "confirm_meds" } });
    if (e.type === "interrupt" && e.interrupt.kind === "confirm_meds") {
      expect(e.interrupt.meds[0]).toMatchObject({
        strength: "500 mg",
        frequency: "twice a day",
        foodRelation: "BEFORE_FOOD",
        ongoing: true,
      });
      expect(e.interrupt.missing).toEqual([[]]);
    }
    expect(t.rec.saved).toHaveLength(0); // nothing saved before approval
  });

  it("builds the schedule and saves after approval", async () => {
    const t = setup({ medicines: [llmMed({ strength: "500 mg", frequency: "BD", foodRelation: "BEFORE_FOOD", ongoing: true })] });
    const e1 = await t.say("Metformin 500 mg BD before food, continue");
    expect(e1).toMatchObject({ type: "interrupt", interrupt: { kind: "confirm_meds" } });

    const e2 = await t.confirm(approveAll());
    expect(e2.type).toBe("final");
    expect(t.rec.saved).toHaveLength(1);
    expect(t.rec.saved[0].schedule[0].timesOfDay).toEqual(["07:30", "20:30"]); // before food = -30 min
    expect(t.rec.saved[0].precautions[0].severity).toBe("WARN");
    if (e2.type === "final") {
      expect(e2.text).toContain("Saved 1 medicine for Mom");
      expect(e2.text).toContain("07:30 — Metformin 500 mg (before food)");
      expect(e2.text).toContain("Avoid alcohol.");
    }
  });

  it("uses the caregiver's edits, not the extracted values", async () => {
    const t = setup({ medicines: [llmMed({ strength: "500 mg", frequency: "BD", foodRelation: "AFTER_FOOD", ongoing: true })] });
    await t.say("metformin");
    await t.confirm(approveAll({ strength: "1000 mg", frequency: "1-0-0", foodRelation: "AFTER_FOOD" }));
    expect(t.rec.saved[0].schedule[0]).toMatchObject({ strength: "1000 mg", timesOfDay: ["08:00"] });
  });

  it("saves nothing when the caregiver cancels", async () => {
    const t = setup({ medicines: [llmMed({ strength: "500 mg", frequency: "BD", foodRelation: "ANY", ongoing: true })] });
    await t.say("metformin");
    const e = await t.confirm({ action: "cancel" });
    expect(e).toMatchObject({ type: "final", text: "Okay, I haven't saved anything." });
    expect(t.rec.saved).toHaveLength(0);
  });

  it("treats an invalid confirmation payload as a cancel", async () => {
    const t = setup({ medicines: [llmMed({ strength: "500 mg", frequency: "BD", foodRelation: "ANY", ongoing: true })] });
    await t.say("metformin");
    const e = await t.confirm({ action: "approve", meds: [{ name: "x" }] });
    expect(e.type).toBe("final");
    expect(t.rec.saved).toHaveLength(0);
  });

  it("re-asks once, then leaves an unclear field for the caregiver", async () => {
    const t = setup({ medicines: [llmMed({ frequency: "BD", foodRelation: "ANY", ongoing: true })] });
    let e = await t.say("metformin");
    e = await t.reply("the blue one");
    expect(e).toMatchObject({ type: "interrupt", interrupt: { kind: "missing_info", field: "strength" } });
    if (e.type === "interrupt" && e.interrupt.kind === "missing_info") {
      expect(e.interrupt.question).toMatch(/^Sorry, I didn't catch that/);
    }
    e = await t.reply("still the blue one");
    expect(e).toMatchObject({ type: "interrupt", interrupt: { kind: "confirm_meds", missing: [["strength"]] } });
  });

  it("skips a field immediately when the user doesn't know", async () => {
    const t = setup({ medicines: [llmMed({ strength: "500 mg", frequency: "BD", foodRelation: "ANY" })] });
    await t.say("metformin");
    const e = await t.reply("I don't know");
    expect(e).toMatchObject({ type: "interrupt", interrupt: { kind: "confirm_meds", missing: [["duration"]] } });
  });

  it("uses the LLM normaliser for free-form answers", async () => {
    const t = setup({
      medicines: [llmMed({ strength: "500 mg", frequency: "BD", ongoing: true })],
      normalized: { value: "after food", userDoesNotKnow: false },
    });
    await t.say("metformin");
    const e = await t.reply("once she has eaten her breakfast and dinner");
    expect(e).toMatchObject({ type: "interrupt", interrupt: { kind: "confirm_meds" } });
    if (e.type === "interrupt" && e.interrupt.kind === "confirm_meds") {
      expect(e.interrupt.meds[0].foodRelation).toBe("AFTER_FOOD");
    }
  });

  it("lets the user cancel during the questions", async () => {
    const t = setup();
    await t.say("metformin");
    const e = await t.reply("cancel");
    expect(e).toMatchObject({ type: "final", text: "Okay, I haven't saved anything." });
  });

  it("replies kindly when nothing can be extracted", async () => {
    const t = setup({ medicines: [] });
    const e = await t.say("hello there, add this");
    expect(e.type).toBe("final");
    if (e.type === "final") expect(e.text).toMatch(/couldn't find any medicines/);
  });

  it("returns a friendly error when the extraction model fails", async () => {
    const t = setup({ failExtraction: true });
    const e = await t.say("add metformin 500");
    expect(e).toMatchObject({ type: "final" });
    if (e.type === "final") expect(e.text).toMatch(/try again/);
  });

  it("falls back to deterministic precautions if the LLM fails", async () => {
    const t = setup({
      failPrecautions: true,
      medicines: [llmMed({ strength: "500 mg", frequency: "BD", foodRelation: "AFTER_FOOD", ongoing: true })],
    });
    await t.say("metformin");
    await t.confirm(approveAll({ foodRelation: "AFTER_FOOD" }));
    expect(t.rec.saved[0].precautions).toEqual([
      { medicineName: "Metformin", text: "Take Metformin after food.", severity: "INFO" },
    ]);
  });

  it("sends photos to extraction and strips them from the stored history", async () => {
    const t = setup({ medicines: [llmMed({ strength: "500 mg", frequency: "BD", foodRelation: "ANY", ongoing: true })] });
    const img = "data:image/png;base64,iVBORw0KGgo=";
    await t.say("", img);
    expect(t.rec.extractionImages).toEqual([img]);
    const snap = await t.graph.getState({ configurable: { thread_id: t.threadId } });
    const messages = (snap.values as { messages: Parameters<typeof hasImage>[0][] }).messages;
    expect(messages.some(hasImage)).toBe(false);
  });
});

describe("question / small talk", () => {
  it("routes questions to the answer node", async () => {
    const t = setup({ intent: "ASK_QUESTION" });
    const e = await t.say("What does amlodipine do?");
    expect(e).toMatchObject({ type: "final", text: "Here is a simple answer.", intent: "ASK_QUESTION" });
  });

  it("starts each turn fresh on the same thread", async () => {
    const t = setup({ intent: "SMALL_TALK" });
    await t.say("hi");
    const e = await t.say("thanks");
    expect(e).toMatchObject({ type: "final", intent: "SMALL_TALK" });
    const snap = await t.graph.getState({ configurable: { thread_id: t.threadId } });
    expect((snap.values as { messages: unknown[] }).messages).toHaveLength(4);
  });

  it("ends politely for an unknown profile", async () => {
    const { deps } = makeDeps();
    const graph = buildAgentGraph(deps, new MemorySaver());
    const events = await collect(
      runAgentTurn(graph, crypto.randomUUID(), { kind: "message", profileId: "nope", text: "hi", imageDataUrl: null, inputMode: "text" }),
    );
    expect(events.at(-1)).toMatchObject({ type: "final", text: "I couldn't find this profile." });
  });
});
