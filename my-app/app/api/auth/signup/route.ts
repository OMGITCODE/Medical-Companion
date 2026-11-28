import { NextResponse } from "next/server";
import { parseJson, route } from "@/lib/http";
import { MOBILE_TOKEN_TTL_SECONDS, signMobileToken } from "@/lib/mobile-token";
import { createUser } from "@/lib/services/users";
import { signupSchema } from "@/lib/validation/auth";

/** JSON signup for the mobile app / API clients. Returns a Bearer token. */
export const POST = route(async (req) => {
  const input = await parseJson(req, signupSchema);
  const user = await createUser(input);
  const token = await signMobileToken(user.id);
  return NextResponse.json(
    { user, token, tokenType: "Bearer", expiresIn: MOBILE_TOKEN_TTL_SECONDS },
    { status: 201 },
  );
});
