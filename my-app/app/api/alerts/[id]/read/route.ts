import { NextResponse } from "next/server";
import { requireUserId, route } from "@/lib/http";
import { markAlertRead } from "@/lib/services/alerts";

type Ctx = { params: Promise<{ id: string }> };

export const POST = route<Ctx>(async (req, { params }) => {
  const userId = await requireUserId(req);
  return NextResponse.json({ alert: await markAlertRead(userId, (await params).id) });
});
