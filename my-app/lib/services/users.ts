import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import type { SignupInput } from "@/lib/validation/auth";

export type PublicUser = { id: string; name: string; email: string; phone: string | null };

const PUBLIC_FIELDS = { id: true, name: true, email: true, phone: true } as const;

// Compared against when the email is unknown, so response timing doesn't reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);

export async function createUser(input: SignupInput): Promise<PublicUser> {
  const existing = await db.user.findFirst({
    where: { OR: [{ email: input.email }, { phone: input.phone }] },
    select: { email: true },
  });
  if (existing?.email === input.email) {
    throw new ApiError(409, "EMAIL_TAKEN", "An account with this email already exists.");
  }
  if (existing) {
    throw new ApiError(409, "PHONE_TAKEN", "An account with this mobile number already exists.");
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
  if (!user || !ok) return null;
  return { id: user.id, name: user.name, email: user.email, phone: user.phone };
}
