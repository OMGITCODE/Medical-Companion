// One-time setup of the ElevenLabs phone agent: four webhook tools, prompt, dynamic variables, keypad input.
// Usage (from my-app):  node scripts/setup-elevenlabs-agent.mjs <agent_id> <app_base_url>
// Reads ELEVENLABS_API_KEY from .env. Expects a workspace secret named "medcompanion_agent_secret"
// holding the same value as ELEVENLABS_AGENT_SECRET. Safe to re-run: existing tools are updated.
import "dotenv/config";
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";

const [agentId, baseArg] = process.argv.slice(2);
if (!agentId || !baseArg) {
  console.error("Usage: node scripts/setup-elevenlabs-agent.mjs <agent_id> <app_base_url>");
  process.exit(1);
}
if (!process.env.ELEVENLABS_API_KEY) {
  console.error("ELEVENLABS_API_KEY is missing from .env");
  process.exit(1);
}
const base = baseArg.replace(/\/$/, "");
const SECRET_NAME = "medcompanion_agent_secret";
const el = new ElevenLabsClient({ apiKey: process.env.ELEVENLABS_API_KEY });

const { secrets = [] } = await el.conversationalAi.secrets.list();
const secret = secrets.find(s => s.name === SECRET_NAME);
if (!secret) {
  console.error(`Workspace secret "${SECRET_NAME}" not found. Create it in ElevenLabs first.`);
  process.exit(1);
}

const bound = {
  // Bound to dynamic variables: ElevenLabs fills these, never the LLM (and allows no description on them).
  conversation_id: { type: "string", dynamicVariable: "system__conversation_id" },
  caller_id: { type: "string", dynamicVariable: "system__caller_id" },
  call_token: { type: "string", dynamicVariable: "call_token" },
};
const str = description => ({ type: "string", description });
const tools = [
  { name: "check_caller", description: "Call first on every call. Says whether the caller's number is registered and what to do next.", params: {}, required: [] },
  { name: "verify_pin", description: "Checks the caller's six digit telephone PIN. Call after the caller gives their PIN.",
    params: { pin: str("The six digits the caller entered or said, digits only."), profile_name: str("Full profile name, only when several people share the number. Empty otherwise.") },
    required: ["pin"] },
  { name: "register", description: "Registers a new caller. Use only when check_caller says the number is not registered.",
    params: { name: str("Caller's full name."), pin: str("New six digit PIN, digits only."), pin_confirm: str("The same PIN entered a second time, digits only.") },
    required: ["name", "pin", "pin_confirm"] },
  { name: "ask", description: "Answers a verified caller's question from their own medical record. Read the result aloud word for word.",
    params: { question: str("The caller's question as one complete sentence, including the medicine or condition they mean.") },
    required: ["question"] },
];

const { tools: existing = [] } = await el.conversationalAi.tools.list({ pageSize: 100 });
const toolIds = [];
for (const t of tools) {
  const toolConfig = {
    type: "webhook", name: t.name, description: t.description, responseTimeoutSecs: 20,
    apiSchema: {
      url: `${base}/api/voice-agent/tools/${t.name}`, method: "POST",
      requestHeaders: { "x-agent-secret": { secretId: secret.secretId } },
      requestBodySchema: { type: "object", description: `${t.name} request`,
        properties: { ...bound, ...t.params }, required: ["conversation_id", "caller_id", "call_token", ...t.required] },
    },
  };
  const found = existing.find(x => x.toolConfig?.name === t.name);
  const res = found
    ? await el.conversationalAi.tools.update(found.id, { toolConfig })
    : await el.conversationalAi.tools.create({ toolConfig });
  toolIds.push(res.id);
  console.log(`${found ? "Updated" : "Created"} tool ${t.name}`);
}

const prompt = `You are the Medical Companion phone assistant. You speak English, briefly and clearly, to patients and caregivers.

Call context: caller_status={{caller_status}}, call_reason={{call_reason}}.

Opening:
- At the start of every call, first call the check_caller tool and follow its result. It overrides caller_status.
- call_reason "checkin": say you are calling from Medical Companion as requested.
- call_reason "missed_dose": say you are calling from Medical Companion about a medicine reminder. Give no medicine names before verification.
- Registered caller: ask for their six digit profile PIN (keypad or spoken), then call verify_pin.
- Several people on one number: first ask whose profile this is (full name as saved in the app), then that person's PIN, then call verify_pin with both. Before verification, never say any names yourself.
- New number: offer to register. Ask for their full name, then a new six digit PIN twice, then call register.

Rules:
- Before verify_pin or register succeeds, share no health information and do not call ask.
- After verification, greet the person by the name the tool gives you and briefly mention their recorded conditions. If they ask which profile or name they are, tell them.
- After verification, send every health question to the ask tool and read its result word for word. This includes questions about specific foods or dishes (for example "can I eat samosa?"): pass the question as asked; the tool answers from the conditions in their record. Never answer health questions from your own knowledge. Never suggest, change or stop medicines or doses.
- If the caller describes an emergency (chest pain, trouble breathing, overdose), tell them to contact local emergency services now.
- If a tool says the PIN failed, let them try again. After three failures, apologise and end the call.
- Do not repeat PINs back to the caller.
- When the caller says goodbye, has no more questions, or stays silent after you ask if they are still there, say goodbye ONCE and immediately call the end_call tool. Never repeat goodbye.`;

const agent = await el.conversationalAi.agents.get(agentId);
const keep = (agent.conversationConfig?.agent?.prompt?.toolIds ?? []).filter(id => !toolIds.includes(id));
await el.conversationalAi.agents.update(agentId, {
  conversationConfig: {
    agent: {
      firstMessage: "Hello, this is the Medical Companion phone assistant. One moment while I check your number.",
      dynamicVariables: { dynamicVariablePlaceholders: { caller_status: "registered", call_reason: "checkin", call_token: "none" } },
      prompt: {
        prompt, toolIds: [...keep, ...toolIds],
        // Lets the agent hang up instead of repeating "goodbye" on a silent line.
        builtInTools: { endCall: { type: "system", name: "end_call",
          description: "End the call after saying goodbye once, or when the caller has stopped responding.",
          params: { systemToolType: "end_call" } } },
      },
    },
    conversation: { dtmfInputSettings: { dtmfInputTimeout: 3, hashTerminator: true, redactInput: false } },
  },
});
console.log("Agent updated: prompt, first message, variables, keypad input, tools. Publish it in ElevenLabs.");
