import bcrypt from "bcryptjs";
import { createHash } from "node:crypto";
import { db } from "@/lib/db";

export const pinFormat = /^\d{6}$/;
export const version = (hash: string) => createHash("sha256").update(hash).digest("hex");
export async function verifyPin(phone: string, profileId: string, pin: string) {
  if (!pinFormat.test(pin)) return null;
  return db.$transaction(async tx => {
    // Serialize guesses across calls and server instances for this profile.
    await tx.$queryRaw`SELECT "profileId" FROM "IvrCredential" WHERE "profileId" = ${profileId} FOR UPDATE`;
    const row = await tx.ivrCredential.findFirst({ where: { profileId, profile: { owner: { phone } } } });
    if (!row) return null;
    const now = new Date();
    const failures = row.windowEnd && row.windowEnd > now ? row.failures : 0;
    if (failures >= 5) return null;
    const ok = await bcrypt.compare(pin, row.hash);
    await tx.ivrCredential.update({ where: { profileId }, data: {
      failures: ok ? 0 : failures + 1,
      windowEnd: ok ? null : failures ? row.windowEnd : new Date(now.getTime() + 15 * 60_000),
    } });
    return ok ? version(row.hash) : null;
  });
}
