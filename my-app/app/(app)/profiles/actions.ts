"use server";

import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { pinFormat } from "@/lib/ivr/credentials";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError } from "@/lib/errors";
import { requireSessionUser } from "@/lib/session";
import { createProfile, deleteProfile, updateProfile } from "@/lib/services/profiles";
import {
  formBool,
  formList,
  formNullableString,
  formString,
  zodFieldErrors,
  type FormState,
} from "@/lib/validation/form";
import { profileCreateSchema, profileUpdateSchema } from "@/lib/validation/profile";

function readProfileForm(fd: FormData) {
  const ageRaw = formString(fd, "age");
  const speedRaw = formString(fd, "voiceSpeed");
  return {
    name: formString(fd, "name"),
    age: ageRaw === "" ? null : Number(ageRaw),
    gender: formNullableString(fd, "gender"),
    conditions: formList(fd, "conditions"),
    allergies: formList(fd, "allergies"),
    language: formString(fd, "language") || "en",
    timezone: formString(fd, "timezone") || "Asia/Kolkata",
    voiceId: formNullableString(fd, "voiceId"),
    voiceSpeed: speedRaw === "" ? 0.9 : Number(speedRaw),
    readRepliesAloud: formBool(fd, "readRepliesAloud"),
    elderMode: formBool(fd, "elderMode"),
  };
}

export async function createProfileAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireSessionUser();
  const parsed = profileCreateSchema.safeParse(readProfileForm(fd));
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error) };
  const profile = await createProfile(user.id, parsed.data);
  revalidatePath("/dashboard");
  redirect(`/profiles/${profile.id}`);
}

export async function updateProfileAction(
  profileId: string,
  _prev: FormState,
  fd: FormData,
): Promise<FormState> {
  const user = await requireSessionUser();
  const parsed = profileUpdateSchema.safeParse(readProfileForm(fd));
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error) };
  try {
    await updateProfile(user.id, profileId, parsed.data);
  } catch (err) {
    if (err instanceof ApiError) return { error: err.message };
    throw err;
  }
  revalidatePath("/dashboard");
  revalidatePath(`/profiles/${profileId}`, "layout");
  return { ok: true };
}

export async function setTelephonePin(profileId: string, _previous: string, fd: FormData) {
  const user = await requireSessionUser();
  const pin = formString(fd, "pin");
  if (!pinFormat.test(pin)) return "Enter exactly six digits.";
  const hash = await bcrypt.hash(pin, 12);
  await db.profile.update({ where: { id: profileId, ownerId: user.id }, data: {
    ivrCredential: { upsert: { create: { hash }, update: { hash, failures: 0, windowEnd: null } } },
  } });
  return "Telephone PIN saved.";
}

export async function deleteProfileAction(profileId: string): Promise<void> {
  const user = await requireSessionUser();
  await deleteProfile(user.id, profileId);
  revalidatePath("/dashboard");
  redirect("/dashboard");
}
