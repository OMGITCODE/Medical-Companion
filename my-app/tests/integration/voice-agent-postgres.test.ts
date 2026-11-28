import { randomInt, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST as init } from "@/app/api/voice-agent/init/route";
import { POST as tool } from "@/app/api/voice-agent/tools/[tool]/route";
import { db } from "@/lib/db";
import { openCall } from "@/lib/voice-agent/calls";

const secret = "agent-test-secret";
const phone = "+1999" + randomInt(1000000, 9999999);
const headers = { "content-type": "application/json", "x-agent-secret": secret };

async function callTool(name: string, body: Record<string, string>, conversation: string, sig = secret) {
  const res = await tool(new Request("https://example.test/api/voice-agent/tools/" + name, {
    method: "POST", headers: { ...headers, "x-agent-secret": sig },
    body: JSON.stringify({ conversation_id: conversation, caller_id: phone, ...body }),
  }), { params: Promise.resolve({ tool: name }) });
  return { status: res.status, body: res.status === 200 ? await res.json() : null };
}
async function start(conversation: string) {
  const res = await init(new Request("https://example.test/api/voice-agent/init", {
    method: "POST", headers, body: JSON.stringify({ caller_id: phone, conversation_id: conversation, agent_id: "a", called_number: "+1", call_sid: "CA1" }),
  }));
  return res.json();
}

describe.skipIf(process.env.RUN_DB_TESTS !== "1")("ElevenLabs phone agent webhooks", () => {
  let ownerId: string | undefined;
  beforeAll(() => vi.stubEnv("ELEVENLABS_AGENT_SECRET", secret));
  afterAll(async () => {
    if (ownerId) await db.user.delete({ where: { id: ownerId } });
    await db.agentCall.deleteMany({ where: { phone } });
    vi.unstubAllEnvs();
  });

  it("rejects requests without the secret", async () => {
    expect((await callTool("ask", { question: "x" }, randomUUID(), "wrong")).status).toBe(403);
  });

  it("registers, verifies, answers only for the verified profile and conversation", async () => {
    const first = randomUUID();
    expect((await start(first)).dynamic_variables).toEqual({ caller_status: "new", call_reason: "inbound", call_token: "" });
    expect((await callTool("ask", { question: "List my medicines" }, first)).body.result).toContain("not verified");
    expect((await callTool("register", { name: "Asha", pin: "793461", pin_confirm: "793460" }, first)).body.registered).toBe(false);
    expect((await callTool("register", { name: "My name is Asha.", pin: "7 9 3 4 6 1", pin_confirm: "793461" }, first)).body.registered).toBe(true);
    const owner = await db.user.findUniqueOrThrow({ where: { phone }, include: { profiles: true } });
    ownerId = owner.id;
    expect(owner.profiles[0].name).toBe("Asha");
    await db.medication.create({ data: { profileId: owner.profiles[0].id, name: "Example A", foodRelation: "AFTER_FOOD", indication: "Diabetes", strength: "s", frequency: "daily" } });
    expect((await callTool("ask", { question: "Do I take Example A with food?" }, first)).body.result).toContain("Example A after food");

    // A second profile on the same number: the agent must ask whose profile it is.
    await db.profile.create({ data: { ownerId, name: "Ravi", medications: { create: { name: "Private B", strength: "x", frequency: "daily" } },
      ivrCredential: { create: { hash: await bcrypt.hash("913754", 4) } } } });
    const second = randomUUID();
    expect((await start(second)).dynamic_variables.caller_status).toBe("shared");
    expect((await callTool("verify_pin", { pin: "793461" }, second)).body.verified).toBe(false);
    expect((await callTool("verify_pin", { pin: "913754", profile_name: "Asha" }, second)).body.verified).toBe(false);
    expect((await callTool("verify_pin", { pin: "793461", profile_name: "asha" }, second)).body.verified).toBe(true);
    const answer = (await callTool("ask", { question: "What are my current medicines?" }, second)).body.result;
    expect(answer).toContain("Example A");
    expect(answer).not.toContain("Private B");

    // Verification does not carry over to a different conversation.
    expect((await callTool("ask", { question: "What are my current medicines?" }, randomUUID())).body.result).toContain("not verified");
  });

  it("binds outbound conversations to the dialled number", async () => {
    const outbound = randomUUID();
    await openCall(outbound, phone, "outbound");
    const res = await tool(new Request("https://example.test/api/voice-agent/tools/verify_pin", {
      method: "POST", headers, body: JSON.stringify({ conversation_id: outbound, caller_id: "+15550000000", pin: "913754", profile_name: "Ravi" }),
    }), { params: Promise.resolve({ tool: "verify_pin" }) });
    expect((await res.json()).verified).toBe(true);
  });
});
