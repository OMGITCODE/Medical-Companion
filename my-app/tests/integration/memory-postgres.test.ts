/** Long-term memory against the real database.   RUN_DB_TESTS=1 npm test */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prismaAgentStore } from "@/lib/agent/store";
import { db } from "@/lib/db";
import { parseReadings } from "@/lib/memory/readings";
import { getPgPool } from "@/lib/pg-pool";
import { addReading, deleteNote, deleteReading, getMemory, readingCreateSchema } from "@/lib/services/memory";
import { buildSync } from "@/lib/services/sync";

describe.skipIf(process.env.RUN_DB_TESTS !== "1")("memory + Postgres", () => {
  let userId = "";
  let profileId = "";

  beforeAll(async () => {
    const u = await db.user.create({ data: { name: "IT", email: `mem-${crypto.randomUUID()}@medcompanion.test`, passwordHash: "x" } });
    userId = u.id;
    profileId = (await db.profile.create({ data: { ownerId: u.id, name: "Nana", timezone: "Asia/Kolkata" } })).id;
  });
  afterAll(async () => {
    if (userId) await db.user.delete({ where: { id: userId } });
    await getPgPool().end();
  });

  it("saves, dedupes, loads into context, syncs and deletes", async () => {
    const readings = parseReadings("bp 150/95 and fasting sugar 140").map((r) => ({
      ...r,
      measuredAt: new Date(),
      note: "bp 150/95 and fasting sugar 140",
    }));
    const facts = [{ text: "Had a fall in the bathroom.", category: "EVENT" as const }];
    const first = await prismaAgentStore.saveMemory({ profileId, readings, facts, threadId: "t1" });
    expect(first).toEqual({ readings: 2, notes: ["Had a fall in the bathroom."] });
    // Same note again (different case) is not duplicated.
    const again = await prismaAgentStore.saveMemory({
      profileId,
      readings: [],
      facts: [{ text: "had a fall in the bathroom.", category: "EVENT" }],
      threadId: "t2",
    });
    expect(again.notes).toEqual([]);

    // Manual reading through the API schema.
    const manual = await addReading(profileId, readingCreateSchema.parse({ kind: "WEIGHT", value: 61.5 }));
    expect(manual.unit).toBe("kg");
    expect(readingCreateSchema.safeParse({ kind: "BLOOD_PRESSURE", value: 140 }).success).toBe(false);

    const ctx = await prismaAgentStore.loadProfileContext(profileId);
    expect(ctx?.recentReadings.map((r) => r.kind).sort()).toEqual(["BLOOD_PRESSURE", "BLOOD_SUGAR", "WEIGHT"]);
    expect(ctx?.memoryNotes.map((n) => n.text)).toEqual(["Had a fall in the bathroom."]);

    const mem = await getMemory(profileId);
    expect(mem.latest.BLOOD_PRESSURE?.value2).toBe(95);
    expect(mem.latest.BLOOD_SUGAR?.context).toBe("FASTING");

    const sync = await buildSync(userId, null);
    expect(sync.readings).toHaveLength(3);
    expect(sync.memoryNotes).toHaveLength(1);

    await deleteReading(profileId, manual.id);
    await deleteNote(profileId, mem.notes[0].id);
    await expect(deleteReading(profileId, manual.id)).rejects.toThrow(/not found/i);
    expect((await getMemory(profileId)).readings).toHaveLength(2);
  });
});
