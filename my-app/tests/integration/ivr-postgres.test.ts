import { createHmac, randomInt, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/ivr/route";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/users";

const base = "https://example.test/api/ivr";
const phone = "+1999" + randomInt(1000000, 9999999);
const call = "CA" + randomUUID().replaceAll("-", "");
const params = { From: phone, To: "+12025550123", AccountSid: "AC-test", Direction: "inbound", CallSid: call };

async function turn(url = base, additional: Record<string, string> = {}) {
  const body = new URLSearchParams({ ...params, ...additional });
  const data = url + [...body.keys()].sort().map(k => k + body.get(k)).join("");
  const signature = createHmac("sha1", "test-only").update(data).digest("base64");
  const response = await POST(new Request(url, { method: "POST", body, headers: { "x-twilio-signature": signature } }));
  const xml = await response.text();
  return { xml, next: /action="([^"]+)"/.exec(xml)?.[1] };
}

describe.skipIf(process.env.RUN_DB_TESTS !== "1")("inbound telephone calls", () => {
  let ownerId: string | undefined;
  beforeAll(() => {
    vi.stubEnv("AUTH_SECRET", "ivr-test-secret");
    vi.stubEnv("IVR_WEBHOOK_URL", base);
    vi.stubEnv("IVR_PHONE_NUMBER", params.To);
    vi.stubEnv("TWILIO_ACCOUNT_SID", params.AccountSid);
    vi.stubEnv("TWILIO_AUTH_TOKEN", "test-only");
  });
  afterAll(async () => {
    if (ownerId) await db.user.delete({ where: { id: ownerId } });
    vi.unstubAllEnvs();
  });
  it("rejects unsigned requests", async () => {
    expect((await POST(new Request(base, { method: "POST", body: new URLSearchParams(params) }))).status).toBe(403);
  });
  it("registers, resumes, and isolates two callers sharing a number", async () => {
    const first = await turn();
    expect(first.xml).toContain("full name");
    const name = await turn(first.next, { SpeechResult: "Asha" });
    const confirm = await turn(name.next, { Digits: "793461" });
    const registered = await turn(confirm.next, { Digits: "793461" });
    expect(registered.xml).toContain("profile is registered");
    const owner = await db.user.findUniqueOrThrow({ where: { phone }, include: { profiles: true } });
    ownerId = owner.id;
    expect(owner.profiles).toHaveLength(1);
    const id = owner.profiles[0].id;
    const condition = await turn(registered.next, { SpeechResult: "I have diabetes." });
    expect(condition.xml).toContain("about Diabetes");
    const diet = await turn(condition.next, { SpeechResult: "What foods should I avoid?" });
    expect(diet.xml).toContain("sugary drinks");
    const missing = await turn(diet.next, { SpeechResult: "What medicine should I take for diabetes?" });
    expect(missing.xml).toContain("cannot find a matching current prescription");
    const single = await turn();
    expect(single.xml).toContain("profile PIN");
    const webUser = await createUser({ name: "Asha", email: randomUUID() + "@example.test",
      password: randomUUID(), phone, telephonePin: "793461" });
    expect(webUser.id).toBe(owner.id);
    await db.medication.create({ data: { profileId: id, name: "Example A", foodRelation: "AFTER_FOOD", indication: "Diabetes", strength: "recorded strength", frequency: "daily" } });
    await db.profile.create({ data: { ownerId, name: "Ravi", medications: { create: { name: "Private B", strength: "x", frequency: "daily" } },
      ivrCredential: { create: { hash: await bcrypt.hash("913754", 4) } } } });
    const family = await turn();
    expect(family.xml).toContain("Who am I speaking to");
    expect(family.xml).not.toMatch(/Asha|Ravi/);
    const picked = await turn(family.next, { SpeechResult: "My name is Asha." });
    const denied = await turn(picked.next, { Digits: "913754" });
    expect(denied.xml).toContain("could not open");
    const verified = await turn(denied.next, { Digits: "793461" });
    const answer = await turn(verified.next, { SpeechResult: "Which medicine is prescribed for diabetes?" });
    expect(answer.xml).toContain("Example A");
    expect(answer.xml).not.toContain("Private B");
    const mealTiming = await turn(answer.next, { SpeechResult: "Do I take Example A with food?" });
    expect(mealTiming.xml).toContain("Example A after food");
    const offTopic = await turn(answer.next, { SpeechResult: "Write code in C++" });
    expect(offTopic.xml).not.toMatch(/Example A|Private B/);
    const otherCall = await turn(answer.next, { CallSid: call + "2", SpeechResult: "List my medicines" });
    expect(otherCall.xml).toContain("<Hangup");
    expect(otherCall.xml).not.toContain("Example A");
  });
});
