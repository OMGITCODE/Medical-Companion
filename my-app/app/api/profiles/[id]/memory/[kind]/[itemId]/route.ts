import { NextResponse } from "next/server";
import { ApiError, requireUserId, route } from "@/lib/http";
import { deleteNote, deleteReading } from "@/lib/services/memory";
import { getOwnedProfile } from "@/lib/services/profiles";

type Ctx = { params: Promise<{ id: string; kind: string; itemId: string }> };

/** DELETE /api/profiles/[id]/memory/readings/[readingId] or …/memory/notes/[noteId] */
export const DELETE = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  const { id, kind, itemId } = await params;
  const profile = await getOwnedProfile(userId, id);
  if (kind === "readings") await deleteReading(profile.id, itemId);
  else if (kind === "notes") await deleteNote(profile.id, itemId);
  else throw new ApiError(404, "NOT_FOUND", "Unknown memory type.");
  return new NextResponse(null, { status: 204 });
});
