import { SignJWT, jwtVerify } from "jose";

/**
 * Bearer JWTs for the React Native app. Signed HS256 with AUTH_SECRET.
 * (Auth.js session cookies are encrypted JWEs meant for the browser only.)
 */
const ISSUER = "medcompanion";
const AUDIENCE = "medcompanion-mobile";
export const MOBILE_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;

function key(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return new TextEncoder().encode(secret);
}

export async function signMobileToken(userId: string): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${MOBILE_TOKEN_TTL_SECONDS}s`)
    .sign(key());
}

/** Returns the userId, or null if the token is invalid or expired. */
export async function verifyMobileToken(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, key(), {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ["HS256"],
    });
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}
