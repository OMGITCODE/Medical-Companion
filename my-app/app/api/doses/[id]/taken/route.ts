import { NextResponse } from "next/server";
import { requireUserId, route } from "@/lib/http";
import { markDoseTaken } from "@/lib/services/doses";

type Ctx = { params: Promise<{ id: string }> };

/** Marks the dose taken (idempotent) and decrements pillsRemaining the first time. */
export const POST = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  const { dose, alreadyTaken } = await markDoseTaken(userId, (await params).id);
  return NextResponse.json({ dose, alreadyTaken });
});
