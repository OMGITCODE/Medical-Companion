import { NextResponse } from "next/server";
import { ApiError, parseJson, route } from "@/lib/http";
import { MOBILE_TOKEN_TTL_SECONDS, signMobileToken } from "@/lib/mobile-token";
import { verifyCredentials } from "@/lib/services/users";
import { loginSchema } from "@/lib/validation/auth";

/** Email/password -> Bearer JWT for the Android app. */
export const POST = route(async (req) => {
  const { email, password } = await parseJson(req, loginSchema);
  const user = await verifyCredentials(email, password);
  if (!user) throw new ApiError(401, "UNAUTHORIZED", "Invalid email or password.");
  const token = await signMobileToken(user.id);
  return NextResponse.json({
    user,
    token,
    tokenType: "Bearer",
    expiresIn: MOBILE_TOKEN_TTL_SECONDS,
  });
});
