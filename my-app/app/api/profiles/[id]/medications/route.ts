import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, parseJson, parseQuery, requireUserId, route } from "@/lib/http";
import {
  createMedication,
  deactivateMedication,
  listMedications,
  updateMedication,
} from "@/lib/services/medications";
import { getOwnedProfile } from "@/lib/services/profiles";
import { medicationCreateSchema, medicationUpdateSchema } from "@/lib/validation/medication";

type Ctx = { params: Promise<{ id: string }> };

const listQuery = z.object({ includeInactive: z.enum(["0", "1", "true", "false"]).optional() });
const deleteQuery = z.object({ id: z.string().min(1).optional() });
const deleteBody = z.object({ id: z.string().min(1) });

/** GET ?includeInactive=1 */
export const GET = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  const profile = await getOwnedProfile(userId, (await params).id);
  const q = parseQuery(req, listQuery);
  const inactive = q.includeInactive === "1" || q.includeInactive === "true";
  return NextResponse.json({ medications: await listMedications(profile.id, inactive) });
});

/** Add a medicine by hand. Schedule + 7 days of doses are generated deterministically. */
export const POST = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  const profile = await getOwnedProfile(userId, (await params).id);
  const input = await parseJson(req, medicationCreateSchema);
  return NextResponse.json({ medication: await createMedication(profile, input) }, { status: 201 });
});

/** Partial update: `{ id, ...fields }`. */
export const PATCH = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  const profile = await getOwnedProfile(userId, (await params).id);
  const input = await parseJson(req, medicationUpdateSchema);
  return NextResponse.json({ medication: await updateMedication(profile, input) });
});

/** Deactivate (history is kept): `?id=…` or body `{ id }`. */
export const DELETE = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  const profile = await getOwnedProfile(userId, (await params).id);
  let medId = parseQuery(req, deleteQuery).id;
  if (!medId) {
    const body = await req.text();
    if (!body) throw new ApiError(400, "BAD_REQUEST", "Pass the medicine id as ?id= or in the body.");
    medId = deleteBody.parse(JSON.parse(body)).id;
  }
  return NextResponse.json({ medication: await deactivateMedication(profile, medId) });
});
