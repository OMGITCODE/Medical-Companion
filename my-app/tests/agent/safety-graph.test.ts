import { MemorySaver } from "@langchain/langgraph";
import { describe, expect, it } from "vitest";
import { buildAgentGraph } from "@/lib/agent/graph";
import { runAgentTurn, type AgentEvent } from "@/lib/agent/run";
import type { ProfileContext } from "@/lib/agent/state";
import { approveAll, llmMed, makeDeps, PROFILE, type FakeOptions } from "./fakes";

async function collect(gen: AsyncGenerator<AgentEvent>): Promise<AgentEvent[]> {
  const out: AgentEvent[] = [];
  for await (const e of gen) out.push(e);
  return out;
}

const DISCLAIMER = "Please confirm with your doctor or pharmacist.";

const ON_METFORMIN: Partial<ProfileContext> = {
  medications: [
    {
      id: "m1",
      name: "Metformin",
      genericName: null,
      strength: "500 mg",
      form: "TABLET",
      frequency: "twice daily",
      timesOfDay: ["08:00", "21:00"],
      foodRelation: "AFTER_FOOD",
    },
  ],
};

async function ask(opts: FakeOptions, text: string, inputMode: "text" | "voice" = "text") {
  const { deps, rec } = makeDeps({ intent: "ASK_QUESTION", ...opts });
  const graph = buildAgentGraph(deps, new MemorySaver());
  const threadId = crypto.randomUUID();
  const events = await collect(
    runAgentTurn(graph, threadId, { kind: "message", profileId: PROFILE.id, text, imageDataUrl: null, inputMode }),
  );
  const snap = await graph.getState({ configurable: { thread_id: threadId } });
  const final = events.at(-1);
  if (final?.type !== "final") throw new Error(`expected a final event, got ${JSON.stringify(final)}`);
  return { final, rec, messages: (snap.values as { messages: { content: unknown }[] }).messages };
}

