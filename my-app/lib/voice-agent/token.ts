import { createHash } from "node:crypto";
import { EncryptJWT, jwtDecrypt } from "jose";

/**
 * Encrypted, short-lived token naming the phone number a call belongs to. Used when this app
 * connects a Twilio call to the agent itself ("register call"), where ElevenLabs' caller id is
 * not the user's number. The agent passes it back to the tools unchanged; it cannot be forged.
 */
function key() {
  if (!process.env.AUTH_SECRET) throw new Error("Missing AUTH_SECRET");
  return createHash("sha256").update("medical-companion/voice-agent/" + process.env.AUTH_SECRET).digest();
}

export function sealPhone(phone: string): Promise<string> {
  return new EncryptJWT({ phone }).setAudience("voice-agent-call")
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" }).setIssuedAt().setExpirationTime("60m").encrypt(key());
}

export async function unsealPhone(token: string): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtDecrypt(token, key(), { audience: "voice-agent-call",
      keyManagementAlgorithms: ["dir"], contentEncryptionAlgorithms: ["A256GCM"] });
    return typeof payload.phone === "string" ? payload.phone : null;
  } catch {
    return null;
  }
}
