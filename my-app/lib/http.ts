import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import { auth } from "@/lib/auth";
import { ApiError, type ApiErrorBody } from "@/lib/errors";
import { verifyMobileToken } from "@/lib/mobile-token";
import { userExists } from "@/lib/services/users";

export { ApiError };

export function errorResponse(err: unknown): NextResponse<ApiErrorBody> {
  if (err instanceof ApiError) {
    return NextResponse.json(
      { error: { code: err.code, message: err.message, details: err.details } },
      { status: err.status },
    );
  }
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Some fields are invalid.",
          details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
      },
      { status: 400 },
    );
  }
  console.error("[api] unhandled error", err);
  return NextResponse.json(
    { error: { code: "INTERNAL_ERROR", message: "Something went wrong. Please try again." } },
    { status: 500 },
  );
}

/** Wraps a route handler so a thrown ApiError / ZodError becomes a typed JSON error. */
export function route<Ctx>(
  fn: (req: Request, ctx: Ctx) => Promise<Response>,
): (req: Request, ctx: Ctx) => Promise<Response> {
  return async (req, ctx) => {
    try {
      return await fn(req, ctx);
    } catch (err) {
      return errorResponse(err);
    }
  };
}

/**
 * Resolves the calling user: `Authorization: Bearer <jwt>` (mobile) first,
 * then the Auth.js session cookie (web).
 */
export async function requireUserId(req: Request): Promise<string> {
  const header = req.headers.get("authorization");
  let userId: string | null;
  if (header?.toLowerCase().startsWith("bearer ")) {
    userId = await verifyMobileToken(header.slice(7).trim());
    if (!userId) throw new ApiError(401, "UNAUTHORIZED", "Invalid or expired token.");
  } else {
    const session = await auth();
    userId = session?.user?.id ?? null;
    if (!userId) throw new ApiError(401, "UNAUTHORIZED", "Please sign in.");
  }
  // JWTs outlive accounts: reject tokens for users that no longer exist.
  if (!(await userExists(userId))) throw new ApiError(401, "UNAUTHORIZED", "Please sign in again.");
  return userId;
}

/** Validates URL query parameters (single values) with a zod schema. */
export function parseQuery<T>(req: Request, schema: ZodType<T>): T {
  const params = Object.fromEntries(new URL(req.url).searchParams.entries());
  return schema.parse(params);
}

/** JSON body; an empty body is treated as {} (for endpoints whose fields all have defaults). */
export async function parseOptionalJson<T>(req: Request, schema: ZodType<T>): Promise<T> {
  const text = await req.text();
  if (!text.trim()) return schema.parse({});
  try {
    return schema.parse(JSON.parse(text));
  } catch (err) {
    if (err instanceof SyntaxError) throw new ApiError(400, "BAD_REQUEST", "Request body must be valid JSON.");
    throw err;
  }
}

export async function parseJson<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new ApiError(400, "BAD_REQUEST", "Request body must be valid JSON.");
  }
  return schema.parse(body);
}