describe("safety branch", () => {
  it("runs the rules before the LLM and passes the flags to it", async () => {
    const { final, rec } = await ask({}, "Can I eat 100 g of sugar?");
    expect(rec.answerInputs[0].safetyFlags[0]).toMatchObject({ ruleId: "diabetes-sugar", severity: "ASK_DOCTOR" });
    expect(final.text).toContain("Here is a simple answer.");
    expect(final.text).toContain("**Important:**");
    expect(final.text).toContain("100 g of sugar");
    expect(final.text.endsWith(DISCLAIMER)).toBe(true);
    expect(final.safetyFlags[0].severity).toBe("ASK_DOCTOR");
  });

  it("adds no disclaimer when nothing risky was asked", async () => {
    const { final } = await ask({}, "What time is it best to walk?");
    expect(final).toMatchObject({ text: "Here is a simple answer.", safetyFlags: [] });
  });

  it("rewrites an answer that tells the user to change a dose", async () => {
    const { final, rec } = await ask(
      { answerText: "Just stop taking your medicine for a day.", rewriteText: "Please ask your doctor before making any change." },
      "My stomach hurts, what should I do?",
    );
    expect(rec.rewrites).toHaveLength(1);
    expect(rec.rewrites[0][0]).toMatch(/start, stop, skip or change/);
    expect(final.text).toBe("Please ask your doctor before making any change.");
  });

  it("rewrites reassurance that would downgrade a warning", async () => {
    const { final, rec } = await ask(
      {
        profile: ON_METFORMIN,
        answerText: "It's perfectly safe, enjoy your wine!",
        rewriteText: "Alcohol needs care with your medicine.",
      },
      "Can I have a glass of wine?",
    );
    expect(rec.rewrites[0][0]).toMatch(/Do not say it is safe/);
    expect(final.text).not.toMatch(/perfectly safe/);
    expect(final.text).toContain("Alcohol with metformin");
    expect(final.text.endsWith(DISCLAIMER)).toBe(true);
  });

  it("uses a fixed safe reply when the rewrite still breaks the rules", async () => {
    const { final } = await ask({ answerText: "Double the dose.", rewriteText: "Okay, double the dose then." }, "I missed a tablet");
    expect(final.text).toMatch(/^I can't advise starting, stopping or changing/);
  });

  it("uses a fixed safe reply when the rewrite fails", async () => {
    const { final } = await ask({ answerText: "Stop taking metformin.", rewriteText: "throw" }, "feeling dizzy");
    expect(final.text).toMatch(/^I can't advise/);
  });

  it("checks OpenFDA labels and passes excerpts to the answer", async () => {
    const { final, rec } = await ask(
      {
        profile: { ...ON_METFORMIN, conditions: [] },
        labels: {
          metformin: {
            query: "metformin",
            genericName: "METFORMIN HYDROCHLORIDE",
            brandName: null,
            interactions: "Zyrtec may increase metformin levels in rare cases.",
            warnings: null,
          },
        },
      },
      "Can I take Zyrtec with this?",
    );
    expect(rec.labelLookups).toEqual(expect.arrayContaining(["metformin", "zyrtec"]));
    expect(rec.answerInputs[0].drugNotes[0]).toContain("Zyrtec may increase metformin");
    expect(final.safetyFlags).toContainEqual(
      expect.objectContaining({ ruleId: "openfda:metformin:zyrtec", severity: "WARN" }),
    );
    expect(final.text).toContain("The official US label for metformin mentions zyrtec");
  });

  it("still answers with the rules when OpenFDA is unavailable", async () => {
    const { final, rec } = await ask({ profile: ON_METFORMIN, labels: {} }, "Can I have a beer?");
    expect(rec.labelLookups.length).toBeGreaterThan(0);
    expect(final.safetyFlags[0]).toMatchObject({ ruleId: "metformin-alcohol", severity: "ASK_DOCTOR" });
  });

  it("checks small talk too, in case a risky question was misrouted", async () => {
    const { final } = await ask({ intent: "SMALL_TALK", profile: ON_METFORMIN }, "haha maybe a few beers tonight");
    expect(final.text).toContain(DISCLAIMER);
  });

  it("keeps voice answers free of formatting while still including warnings", async () => {
    const { final } = await ask({ answerText: "Better to be careful." }, "Can I eat sweets?", "voice");
    expect(final.text).not.toMatch(/\*\*|\n/);
    expect(final.text).toContain("Sweets and sugary food");
    expect(final.text.endsWith(DISCLAIMER)).toBe(true);
  });

  it("replaces the stored answer instead of adding a second one", async () => {
    const { messages } = await ask({}, "Can I eat sweets?");
    expect(messages).toHaveLength(2);
    expect(String(messages[1].content)).toContain(DISCLAIMER);
  });
});

describe("intake safety", () => {
  it("flags a duplicate medicine on approval and drops rule-breaking LLM precautions", async () => {
    const { deps, rec } = makeDeps({
      profile: {
        medications: [
          {
            id: "m1",
            name: "Crocin",
            genericName: null,
            strength: "500 mg",
            form: "TABLET",
            frequency: "SOS",
            timesOfDay: [],
            foodRelation: "ANY",
          },
        ],
      },
      medicines: [llmMed({ name: "Dolo 650", strength: "650 mg", frequency: "TDS", foodRelation: "AFTER_FOOD", durationDays: 3 })],
      precautions: [{ medicineName: "Dolo 650", text: "Reduce the dose if you feel dizzy.", severity: "INFO" }],
    });
    const graph = buildAgentGraph(deps, new MemorySaver());
    const threadId = crypto.randomUUID();
    await collect(
      runAgentTurn(graph, threadId, { kind: "message", profileId: PROFILE.id, text: "Dolo 650 TDS x3 days", imageDataUrl: null, inputMode: "text" }),
    );
    const events = await collect(
      runAgentTurn(graph, threadId, {
        kind: "confirm",
        decision: approveAll({
          name: "Dolo 650",
          strength: "650 mg",
          frequency: "TDS",
          foodRelation: "AFTER_FOOD",
          ongoing: false,
          durationDays: 3,
        }),
      }),
    );
    const saved = rec.saved[0];
    expect(saved.precautions[0]).toMatchObject({ severity: "ASK_DOCTOR" });
    expect(saved.precautions[0].text).toContain("paracetamol");
    expect(saved.precautions.map((p) => p.text)).not.toContain("Reduce the dose if you feel dizzy.");
    const final = events.at(-1);
    expect(final?.type).toBe("final");
    if (final?.type === "final") {
      expect(final.text).toContain("Saved 1 medicine");
      expect(final.text.endsWith(DISCLAIMER)).toBe(true);
    }
  });
});
