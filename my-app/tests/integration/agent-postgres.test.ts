/**
 * End-to-end intake against the real database: PostgresSaver checkpoints + Prisma store.
 * Uses a fake LLM, so no OpenAI key is needed. Opt-in because it needs a running Postgres:
 *   RUN_DB_TESTS=1 npm test
 */
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildAgentGraph } from "@/lib/agent/graph";
import { runAgentTurn, type AgentEvent } from "@/lib/agent/run";
import { prismaAgentStore } from "@/lib/agent/store";
import { db } from "@/lib/db";
import { getPgPool } from "@/lib/pg-pool";
import { CHECKPOINT_SCHEMA } from "@/lib/agent/runtime";
import { approveAll, llmMed, makeDeps } from "../agent/fakes";

const enabled = process.env.RUN_DB_TESTS === "1";

async function last(gen: AsyncGenerator<AgentEvent>): Promise<AgentEvent | undefined> {
  let e: AgentEvent | undefined;
  for await (const x of gen) e = x;
  return e;
}

describe.skipIf(!enabled)("agent + Postgres", () => {
  const savers: PostgresSaver[] = [];
  const threadId = crypto.randomUUID();
  let userId = "";
  let profileId = "";

  async function freshGraph() {
    // A new saver + graph each time (state only in Postgres) simulates a server restart.
    const saver = new PostgresSaver(getPgPool(), undefined, { schema: CHECKPOINT_SCHEMA });
    await saver.setup();
    savers.push(saver);
    const { deps } = makeDeps({ medicines: [llmMed({ frequency: "1-0-1", foodRelation: "AFTER_FOOD", ongoing: true })] });
    return buildAgentGraph({ ...deps, store: prismaAgentStore, now: () => new Date() }, saver);
  }

  beforeAll(async () => {
    const user = await db.user.create({
      data: { name: "IT", email: `it-${threadId}@medcompanion.test`, passwordHash: "x" },
    });
    userId = user.id;
    const profile = await db.profile.create({ data: { ownerId: user.id, name: "Test Nani", timezone: "Asia/Kolkata" } });
    profileId = profile.id;
  });

  afterAll(async () => {
    if (savers[0]) await savers[0].deleteThread(threadId);
    if (userId) await db.user.delete({ where: { id: userId } });
    await getPgPool().end(); // savers share this pool
    await db.$disconnect();
  });

  it("persists interrupts across restarts and saves medicines, precautions and 7 days of doses", async () => {
    const e1 = await last(
      runAgentTurn(await freshGraph(), threadId, {
        kind: "message",
        profileId,
        text: "Add metformin 1-0-1 after food",
        imageDataUrl: null,
        inputMode: "text",
      }),
    );
    expect(e1).toMatchObject({ type: "interrupt", interrupt: { kind: "missing_info", field: "strength" } });

    // "Restart": brand-new graph + saver, the pending question must still be there.
    const e2 = await last(runAgentTurn(await freshGraph(), threadId, { kind: "answer", text: "500 mg", inputMode: "text" }));
    expect(e2).toMatchObject({ type: "interrupt", interrupt: { kind: "confirm_meds" } });

    const e3 = await last(
      runAgentTurn(await freshGraph(), threadId, {
        kind: "confirm",
        decision: approveAll({ frequency: "1-0-1", foodRelation: "AFTER_FOOD", pillsRemaining: 20 }),
      }),
    );
    expect(e3?.type).toBe("final");

    const meds = await db.medication.findMany({ where: { profileId } });
    expect(meds).toHaveLength(1);
    expect(meds[0]).toMatchObject({
      name: "Metformin",
      strength: "500 mg",
      timesOfDay: ["08:00", "21:00"],
      foodRelation: "AFTER_FOOD",
      pillsRemaining: 20,
      endDate: null,
    });

    const doses = await db.doseEvent.findMany({ where: { profileId }, orderBy: { scheduledAt: "asc" } });
    // 2 a day for the next 7 days: 13 or 14 depending on the time of day the test runs.
    expect(doses.length).toBeGreaterThanOrEqual(13);
    expect(doses.length).toBeLessThanOrEqual(14);
    expect(doses.every((d) => d.status === "PENDING" && d.scheduledAt > new Date(Date.now() - 60_000))).toBe(true);

    const precautions = await db.precaution.findMany({ where: { profileId } });
    expect(precautions[0]).toMatchObject({ text: "Avoid alcohol.", severity: "WARN", medicationId: meds[0].id });
  });
});
