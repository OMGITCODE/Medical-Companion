// Sets one new shared secret in both places that must match, without printing it:
//   - ElevenLabs workspace secret "medcompanion_agent_secret" (sent by the agent's tools)
//   - Vercel production env ELEVENLABS_AGENT_SECRET (checked by the app)
// Usage (from my-app, logged in with `vercel login`): node scripts/rotate-agent-secret.mjs
// Then redeploy: npx vercel deploy --prod --yes
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";

const NAME = "medcompanion_agent_secret";
if (!process.env.ELEVENLABS_API_KEY) {
  console.error("ELEVENLABS_API_KEY is missing from .env");
  process.exit(1);
}
const value = randomBytes(32).toString("hex");

const vercel = spawnSync(process.platform === "win32" ? "npx.cmd" : "npx",
  ["vercel", "env", "add", "ELEVENLABS_AGENT_SECRET", "production", "--force"],
  { input: value, encoding: "utf8", shell: process.platform === "win32" });
if (vercel.status !== 0) {
  console.error("Vercel update failed:\n" + (vercel.stderr || vercel.stdout).replaceAll(value, "<secret>"));
  process.exit(1);
}
console.log("Vercel: ELEVENLABS_AGENT_SECRET updated");

const el = new ElevenLabsClient({ apiKey: process.env.ELEVENLABS_API_KEY });
const { secrets = [] } = await el.conversationalAi.secrets.list();
const existing = secrets.find(s => s.name === NAME);
if (existing) await el.conversationalAi.secrets.update(existing.secretId, { name: NAME, value });
else await el.conversationalAi.secrets.create({ name: NAME, value });
console.log(`ElevenLabs: secret "${NAME}" ${existing ? "updated" : "created"}`);
console.log("Both now match. Redeploy Vercel so the app picks it up.");
