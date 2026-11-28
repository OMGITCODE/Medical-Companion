import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { EncryptJWT, jwtDecrypt } from "jose";

export type Step =
  | { stage: "identify" | "name" }
  | { stage: "newPin"; name: string }
  | { stage: "confirmPin"; name: string; hash: string }
  | { stage: "verify"; profileId: string }
  | { stage: "ask"; profileId: string; version: string; lastQuestion?: string; condition?: string };

function key() {
  if (!process.env.AUTH_SECRET) throw new Error("Missing AUTH_SECRET");
  return createHash("sha256").update("medical-companion/ivr/" + process.env.AUTH_SECRET).digest();
}
export function seal(step: Step, call: string, phone: string, tries: number) {
  return new EncryptJWT({ step, phone, tries }).setSubject(call).setAudience("inbound-ivr")
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" }).setExpirationTime("5m").encrypt(key());
}
export async function unseal(token: string, call: string, phone: string) {
  const { payload } = await jwtDecrypt(token, key(), { audience: "inbound-ivr", subject: call,
    keyManagementAlgorithms: ["dir"], contentEncryptionAlgorithms: ["A256GCM"] });
  if (payload.phone !== phone) throw new Error("Caller mismatch");
  return { step: payload.step as Step, tries: Number(payload.tries) };
}
export function validSignature(url: string, fields: URLSearchParams, signature: string, secret: string) {
  const keys = [...fields.keys()].sort();
  if (new Set(keys).size !== keys.length) return false;
  const data = url + keys.map(k => k + fields.get(k)).join("");
  const expected = createHmac("sha1", secret).update(data).digest("base64");
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, Buffer.from(expected));
}
const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function response(body: string) {
  return new Response('<?xml version="1.0" encoding="UTF-8"?><Response>' + body + '</Response>',
    { headers: { "Content-Type": "text/xml; charset=utf-8", "Cache-Control": "no-store" } });
}
export function end(message: string) {
  return response("<Say>" + xml(message) + "</Say><Hangup/>");
}
export function gather(action: string, message: string, pin: boolean) {
  const input = pin ? 'input="dtmf" numDigits="6"' : 'input="speech" language="en-IN" speechTimeout="auto"';
  return response('<Gather method="POST" timeout="7" actionOnEmptyResult="true" ' + input + ' action="' +
    xml(action) + '"><Say>' + xml(message) + '</Say></Gather><Hangup/>');
}
