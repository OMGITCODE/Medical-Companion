import bcrypt from "bcryptjs";
import { verifyPin } from "@/lib/ivr/credentials";
import { db } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import type { SignupInput } from "@/lib/validation/auth";

export type PublicUser = { id: string; name: string; email: string | null; phone: string | null };

const PUBLIC_FIELDS = { id: true, name: true, email: true, phone: true } as const;

// Compared against when the email is unknown, so response timing doesn't reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);

export async function createUser(input: SignupInput): Promise<PublicUser> {
  const [existingEmail, existing] = await Promise.all([
    db.user.findUnique({ where: { email: input.email }, select: { id: true } }),
    db.user.findUnique({ where: { phone: input.phone },
      select: { id: true, email: true, phone: true, profiles: { select: { id: true }, take: 2 } } }),
  ]);
  if (existingEmail) {
    throw new ApiError(409, "EMAIL_TAKEN", "An account with this email already exists.");
  }
  if (existing?.email === null && existing.phone === input.phone && input.telephonePin && existing.profiles.length === 1) {
    const profileId = existing.profiles[0].id;
    if (await verifyPin(input.phone, profileId, input.telephonePin)) {
      // Only the original phone-only account can be linked, once.
      const linked = await db.user.updateMany({ where: { id: existing.id, phone: input.phone, email: null, passwordHash: null },
        data: { email: input.email, passwordHash: await bcrypt.hash(input.password, 10), name: input.name } });
      if (linked.count) return db.user.findUniqueOrThrow({ where: { id: existing.id }, select: PUBLIC_FIELDS });
    }
  }
  if (existing) {
    throw new ApiError(409, "PHONE_TAKEN", "This number is registered. For a telephone-only account, enter its PIN. Otherwise sign in.");
  }
  return db.user.create({
    data: {
      name: input.name,
      email: input.email,
      phone: input.phone,
      passwordHash: await bcrypt.hash(input.password, 10),
    },
    select: PUBLIC_FIELDS,
  });
}

export async function userExists(id: string): Promise<boolean> {
  return (await db.user.count({ where: { id } })) > 0;
}

export async function verifyCredentials(email: string, password: string): Promise<PublicUser | null> {
  const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user?.passwordHash || !ok) return null;
  return { id: user.id, name: user.name, email: user.email, phone: user.phone };
}
