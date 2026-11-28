import { NextResponse } from "next/server";
import { z } from "zod";
import { parseJson, parseQuery, requireUserId, route } from "@/lib/http";
import { addNote, addReading, getMemory, noteCreateSchema, readingCreateSchema } from "@/lib/services/memory";
import { getOwnedProfile } from "@/lib/services/profiles";

type Ctx = { params: Promise<{ id: string }> };

const query = z.object({ limit: z.coerce.number().int().min(1).max(500).default(100) });
const body = z.union([
  z.object({ type: z.literal("reading"), reading: readingCreateSchema }),
  z.object({ type: z.literal("note"), note: noteCreateSchema }),
]);

/** Long-term memory: `{ latest: {BLOOD_SUGAR: …, …}, readings: [...], notes: [...] }`, newest first. */
export const GET = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  const profile = await getOwnedProfile(userId, (await params).id);
  const { limit } = parseQuery(req, query);
  return NextResponse.json(await getMemory(profile.id, limit));
});

/** Add a reading by hand / from a device, or a note: `{ type: "reading", reading }` | `{ type: "note", note }`. */
export const POST = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  const profile = await getOwnedProfile(userId, (await params).id);
  const input = await parseJson(req, body);
  if (input.type === "reading") {
    return NextResponse.json({ reading: await addReading(profile.id, input.reading) }, { status: 201 });
  }
  return NextResponse.json({ note: await addNote(profile.id, input.note) }, { status: 201 });
});
