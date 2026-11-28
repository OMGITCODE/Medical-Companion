import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { normalizePhone } from "@/lib/validation/phone";
import { answerQuestion, normalize } from "@/lib/ivr/answers";
import { pinFormat, verifyPin, version } from "@/lib/ivr/credentials";
import { end, gather, seal, unseal, validSignature, type Step } from "@/lib/ivr/transport";

export const runtime = "nodejs";
const questionPrompt = "What would you like to know? You can ask about your medicines or food guidance for a condition.";
const verifyPrompt = "Please enter your six digit profile PIN on the keypad.";
const unavailable = "I could not open this profile. Check your name and telephone PIN in profile settings, then call again.";

export async function POST(req: Request) {
  const base = process.env.IVR_WEBHOOK_URL;
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!base || !token || !process.env.TWILIO_ACCOUNT_SID || !process.env.IVR_PHONE_NUMBER || !process.env.AUTH_SECRET)
    return new Response("Telephone service is not configured", { status: 503 });
  const query = new URL(req.url);
  const fields = new URLSearchParams(await req.text());
  const signature = req.headers.get("x-twilio-signature") ?? "";
  if (!validSignature(base + query.search, fields, signature, token) ||
      fields.get("AccountSid") !== process.env.TWILIO_ACCOUNT_SID || fields.get("To") !== process.env.IVR_PHONE_NUMBER ||
      fields.get("Direction") !== "inbound") return new Response("Forbidden", { status: 403 });
  const phone = normalizePhone(fields.get("From") ?? "");
  const call = fields.get("CallSid");
  if (!phone || !call) return end("Please call from your registered mobile number with caller ID enabled.");
  const say = async (step: Step, prompt: string, tries = 0) => {
    if (tries >= 3) return end("I could not complete that step. Please call again.");
    const state = await seal(step, call, phone, tries);
    return gather(base + "?state=" + encodeURIComponent(state), prompt,
      ["verify", "newPin", "confirmPin"].includes(step.stage));
  };
  try {
    const state = query.searchParams.get("state");
    if (!state) {
      const owner = await db.user.findUnique({ where: { phone }, select: { profiles: { select: { id: true }, take: 2 } } });
      if (!owner) return say({ stage: "name" }, "Welcome. To register a telephone profile on this number, please say your full name.");
      if (!owner.profiles.length) return end("Please add your profile and set its telephone PIN in your account, then call again.");
      if (owner.profiles.length > 1) return say({ stage: "identify" }, "Who am I speaking to? Please say your full profile name.");
      return say({ stage: "verify", profileId: owner.profiles[0].id }, verifyPrompt);
    }
    let decoded;
    try { decoded = await unseal(state, call, phone); } catch { return end("Your call session has expired. Please call again."); }
    const { step, tries } = decoded;
    const speech = (fields.get("SpeechResult") ?? "").trim().slice(0, 500);
    const digits = fields.get("Digits") ?? "";
    const retry = (prompt: string) => say(step, prompt, tries + 1);
    switch (step.stage) {
      case "identify":
      case "name": {
        const name = speech.replace(/^(?:my name is|this is|i am|i'm)\s+/i, "").replace(/[.!?]+$/, "").trim();
        if (!/^[\p{L}\p{M}][\p{L}\p{M} .'’-]{0,79}$/u.test(name)) return retry("Please say just your full name.");
        if (step.stage === "name") return say({ stage: "newPin", name },
          "I heard " + name + ". To register with this name, enter a new six digit PIN. If the name is wrong, hang up and call again.");
        const profiles = await db.profile.findMany({ where: { owner: { phone } }, select: { id: true, name: true } });
        const matches = profiles.filter(p => normalize(p.name) === normalize(name));
        if (matches.length !== 1) return retry("I could not identify one profile. Please say the full name as saved in the app.");
        return say({ stage: "verify", profileId: matches[0].id }, verifyPrompt);
      }
      case "newPin":
        if (!pinFormat.test(digits)) return retry("Enter six digits to set your telephone PIN.");
        return say({ stage: "confirmPin", name: step.name, hash: await bcrypt.hash(digits, 12) }, "Please enter that PIN again to confirm.");
      case "confirmPin": {
        if (!pinFormat.test(digits) || !await bcrypt.compare(digits, step.hash)) return retry("The PIN did not match. Re-enter your chosen PIN.");
        // A single nested create is atomic. Never attach a new enrollment to an existing number.
        try {
          const user = await db.user.create({ data: { phone, name: step.name, profiles: { create: {
            name: step.name, ivrCredential: { create: { hash: step.hash } },
          } } }, select: { profiles: { select: { id: true } } } });
          return say({ stage: "ask", profileId: user.profiles[0].id, version: version(step.hash) }, "Your profile is registered. " + questionPrompt);
        } catch (err) {
          if (err && typeof err === "object" && "code" in err && err.code === "P2002") return end("This number is already registered. Please call again to sign in.");
          throw err;
        }
      }
      case "verify": {
        const verified = await verifyPin(phone, step.profileId, digits);
        if (!verified) return retry(unavailable + " Or try your six digit PIN again.");
        return say({ stage: "ask", profileId: step.profileId, version: verified }, questionPrompt);
      }
      case "ask": {
        if (!speech) return retry(questionPrompt);
        if (/^(?:goodbye|bye|hang up|stop)[.!]?$/i.test(speech)) return end("Goodbye.");
        const now = new Date();
        const profile = await db.profile.findFirst({ where: { id: step.profileId, owner: { phone } },
          select: { ivrCredential: { select: { hash: true } }, conditions: true, allergies: true, medications: {
            where: { active: true, startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gte: now } }] },
            select: { name: true, strength: true, genericName: true, indication: true, frequency: true, timesOfDay: true, foodRelation: true },
            orderBy: { name: "asc" },
          } } });
        if (!profile?.ivrCredential || version(profile.ivrCredential.hash) !== step.version) return end(unavailable);
        const guides = await db.diseaseGuide.findMany();
        const spoken = normalize(speech);
        const mentioned = guides.filter(g => g.aliases.some(a => (" " + spoken + " ").includes(" " + normalize(a) + " ")));
        const conditionReply = mentioned.some(g => g.aliases.some(a => spoken === normalize(a)));
        const question = conditionReply && step.lastQuestion ? step.lastQuestion + " for " + speech : speech;
        const standaloneCondition = mentioned.length === 1 && mentioned[0].aliases.some(a =>
          [normalize(a), "i have " + normalize(a), "i am " + normalize(a)].includes(spoken));
        const followup = /\b(food|foods|eat|diet|medicines?|medications?)\b/.test(spoken) &&
          !/\b(for|with|diagnosed|i have|my medicines|my medications)\b/.test(spoken);
        const contextual = !mentioned.length && followup && step.condition ? question + " for " + step.condition : question;
        const answer = standaloneCondition && !step.lastQuestion
          ? "What would you like to know about " + mentioned[0].condition + "?"
          : answerQuestion(contextual, profile, guides);
        const needsCondition = answer.includes("Which condition") || answer.includes("name the condition");
        return say({ ...step, condition: mentioned.length === 1 ? mentioned[0].condition : followup ? step.condition : undefined, lastQuestion: needsCondition ? "What foods should I avoid" : undefined },
          answer + " You can ask another question, or say goodbye.");
      }
    }
  } catch {
    return end("The telephone service is temporarily unavailable. Please call again later.");
  }
}
