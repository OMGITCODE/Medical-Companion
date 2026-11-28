import { db } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import type { Profile } from "@/lib/generated/prisma/client";
import type { ProfileCreateInput, ProfileUpdateInput } from "@/lib/validation/profile";

export type ProfileSummary = Profile & {
  activeMedicationCount: number;
  unreadAlertCount: number;
};

export async function listProfiles(ownerId: string): Promise<ProfileSummary[]> {
  const rows = await db.profile.findMany({
    where: { ownerId },
    orderBy: { createdAt: "asc" },
    include: {
      _count: {
        select: {
          medications: { where: { active: true } },
          alerts: { where: { readAt: null } },
        },
      },
    },
  });
  return rows.map(({ _count, ...profile }) => ({
    ...profile,
    activeMedicationCount: _count.medications,
    unreadAlertCount: _count.alerts,
  }));
}

/**
 * Loads a profile only if `ownerId` owns it. Responds 404 (not 403) otherwise
 * so other users' profile ids can't be probed.
 */
export async function getOwnedProfile(ownerId: string, profileId: string): Promise<Profile> {
  const profile = await db.profile.findFirst({ where: { id: profileId, ownerId } });
  if (!profile) throw new ApiError(404, "NOT_FOUND", "Profile not found.");
  return profile;
}

export async function createProfile(ownerId: string, input: ProfileCreateInput): Promise<Profile> {
  return db.profile.create({ data: { ...input, ownerId } });
}

export async function updateProfile(
  ownerId: string,
  profileId: string,
  input: ProfileUpdateInput,
): Promise<Profile> {
  await getOwnedProfile(ownerId, profileId);
  return db.profile.update({ where: { id: profileId }, data: input });
}

export async function deleteProfile(ownerId: string, profileId: string): Promise<void> {
  await getOwnedProfile(ownerId, profileId);
  const threads = await db.chatThread.findMany({
    where: { profileId },
    select: { langgraphThreadId: true },
  });
  // Medications, doses, precautions, alerts and chat threads cascade.
  await db.profile.delete({ where: { id: profileId } });
  // LangGraph checkpoints live outside Prisma's schema, so remove them explicitly.
  // Lazy import keeps LangGraph out of bundles that only need profile CRUD.
  const { deleteThreadCheckpoints } = await import("@/lib/agent/runtime");
  await deleteThreadCheckpoints(threads.map((t) => t.langgraphThreadId)).catch((err: unknown) => {
    console.error("[profiles] checkpoint cleanup failed", err);
  });
}
